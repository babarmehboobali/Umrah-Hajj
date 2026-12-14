/**
 * JSON Canonicalization Scheme (RFC 8785) with the SPIN record profile (API_CONTRACT.md §2.5).
 *
 * Profile `record` (signed records and everything nested in them): member names match `^[a-z][a-z0-9_]{0,31}$` (so
 * sorting by UTF-16 code units equals byte order), numbers are integers within ±(2^53 − 1), no floats, strings are
 * sequences of Unicode scalar values.
 *
 * Profile `general` (the sealed request plaintext of §2.6, whose `headers` and `query` carry names such as
 * `x-spin-auth`): any member name that is a scalar string, sorted by UTF-16 code units as RFC 8785 requires; numbers
 * are still integers within ±(2^53 − 1) because nothing in the SPIN API carries a float.
 */

import { isScalarString, utf8 } from './encoding';

export class JcsError extends Error {
  readonly code = 'INVALID_JCS';
  readonly path: string;
  constructor(message: string, path: string) {
    super(`${message} at ${path || '$'}`);
    this.name = 'JcsError';
    this.path = path;
  }
}

export type JcsProfile = 'record' | 'general';
export interface JcsOptions {
  profile?: JcsProfile;
}

const MEMBER_NAME = /^[a-z][a-z0-9_]{0,31}$/;
const MAX_DEPTH = 32;

function serializeString(s: string, path: string): string {
  if (!isScalarString(s)) throw new JcsError('string is not a sequence of Unicode scalar values', path);
  let out = '"';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 0x22) out += '\\"';
    else if (c === 0x5c) out += '\\\\';
    else if (c === 0x08) out += '\\b';
    else if (c === 0x0c) out += '\\f';
    else if (c === 0x0a) out += '\\n';
    else if (c === 0x0d) out += '\\r';
    else if (c === 0x09) out += '\\t';
    else if (c < 0x20) out += '\\u' + c.toString(16).padStart(4, '0');
    else out += s[i]!;
  }
  return out + '"';
}

function serialize(v: unknown, profile: JcsProfile, path: string, depth: number): string {
  if (depth > MAX_DEPTH) throw new JcsError('nesting too deep', path);
  if (v === null) return 'null';
  if (v === true) return 'true';
  if (v === false) return 'false';
  if (typeof v === 'string') return serializeString(v, path);
  if (typeof v === 'number') {
    if (!Number.isSafeInteger(v)) throw new JcsError('number is not an integer within ±(2^53 − 1)', path);
    return Object.is(v, -0) ? '0' : String(v);
  }
  if (Array.isArray(v)) {
    const parts: string[] = [];
    for (let i = 0; i < v.length; i++) parts.push(serialize(v[i], profile, `${path}[${i}]`, depth + 1));
    return `[${parts.join(',')}]`;
  }
  if (typeof v === 'object') {
    const proto = Object.getPrototypeOf(v);
    if (proto !== Object.prototype && proto !== null) throw new JcsError('only plain objects can be canonicalised', path);
    const keys = Object.keys(v as Record<string, unknown>);
    for (const k of keys) {
      if (profile === 'record' ? !MEMBER_NAME.test(k) : !isScalarString(k)) throw new JcsError(`member name ${JSON.stringify(k)} is not allowed`, path);
    }
    keys.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const parts: string[] = [];
    for (const k of keys) {
      parts.push(`${serializeString(k, path)}:${serialize((v as Record<string, unknown>)[k], profile, `${path}.${k}`, depth + 1)}`);
    }
    return `{${parts.join(',')}}`;
  }
  throw new JcsError(`value of type ${typeof v} cannot be canonicalised`, path);
}

/** Canonical JSON text. Throws JcsError when the value is outside the profile. */
export function jcs(value: unknown, options: JcsOptions = {}): string {
  return serialize(value, options.profile ?? 'record', '', 0);
}

export function jcsBytes(value: unknown, options: JcsOptions = {}): Uint8Array {
  return utf8(jcs(value, options));
}

/**
 * Parses JSON text and refuses duplicate member names, so that a transmitted record can never mean two different
 * things (§2.5: "whitespace or duplicate keys in a transmitted record cannot change what was verified").
 */
export function parseJsonStrict(text: string): unknown {
  const value = JSON.parse(text) as unknown;
  // JSON.parse keeps the last duplicate silently; count member names per object in the source text to detect them.
  let i = 0;
  const stack: Array<Set<string> | null> = [];
  let expectKey = false;
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === '"') {
      let j = i + 1;
      while (text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      const top = stack[stack.length - 1];
      if (expectKey && top) {
        const key = JSON.parse(text.slice(i, j + 1)) as string;
        if (top.has(key)) throw new JcsError(`duplicate member name ${JSON.stringify(key)}`, '');
        top.add(key);
        expectKey = false;
      }
      i = j + 1;
      continue;
    }
    if (ch === '{') {
      stack.push(new Set());
      expectKey = true;
    } else if (ch === '[') {
      stack.push(null);
    } else if (ch === '}' || ch === ']') {
      stack.pop();
    } else if (ch === ',') {
      expectKey = stack[stack.length - 1] instanceof Set;
    }
    i++;
  }
  return value;
}
