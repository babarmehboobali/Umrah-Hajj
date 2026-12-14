'use strict';
/**
 * Release verifier: shared helpers. Node built-ins only (no npm dependency, nothing from the app, its Metro, Babel,
 * Expo, EAS or npm configuration).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

class VerifyError extends Error {}

function fail(msg) {
  throw new VerifyError(msg);
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function sha256File(p) {
  return sha256(fs.readFileSync(p));
}

/** Files under dir (regular files and symlinks, not followed), relative paths with '/' separators, sorted. */
function walk(dir, { skip = () => false } = {}) {
  const out = [];
  const rec = (abs, rel) => {
    let entries;
    try {
      entries = fs.readdirSync(abs, { withFileTypes: true });
    } catch (e) {
      fail(`${abs} cannot be read (${e.code || e.message}) (fail closed)`);
    }
    for (const e of entries) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (skip(r, e)) continue;
      const a = path.join(abs, e.name);
      if (e.isDirectory()) rec(a, r);
      else if (e.isFile() || e.isSymbolicLink()) out.push({ rel: r, abs: a, symlink: e.isSymbolicLink() });
      else fail(`${a} is not a regular file or directory (fail closed)`);
    }
  };
  rec(dir, '');
  return out.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
}

/** JSON with sorted keys (records and digests must not depend on key order). */
function canonicalJson(v) {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(v[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v);
}

function readJson(p, label) {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (e) {
    fail(`${label || p} cannot be read as JSON (${e.code || e.message}) (fail closed)`);
  }
}

/** A glob subset: '**' (any number of path segments), '*' (within one segment), literal text otherwise. */
function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      if (glob[i + 2] === '/') {
        re += '(?:.*/)?';
        i += 2;
      } else {
        re += '.*';
        i += 1;
      }
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`, 'i');
}

function matchesAny(rel, globs) {
  return globs.some((g) => globToRegExp(g).test(rel));
}

const AUDIO_EXTENSIONS = /\.(mp3|m4a|aac|wav|wave|ogg|oga|opus|flac|caf|aif|aiff|amr|3gp|wma|mid|midi|weba|mp2|mpga|m4b|aifc)$/i;

/** Audio by its first bytes: ID3, an MPEG audio frame, RIFF/WAVE, Ogg, FLAC, MP4/M4A/3GP 'ftyp', AIFF, AMR, CAF. */
function sniffAudio(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf.subarray(0, 3).toString('latin1') === 'ID3') return 'ID3/MP3';
  if (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0 && (buf[1] & 0x06) !== 0 && (buf[2] & 0xf0) !== 0xf0 && (buf[2] & 0x0c) !== 0x0c) return 'MPEG audio';
  const a = buf.subarray(0, 4).toString('latin1');
  if (a === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WAVE') return 'WAVE';
  if (a === 'OggS') return 'Ogg';
  if (a === 'fLaC') return 'FLAC';
  if (a === 'caff') return 'CAF';
  if (a === 'FORM' && /^AIF[FC]$/.test(buf.subarray(8, 12).toString('latin1'))) return 'AIFF';
  if (buf.subarray(0, 5).toString('latin1') === '#!AMR') return 'AMR';
  if (buf.subarray(4, 8).toString('latin1') === 'ftyp' && /^(M4A |M4B |mp42|isom|3gp|dash)/.test(buf.subarray(8, 12).toString('latin1'))) return 'MP4 audio';
  return null;
}

module.exports = { VerifyError, fail, sha256, sha256File, walk, canonicalJson, readJson, globToRegExp, matchesAny, AUDIO_EXTENSIONS, sniffAudio };
