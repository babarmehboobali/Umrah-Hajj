import test from 'node:test';
import assert from 'node:assert/strict';
import { attestMode, evaluateVerdict, expectedRequestHash, mintSession, verifySession, handleAttestAndroid, googleAccessToken } from '../src/attest.js';

const PKG = 'com.smartpathapps.umrahoffline';
const NOW = 1_800_000_000_000;
const INSTALL = 'ab'.repeat(16);

async function goodPayload(ts = String(NOW)) {
  return {
    requestDetails: { requestPackageName: PKG, requestHash: await expectedRequestHash(INSTALL, ts), timestampMillis: String(NOW - 1000) },
    appIntegrity: { appRecognitionVerdict: 'PLAY_RECOGNIZED', packageName: PKG, certificateSha256Digest: ['CERT1'] },
    deviceIntegrity: { deviceRecognitionVerdict: ['MEETS_DEVICE_INTEGRITY'] },
  };
}
const exp = async (over = {}) => ({ packageName: PKG, requestHash: await expectedRequestHash(INSTALL, String(NOW)), certDigests: ['CERT1'], nowMs: NOW, ...over });

test('mode defaults to off and ignores junk', () => {
  assert.equal(attestMode({}), 'off');
  assert.equal(attestMode({ ATTEST_MODE: 'REQUIRE' }), 'require');
  assert.equal(attestMode({ ATTEST_MODE: 'observe' }), 'observe');
  assert.equal(attestMode({ ATTEST_MODE: 'yes' }), 'off');
});

test('verdict: good token passes, each failure is rejected for its own reason', async () => {
  assert.deepEqual(evaluateVerdict(await goodPayload(), await exp()), { ok: true, reason: 'ok' });
  const mut = async (f) => { const p = await goodPayload(); f(p); return evaluateVerdict(p, await exp()).reason; };
  assert.equal(await mut((p) => { p.requestDetails.requestPackageName = 'com.evil'; }), 'wrong_package');
  assert.equal(await mut((p) => { p.requestDetails.timestampMillis = String(NOW - 3_600_000); }), 'stale_token');
  assert.equal(await mut((p) => { p.requestDetails.requestHash = 'AAAA'; }), 'request_hash_mismatch');
  assert.equal(await mut((p) => { p.appIntegrity.appRecognitionVerdict = 'UNRECOGNIZED_VERSION'; }), 'app_not_recognized');
  assert.equal(await mut((p) => { p.appIntegrity.certificateSha256Digest = ['OTHER']; }), 'wrong_certificate');
  assert.equal(await mut((p) => { p.deviceIntegrity.deviceRecognitionVerdict = []; }), 'device_not_trusted');
  assert.equal(evaluateVerdict({}, await exp()).reason, 'malformed');
});

test('session tokens bind to the install and expire', async () => {
  const { token, exp: e } = await mintSession('k'.repeat(32), INSTALL, NOW);
  assert.equal(await verifySession('k'.repeat(32), token, INSTALL, NOW + 1000), true);
  assert.equal(await verifySession('k'.repeat(32), token, 'cd'.repeat(16), NOW + 1000), false);
  assert.equal(await verifySession('other'.repeat(8), token, INSTALL, NOW + 1000), false);
  assert.equal(await verifySession('k'.repeat(32), token, INSTALL, e + 1), false);
  assert.equal(await verifySession('k'.repeat(32), token + 'x', INSTALL, NOW), false);
  assert.equal(await verifySession('k'.repeat(32), 'garbage', INSTALL, NOW), false);
});

test('handler: off => 404, unconfigured => 503, good => session, bad => 401', async () => {
  const body = new TextEncoder().encode(JSON.stringify({ token: 't', ts: String(NOW) }));
  assert.equal((await handleAttestAndroid({}, INSTALL, body, { nowMs: NOW })).status, 404);
  const env = { ATTEST_MODE: 'observe' };
  assert.equal((await handleAttestAndroid(env, INSTALL, body, { nowMs: NOW })).status, 503);
  env.GOOGLE_SA_JSON = '{}'; env.ATTEST_SESSION_KEY = 's'.repeat(32); env.ATTEST_CERT_SHA256 = 'CERT1';
  const ok = await handleAttestAndroid(env, INSTALL, body, { nowMs: NOW, decode: async () => goodPayload() });
  assert.equal(ok.status, 200);
  assert.equal(await verifySession(env.ATTEST_SESSION_KEY, ok.body.session, INSTALL, NOW), true);
  const bad = await handleAttestAndroid(env, INSTALL, body, { nowMs: NOW, decode: async () => { const p = await goodPayload(); p.deviceIntegrity.deviceRecognitionVerdict = []; return p; } });
  assert.equal(bad.status, 401);
  const boom = await handleAttestAndroid(env, INSTALL, body, { nowMs: NOW, decode: async () => { throw new Error('x'); } });
  assert.equal(boom.status, 401);
  assert.equal((await handleAttestAndroid(env, INSTALL, new TextEncoder().encode('{'), { nowMs: NOW })).status, 400);
});

test('google access token: signs an RS256 JWT with the service-account key', async () => {
  const kp = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const pk8 = Buffer.from(await crypto.subtle.exportKey('pkcs8', kp.privateKey)).toString('base64');
  const sa = { client_email: 'sa@example.iam.gserviceaccount.com', private_key: `-----BEGIN PRIVATE KEY-----\n${pk8.match(/.{1,64}/g).join('\n')}\n-----END PRIVATE KEY-----\n` };
  let seen;
  const fakeFetch = async (url, init) => { seen = { url, init }; return { ok: true, json: async () => ({ access_token: 'AT' }) }; };
  assert.equal(await googleAccessToken(sa, fakeFetch, 1_700_000_000), 'AT');
  assert.equal(seen.url, 'https://oauth2.googleapis.com/token');
  const jwt = decodeURIComponent(seen.init.body.split('assertion=')[1]).split('.');
  assert.equal(jwt.length, 3);
  assert.equal(JSON.parse(Buffer.from(jwt[1], 'base64url').toString()).scope, 'https://www.googleapis.com/auth/playintegrity');
});
