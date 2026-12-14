'use strict';
/**
 * Release verifier: reads a commit straight from the git object database (`ls-tree` and `cat-file --batch`), never
 * through `git archive` or a checkout, so .gitattributes filters, export-ignore / export-subst, hooks, smudge filters
 * and the user's or the system git configuration cannot change what is read. git is run by absolute path with a fixed
 * environment.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { fail } = require('./common');

const GIT_CANDIDATES = ['/usr/bin/git', '/opt/homebrew/bin/git', '/usr/local/bin/git'];

function gitBinary() {
  const g = GIT_CANDIDATES.find((p) => {
    try {
      return fs.statSync(p).isFile();
    } catch {
      return false;
    }
  });
  if (!g) fail(`git not found at ${GIT_CANDIDATES.join(', ')} (fail closed)`);
  return g;
}

let gitHome = null;
function gitEnv() {
  if (!gitHome) gitHome = fs.mkdtempSync(path.join(os.tmpdir(), 'rv-git-home-'));
  return {
    __proto__: null,
    PATH: '/usr/bin:/bin',
    HOME: gitHome,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_TERMINAL_PROMPT: '0',
    GIT_OPTIONAL_LOCKS: '0',
    GIT_NO_REPLACE_OBJECTS: '1',
    LC_ALL: 'C',
  };
}

function git(repo, args, input) {
  const r = spawnSync(gitBinary(), ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', '-C', repo, ...args], {
    env: gitEnv(),
    input,
    maxBuffer: 2 * 1024 * 1024 * 1024,
    stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
  });
  if (r.error) fail(`git ${args[0]} could not run (${r.error.message}) (fail closed)`);
  if (r.status !== 0) fail(`git ${args.join(' ')} failed (exit ${r.status}): ${String(r.stderr).trim().slice(0, 400)} (fail closed)`);
  return r.stdout;
}

/** The exact commit: a full 40- or 64-hex object name that names a commit in repo. */
function resolveCommit(repo, commit) {
  if (!/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(String(commit || ''))) fail(`--commit must be a full commit SHA (got ${JSON.stringify(commit)}); a branch, tag or short SHA is not accepted`);
  const out = git(repo, ['rev-parse', '--verify', '--end-of-options', `${commit}^{commit}`]).toString('utf8').trim();
  if (out !== commit) fail(`${commit} is not a commit in ${repo} (fail closed)`);
  return out;
}

/** Every entry of the commit's tree: { mode, type, oid, path }. */
function lsTree(repo, commit) {
  const out = git(repo, ['ls-tree', '-r', '-z', '--full-tree', commit]).toString('utf8');
  const entries = [];
  for (const rec of out.split('\0')) {
    if (!rec) continue;
    const tab = rec.indexOf('\t');
    const [mode, type, oid] = rec.slice(0, tab).split(' ');
    entries.push({ mode, type, oid, path: rec.slice(tab + 1) });
  }
  return entries;
}

/** Contents of blobs by object id (one `cat-file --batch` run). Returns Map oid -> Buffer. */
function readBlobs(repo, oids) {
  const unique = [...new Set(oids)];
  const result = new Map();
  if (!unique.length) return result;
  const out = git(repo, ['cat-file', '--batch'], `${unique.join('\n')}\n`);
  let p = 0;
  for (const oid of unique) {
    const nl = out.indexOf(0x0a, p);
    const header = out.subarray(p, nl).toString('utf8').split(' ');
    if (header[0] !== oid || header[1] !== 'blob') fail(`object ${oid} is not a readable blob (${header.join(' ')}) (fail closed)`);
    const size = Number(header[2]);
    result.set(oid, out.subarray(nl + 1, nl + 1 + size));
    p = nl + 1 + size + 1;
  }
  return result;
}

/** The git blob object id of buf (sha1 or sha256, matching the repository's object format). */
function blobOid(buf, algo) {
  return crypto.createHash(algo).update(`blob ${buf.length}\0`).update(buf).digest('hex');
}

function objectFormat(commit) {
  return commit.length === 64 ? 'sha256' : 'sha1';
}

module.exports = { gitBinary, resolveCommit, lsTree, readBlobs, blobOid, objectFormat };
