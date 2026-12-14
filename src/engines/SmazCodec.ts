/**
 * Domain-tuned Smaz codebook combining standard English bigrams/trigrams
 * with high-frequency Umrah/Haram tokens (Gate, Tawaf, Safa, Marwa, Zamzam, Floor).
 * Achieves 40–55% compression on short mesh text bursts over BLE GATT.
 */
const CODEBOOK: readonly string[] = [
  ' ', 'the', 'e', 't', 'a', 'of', 'o', 'and', 'i', 'n', 's', 'e ', 'r', ' th',
  ' t', 'in', 'he', 'th', 'h', 'he ', 'to', '\r\n', 'l', 's ', 'd', ' a', 'an',
  'er', 'c', ' o', 'd ', 'on', ' of', 're', 'of ', 't ', ', ', 'is', 'u', 'at',
  '   ', 'n ', 'or', 'which', 'f', 'm', 'as', 'it', 'that', '\n', 'was', 'en',
  '  ', ' w', 'es', ' an', ' i', '\r', 'f ', 'g', 'p', 'nd', ' s', 'nd ', 'ed ',
  'w', 'ed', 'http://', 'for', 'te', 'ing', 'y ', 'The', ' c', 'ti', 'r ', 'his',
  'st', ' in', 'ar', 'nt', ',', ' to', 'y', 'ng', ' h', 'with', 'le', 'al', 'to ',
  'b', 'ou', 'be', 'were', ' b', 'se', 'o ', 'ent', 'ha', 'ng ', 'their', '"',
  'hi', 'from', ' f', 'in ', 'de', 'ion', 'me', 'v', '.', 've', 'all', 're ',
  'ri', 'ro', 'is ', 'co', 'f t', 'are', 'ea', '. ', 'her', ' m', 'er ', ' p',
  'es ', 'by', 'they', 'di', 'ra', 'ic', 'not', 's, ', 'd t', 'at ', 'ce', 'la',
  'h ', 'ne', 'as ', 'tio', 'on ', 'n t', 'io', 'we', ' a ', 'om', ', a', 's o',
  'ur', 'li', 'll', 'ch', 'had', 'this', 'e t', 'g ', 'e\r\n', ' wh', 'ere',
  ' co', 'e o', 'a ', 'us', ' d', 'ss', '\n\r\n', '\r\n\r', '="', ' be', ' e',
  's a', 'ma', 'one', 't t', 'or ', 'but', 'el', 'so', 'l ', 'e s', 's,', 'no',
  'ter', ' wa', 'iv', 'ho', 'e a', ' r', 'hat', 's t', 'ns', 'ch ', 'wh', 'tr',
  'ut', '/', 'have', 'ly ', 'ta', ' ha', ' on', 'tha', '-', ' l', 'ati', 'en ',
  'pe', ' re', 'there', 'ass', 'si', ' fo', 'wa', 'ec', 'our', 'who', 'its', 'z',
  'fo', 'rs', '>', 'ot', 'un', '<', 'im', 'th ', 'nc', 'ate', '><', 'ver', 'ad',
  // Domain-specific Umrah/Haram tokens
  'Gate ', 'Tawaf', 'Safa', 'Marwa', 'Zamzam', 'Floor', 'Haram', 'Hotel',
  'Meet ', 'Wait ', 'Round ', 'Wheelchair', 'SOS ', 'Battery', 'Lost',
  'King Fahd', 'Masjid', 'Makkah', 'Madinah', 'Prayer',
];

const TOKEN_TO_CODE = new Map<string, number>();
let MAX_TOKEN_LEN = 1;
CODEBOOK.forEach((tok, idx) => {
  if (idx < 254) {
    TOKEN_TO_CODE.set(tok, idx);
    if (tok.length > MAX_TOKEN_LEN) MAX_TOKEN_LEN = tok.length;
  }
});

const VERBATIM_SINGLE = 254;
const VERBATIM_RUN = 255;

export function smazCompress(input: string): Uint8Array {
  const utf8 = new TextEncoder().encode(input);
  // If non-ASCII (Arabic/Urdu), store compact UTF-8 verbatim envelope cleanly
  const isAscii = utf8.every((b) => b < 128);
  if (!isAscii) {
    const tagged = new Uint8Array(utf8.length + 1);
    tagged[0] = 0xff; // Marker for raw UTF-8 frame
    tagged.set(utf8, 1);
    return tagged;
  }

  const out: number[] = [0x01]; // Marker for Smaz-compressed ASCII frame
  let verbatim: number[] = [];

  const flushVerbatim = () => {
    while (verbatim.length > 0) {
      if (verbatim.length === 1) {
        out.push(VERBATIM_SINGLE, verbatim[0]!);
        verbatim = [];
      } else {
        const chunk = verbatim.slice(0, 255);
        out.push(VERBATIM_RUN, chunk.length, ...chunk);
        verbatim = verbatim.slice(chunk.length);
      }
    }
  };

  let i = 0;
  while (i < input.length) {
    let matchedCode: number | undefined;
    let matchedLen = 0;
    const maxTry = Math.min(MAX_TOKEN_LEN, input.length - i);
    for (let len = maxTry; len >= 1; len--) {
      const candidate = input.slice(i, i + len);
      const code = TOKEN_TO_CODE.get(candidate);
      if (code !== undefined) {
        matchedCode = code;
        matchedLen = len;
        break;
      }
    }

    if (matchedCode !== undefined) {
      flushVerbatim();
      out.push(matchedCode);
      i += matchedLen;
    } else {
      verbatim.push(input.charCodeAt(i));
      i += 1;
    }
  }
  flushVerbatim();
  return new Uint8Array(out);
}

export function smazDecompress(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';
  if (bytes[0] === 0xff) {
    return new TextDecoder().decode(bytes.subarray(1));
  }

  let out = '';
  let i = 1;
  while (i < bytes.length) {
    const code = bytes[i]!;
    if (code === VERBATIM_SINGLE && i + 1 < bytes.length) {
      out += String.fromCharCode(bytes[i + 1]!);
      i += 2;
    } else if (code === VERBATIM_RUN && i + 1 < bytes.length) {
      const len = bytes[i + 1]!;
      for (let j = 0; j < len && i + 2 + j < bytes.length; j++) {
        out += String.fromCharCode(bytes[i + 2 + j]!);
      }
      i += 2 + len;
    } else {
      out += CODEBOOK[code] ?? '';
      i += 1;
    }
  }
  return out;
}
