'use strict';
/**
 * Release verifier: a strict ZIP reader for APK, AAB and IPA files (Node's zlib only). It reads the central directory
 * (what Android's package manager and iOS use), and fails closed on anything it cannot read exactly: ZIP64, encryption,
 * an unknown compression method, a size mismatch, a duplicate entry name, an entry whose local header names a
 * different file, or a path with '..' or a leading '/'.
 */
const zlib = require('zlib');
const { fail } = require('./common');

function zipEntries(buf, label) {
  const EOCD = 0x06054b50;
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) fail(`${label}: not a readable ZIP archive (no end of central directory) (fail closed)`);
  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) fail(`${label}: ZIP64 archive is not supported (fail closed)`);
  if (buf.readUInt16LE(eocd + 4) !== 0 || buf.readUInt16LE(eocd + 8) !== count) fail(`${label}: multi-disk ZIP archive (fail closed)`);
  const entries = [];
  const seen = new Set();
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) fail(`${label}: damaged central directory (fail closed)`);
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const nameBytes = buf.subarray(p + 46, p + 46 + nameLen);
    const name = nameBytes.toString('utf8');
    p += 46 + nameLen + extraLen + commentLen;
    if (name.startsWith('/') || name.split(/[\\/]/).includes('..') || name.includes('\\') || name.includes('\0')) fail(`${label}: entry name ${JSON.stringify(name)} is not a safe relative path (fail closed)`);
    if (seen.has(name)) fail(`${label}: duplicate entry ${name} (fail closed)`);
    seen.add(name);
    if (name.endsWith('/')) {
      if (size !== 0) fail(`${label}: directory entry ${name} has content (fail closed)`);
      continue;
    }
    if (flags & 1) fail(`${label}: entry ${name} is encrypted (fail closed)`);
    if (compSize === 0xffffffff || size === 0xffffffff || local === 0xffffffff) fail(`${label}: ZIP64 entry ${name} is not supported (fail closed)`);
    if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) fail(`${label}: entry ${name} has no local header (fail closed)`);
    const localNameLen = buf.readUInt16LE(local + 26);
    if (!buf.subarray(local + 30, local + 30 + localNameLen).equals(nameBytes)) fail(`${label}: entry ${name} has a different name in its local header (fail closed)`);
    const start = local + 30 + localNameLen + buf.readUInt16LE(local + 28);
    if (start + compSize > buf.length) fail(`${label}: entry ${name} runs past the end of the archive (fail closed)`);
    const raw = buf.subarray(start, start + compSize);
    entries.push({
      name,
      size,
      read: () => {
        let data;
        if (method === 0) data = raw;
        else if (method === 8) {
          try {
            data = zlib.inflateRawSync(raw);
          } catch (e) {
            fail(`${label}: entry ${name} cannot be inflated (${e.message}) (fail closed)`);
          }
        } else fail(`${label}: entry ${name} uses compression method ${method} (fail closed)`);
        if (data.length !== size) fail(`${label}: entry ${name} has the wrong size (fail closed)`);
        return data;
      },
    });
  }
  return entries;
}

const isZip = (buf) => buf.length >= 4 && buf.readUInt32LE(0) === 0x04034b50;

module.exports = { zipEntries, isZip };
