'use strict';
/**
 * Release verifier: the string literals written in a JavaScript / TypeScript source file, without a parser package
 * (zero dependencies). It recognises comments, the three quote forms, template literals (only those without
 * substitutions are values; strings inside `${...}` are still found), regular-expression literals and object property
 * names (a string directly followed by ':' after '{' or ','; these are names, not values). It fails closed on an
 * unterminated literal or comment. __tests__/islFixR6ReleaseVerifier.test.ts checks that it finds exactly the values
 * the TypeScript parser finds in src/content/internalReview.
 */
const { fail } = require('./common');

const REGEX_AFTER = new Set(['(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '<', '>', '~', '^', '=>', '']);
const REGEX_AFTER_WORDS = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await']);

function decodeEscape(src, i) {
  // src[i] is the character after the backslash. Returns [text, nextIndex].
  const c = src[i];
  switch (c) {
    case 'n': return ['\n', i + 1];
    case 'r': return ['\r', i + 1];
    case 't': return ['\t', i + 1];
    case 'b': return ['\b', i + 1];
    case 'f': return ['\f', i + 1];
    case 'v': return ['\v', i + 1];
    case '0':
      if (!/[0-9]/.test(src[i + 1] || '')) return ['\0', i + 1];
      break;
    case 'x': {
      const h = src.slice(i + 1, i + 3);
      if (/^[0-9a-fA-F]{2}$/.test(h)) return [String.fromCharCode(parseInt(h, 16)), i + 3];
      fail('bad \\x escape (fail closed)');
      break;
    }
    case 'u': {
      if (src[i + 1] === '{') {
        const end = src.indexOf('}', i + 2);
        const h = src.slice(i + 2, end);
        if (end > 0 && /^[0-9a-fA-F]{1,6}$/.test(h) && parseInt(h, 16) <= 0x10ffff) return [String.fromCodePoint(parseInt(h, 16)), end + 1];
        fail('bad \\u{} escape (fail closed)');
      }
      const h = src.slice(i + 1, i + 5);
      if (/^[0-9a-fA-F]{4}$/.test(h)) return [String.fromCharCode(parseInt(h, 16)), i + 5];
      fail('bad \\u escape (fail closed)');
      break;
    }
    case '\r':
      return ['', src[i + 1] === '\n' ? i + 2 : i + 1];
    case '\n':
    case ' ':
    case ' ':
      return ['', i + 1];
    default:
      break;
  }
  if (c === undefined) fail('unterminated escape (fail closed)');
  return [c, i + 1];
}

/**
 * @returns {{ values: string[], names: string[] }} string values (in source order) and property-name strings.
 */
function extractStringLiterals(src) {
  const values = [];
  const names = [];
  let i = 0;
  let prev = ''; // previous significant token (punctuator, 'word', 'literal', or a keyword)
  const braceStack = []; // for template literals: 'tpl' marks a '${' opened inside a template
  const n = src.length;

  const skipWsComments = (j) => {
    for (;;) {
      while (j < n && /\s/.test(src[j])) j++;
      if (src[j] === '/' && src[j + 1] === '/') {
        while (j < n && src[j] !== '\n') j++;
      } else if (src[j] === '/' && src[j + 1] === '*') {
        const e = src.indexOf('*/', j + 2);
        if (e < 0) fail('unterminated comment (fail closed)');
        j = e + 2;
      } else return j;
    }
  };

  const readQuoted = (q) => {
    let out = '';
    i++;
    for (;;) {
      if (i >= n) fail('unterminated string literal (fail closed)');
      const c = src[i];
      if (c === q) {
        i++;
        return out;
      }
      if (c === '\\') {
        const [t, ni] = decodeEscape(src, i + 1);
        out += t;
        i = ni;
        continue;
      }
      if (c === '\n') fail('line break inside a string literal (fail closed)');
      out += c;
      i++;
    }
  };

  /** Reads template text from i (just after '`' or '}') to the next '`' or '${'. Returns [text, endedWithBacktick]. */
  const readTemplateChunk = () => {
    let out = '';
    for (;;) {
      if (i >= n) fail('unterminated template literal (fail closed)');
      const c = src[i];
      if (c === '`') {
        i++;
        return [out, true];
      }
      if (c === '$' && src[i + 1] === '{') {
        i += 2;
        return [out, false];
      }
      if (c === '\\') {
        const [t, ni] = decodeEscape(src, i + 1);
        out += t;
        i = ni;
        continue;
      }
      if (c === '\r') {
        out += '\n';
        i += src[i + 1] === '\n' ? 2 : 1;
        continue;
      }
      out += c;
      i++;
    }
  };

  const pushString = (text) => {
    const j = skipWsComments(i);
    if (src[j] === ':' && (prev === '{' || prev === ',')) names.push(text);
    else values.push(text);
    prev = 'literal';
  };

  while (i < n) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '/') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const e = src.indexOf('*/', i + 2);
      if (e < 0) fail('unterminated comment (fail closed)');
      i = e + 2;
      continue;
    }
    if (c === "'" || c === '"') {
      pushString(readQuoted(c));
      continue;
    }
    if (c === '`') {
      i++;
      const [text, ended] = readTemplateChunk();
      if (ended) pushString(text);
      else {
        braceStack.push('tpl');
        prev = '(';
      }
      continue;
    }
    if (c === '}' && braceStack.length && braceStack[braceStack.length - 1] === 'tpl') {
      braceStack.pop();
      i++;
      const [, ended] = readTemplateChunk();
      if (!ended) {
        braceStack.push('tpl');
        prev = '(';
      } else prev = 'literal';
      continue;
    }
    if (c === '{') {
      braceStack.push('{');
      prev = '{';
      i++;
      continue;
    }
    if (c === '}') {
      braceStack.pop();
      prev = '}';
      i++;
      continue;
    }
    if (c === '/') {
      if (REGEX_AFTER.has(prev) || REGEX_AFTER_WORDS.has(prev)) {
        // Regular-expression literal.
        i++;
        let inClass = false;
        for (;;) {
          if (i >= n || src[i] === '\n') fail('unterminated regular expression literal (fail closed)');
          const d = src[i];
          if (d === '\\') i += 2;
          else {
            if (d === '[') inClass = true;
            else if (d === ']') inClass = false;
            else if (d === '/' && !inClass) {
              i++;
              break;
            }
            i++;
          }
        }
        while (i < n && /[a-z]/i.test(src[i])) i++;
        prev = 'literal';
        continue;
      }
      prev = '/';
      i++;
      continue;
    }
    if (/[A-Za-z_$\u0080-￿]/.test(c)) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_$\u0080-￿]/.test(src[j])) j++;
      const word = src.slice(i, j);
      prev = REGEX_AFTER_WORDS.has(word) ? word : 'word';
      i = j;
      continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      let j = i + 1;
      while (j < n && /[0-9A-Za-z_.]/.test(src[j])) j++;
      prev = 'literal';
      i = j;
      continue;
    }
    if (c === '=' && src[i + 1] === '>') {
      prev = '=>';
      i += 2;
      continue;
    }
    if (c === ')' || c === ']') {
      prev = 'word';
      i++;
      continue;
    }
    prev = c;
    i++;
  }
  if (braceStack.includes('tpl')) fail('unterminated template literal (fail closed)');
  return { values, names };
}

module.exports = { extractStringLiterals };
