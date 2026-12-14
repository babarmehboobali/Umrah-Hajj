import { createPublicKey, verify } from 'node:crypto';
import { ed25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha256';
import { isolatedSpinHost, SpinReportClient, type SpinOptions } from '@/features/technicalReports/spinClient';
import { SupportService, type ReportAuthority } from '@/features/technicalReports/service';
import { reportWire, submissionDigest } from '@/features/technicalReports/contract';
import { toHex } from '@/features/technicalReports/spinCore/encoding';
import { verifySd1 } from '@/features/technicalReports/spinCore/sd1';

const seed = new Uint8Array(32).fill(7);
const profile = toHex(ed25519.getPublicKey(seed));
const realm = 'a'.repeat(64);
const origin = 'https://127.0.0.1:18743';
const payload = reportWire({schema_version:1,report_id:'a1'.repeat(16),app:'hajj',build:'11.9.1',platform:'android',category:'registration'})!;

function fixture() {
  const storage = new Map<string,string>();
  const secrets = new Map<string,string>();
  let now = 1_800_000_000_000;
  let active = profile;
  let online = true;
  let authority: ReportAuthority | null = null;
  let lostRegistration = false;
  let changedResponse = false;
  const observed: Array<{path:string; wire:string; device:string}> = [];
  const keys = new Map<string,Uint8Array>();
  const get = async (key:string) => storage.get(key) ?? null;
  const set = async (key:string,value:string) => { storage.set(key,value); };
  const support = new SupportService({
    profile:async () => active, get, set, now:() => now, jitter:() => 0,
    allowed:async () => online, authority:() => authority,
  },realm);
  let random = 0;
  const io: SpinOptions = {
    origin, realm, appPackage:'com.smartpathapps.umrahoffline', appVersion:'11.9.1', policyVersion:'2026-12-01',
    profile:async () => active,
    signProfile:async (expected,body) => {
      expect(expected).toBe(profile);
      return toHex(ed25519.sign(body,seed));
    },
    getSecret:async key => secrets.get(key) ?? null,
    setSecret:async (key,value) => { secrets.set(key,value); },
    get, set, allowed:async () => online, now:() => now, randomBytes:n => new Uint8Array(n).fill(++random), support,
    post:async (url,init) => {
      const path = url.slice(origin.length);
      expect(init.redirect).toBe('error');
      expect(init.credentials).toBe('omit');
      const wire = init.body as string;
      const headers = init.headers as Record<string,string>;
      const checker = {
        sha256,
        ed25519VerifyCofactorless: (signature:Uint8Array,message:Uint8Array,pub:Uint8Array) => {
          const key = createPublicKey({key:Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),pub]),format:'der',type:'spki'});
          return verify(null,message,key,signature);
        },
      };
      const signature = verifySd1(checker,{host:'127.0.0.1:18743',path,method:'POST',
        bodyBytes:new TextEncoder().encode(wire),headers},{now,registeredKey:id => keys.get(id) ?? null});
      if (!signature.ok) throw new Error('Bad SD1 request: ' + signature.reason);
      const body = JSON.parse(wire);
      observed.push({path,wire,device:signature.device_id});
      let response;
      if (path === '/v1/accounts/register') {
        expect(signature.operation_id).toBe(body.operation_id);
        expect(body.device_cert.device_id).toBe(signature.device_id);
        expect(body.account.account_pk).toBe(profile);
        expect(body.consents.map((consent:{consent_type:string}) => consent.consent_type)).toEqual(['account_sync','privacy_policy']);
        const pub = Uint8Array.from(Buffer.from(headers['X-Spin-Pub']!,'hex'));
        keys.set(signature.device_id,pub);
        if (lostRegistration) { lostRegistration = false; throw new Error('lost registration reply'); }
        response = {account_id:body.account.account_id,device_id:changedResponse ? '0'.repeat(32) : signature.device_id,account_status:'REGISTERED',server_time:now};
      } else {
        expect(headers['X-Spin-Pub']).toBeUndefined();
        expect(signature.operation_id).toBeNull();
        expect(wire).toBe(payload);
        response = { report_id:body.report_id, submission_digest:submissionDigest(wire), status:'received' };
      }
      return {status:path === '/v1/accounts/register' ? 201 : 200,headers:{get:() => null},text:async () => JSON.stringify(response)};
    },
  };
  return { io, support, observed, secrets,
    client: () => new SpinReportClient(io),
    authority:(value:ReportAuthority) => { authority = value; },
    network:(value:boolean) => { online = value; },
    profile:(value:string) => { active = value; },
    loseRegistration:() => { lostRegistration = true; },
    mismatch:() => { changedResponse = true; },
    advance:() => { now += 31_000; },
  };
}

it('restricts the test client to an exact loopback HTTPS origin', () => {
  expect(isolatedSpinHost(origin)).toBe('127.0.0.1:18743');
  for (const url of ['http://127.0.0.1:18743','https://example.com:18743','https://127.0.0.1:18743/path',
    'https://127.0.0.1:99999','https://127.0.0.1:18743@foo.com','https://127.0.0.1:18743?hello']) {
    expect(isolatedSpinHost(url)).toBeNull();
  }
});

it('restores SD1 registration across restart and sends precisely the approved bytes', async () => {
  const f = fixture();
  await f.client().register(profile);
  f.network(false);
  expect(await f.support.accountStatus(profile)).toBe('registered');
  const authorization = await f.client().restore(profile);
  expect(authorization).not.toBeNull();
  f.authority(authorization!);
  await f.support.authorize(profile,payload,'connected');
  await f.support.sendDue(profile);
  expect(f.observed).toHaveLength(1);
  f.network(true);
  await f.support.sendDue(profile);
  expect(f.observed.map(event => event.path)).toEqual(['/v1/accounts/register','/v1/technical-reports']);
  expect(f.observed[1]?.wire).toBe(payload);
  expect((await f.support.view(profile)).report?.phase).toBe('received');
});

it('keeps one device and one operation after a lost registration reply', async () => {
  const f = fixture();
  f.loseRegistration();
  await expect(f.client().register(profile)).rejects.toThrow('lost registration reply');
  expect(await f.support.accountStatus(profile)).toBe('pending');
  f.advance();
  await f.client().register(profile);
  expect(f.observed).toHaveLength(2);
  expect(f.observed[1]).toEqual(f.observed[0]);
  expect(f.secrets.size).toBe(1);
});

it('rejects a mismatched registration result and an inactive originating profile', async () => {
  const f = fixture();
  f.mismatch();
  await expect(f.client().register(profile)).rejects.toThrow('did not match');
  expect(await f.client().restore(profile)).toBeNull();
  f.profile('b'.repeat(64));
  await expect(f.client().register(profile)).rejects.toThrow('Profile unavailable');
  expect(f.observed).toHaveLength(1);
});

it('rejects an otherwise matching report when the receiving client is from another test realm', async () => {
  const f = fixture();
  const valid = await f.client().register(profile);
  f.authority({...valid,realm:'b'.repeat(64)});
  await expect(f.support.authorize(profile,payload,'now')).rejects.toThrow('Authenticated submission unavailable');
  expect(f.observed).toHaveLength(1);
});
