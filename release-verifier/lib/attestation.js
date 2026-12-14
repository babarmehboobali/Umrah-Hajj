'use strict';
/**
 * Release verifier (ISL fix r8): the release source tree content digest, and OPTIONAL support for an external signed
 * build attestation.
 *
 * - sourceTreeDigest binds the exact contents of the release source tree (the build input, including generated paths
 *   such as node_modules/, android/ and ios/ when they are present) into the verification record, so `rv eligible` can
 *   recompute it and refuse a record judged against a different or changed tree.
 * - verifyAttestation checks a detached Ed25519 attestation from a separately controlled builder against public keys
 *   pinned in release-verifier/trusted-build-authorities.json (never taken from the record or the app). Whether an
 *   attestation is REQUIRED is an owner decision (D-ATTEST): the file ships with `requireAttestation: false` and no key.
 *   A signature proves only that the key holder asserted these digests, not that it really built them.
 *
 * Node built-ins only. The private signing key is never in the repository, the app, the build or this checkout.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { fail, sha256, walk, canonicalJson, readJson } = require('./common');

const SCHEMA = 'smartpath-trusted-build-attestation/1';
const DOMAIN = 'smartpath-trusted-build-attestation-v1\0';

/**
 * Digest of every file under `tree` (paths, contents, symlink targets), skipping only the absolute paths in `skipAbs`
 * (the verification record itself, when it is written inside the tree). A symbolic link that leaves the tree or dangles
 * cannot be bound: fail closed.
 */
function sourceTreeDigest(tree, skipAbs = []) {
  const root = fs.realpathSync(path.resolve(tree));
  const skip = new Set();
  for (const p of skipAbs.filter(Boolean)) {
    const abs = path.resolve(p);
    skip.add(abs);
    try {
      skip.add(path.join(fs.realpathSync(path.dirname(abs)), path.basename(abs)));
    } catch {
      // the record's directory does not exist yet: nothing inside the tree to skip
    }
  }
  const files = walk(root, { skip: (rel) => skip.has(path.join(root, ...rel.split('/'))) });
  const listing = files.map((f) => {
    if (!f.symlink) return { path: f.rel, sha256: sha256(fs.readFileSync(f.abs)) };
    const target = fs.readlinkSync(f.abs);
    const resolved = path.resolve(path.dirname(f.abs), target);
    if (!(resolved === root || resolved.startsWith(root + path.sep)) || !fs.existsSync(resolved)) {
      fail(`${f.rel}: symbolic link to ${target} leaves the release source tree or dangles; the tree content cannot be bound (fail closed)`);
    }
    return { path: f.rel, symlink: target };
  });
  return `tree-sha256:${sha256(canonicalJson(listing))}`;
}

/** The trusted builder policy: { schema: 1, requireAttestation: boolean, keys: [{ id, type: 'ed25519', publicKeyPem }] }. */
function readAuthorities(file) {
  const a = readJson(file, 'release-verifier/trusted-build-authorities.json');
  if (!a || a.schema !== 1 || !Array.isArray(a.keys) || typeof a.requireAttestation !== 'boolean') fail('release-verifier/trusted-build-authorities.json is malformed (schema 1, requireAttestation boolean, keys array) (fail closed)');
  return a;
}

/** Checks the attestation at `attestationPath` against `expected` payload fields. Throws (VerifyError) on any problem. */
function verifyAttestation(attestationPath, authorities, expected) {
  const proof = readJson(attestationPath, 'build attestation');
  if (!proof || proof.schema !== SCHEMA || !proof.payload || typeof proof.payload !== 'object' || typeof proof.signature !== 'string' || typeof proof.keyId !== 'string') fail('build attestation is malformed (fail closed)');
  const key = authorities.keys.find((k) => k && k.id === proof.keyId);
  if (!key || key.type !== 'ed25519' || typeof key.publicKeyPem !== 'string') fail(`untrusted build-attestation key ${JSON.stringify(proof.keyId)}: no such key is pinned in the trusted verifier (fail closed)`);
  for (const [k, v] of Object.entries(expected)) if (proof.payload[k] !== v) fail(`build attestation field ${k} differs from the verified source / artifact (fail closed)`);
  if (proof.payload.buildSystem !== 'hermetic-ci') fail('build attestation does not describe an approved hermetic-ci build; EAS / cloud builds are not an approved build authority (fail closed)');
  if (typeof proof.payload.buildId !== 'string' || !proof.payload.buildId || !/^[0-9a-f]{64}$/.test(String(proof.payload.buildEnvironmentDigest || ''))) fail('build attestation lacks a build id or build environment digest (fail closed)');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(proof.signature)) fail('build attestation signature is not base64 (fail closed)');
  let publicKey;
  try {
    publicKey = crypto.createPublicKey(key.publicKeyPem);
  } catch (e) {
    fail(`pinned build key ${key.id} cannot be read (${e.message}) (fail closed)`);
  }
  if (publicKey.asymmetricKeyType !== 'ed25519') fail(`pinned build key ${key.id} is not Ed25519 (fail closed)`);
  let ok = false;
  try {
    ok = crypto.verify(null, Buffer.from(DOMAIN + canonicalJson(proof.payload), 'utf8'), publicKey, Buffer.from(proof.signature, 'base64'));
  } catch (e) {
    fail(`build attestation cannot be verified (${e.message}) (fail closed)`);
  }
  if (!ok) fail('build attestation signature rejected (fail closed)');
  return { keyId: key.id, buildId: proof.payload.buildId };
}

module.exports = { sourceTreeDigest, readAuthorities, verifyAttestation, SCHEMA, DOMAIN };
