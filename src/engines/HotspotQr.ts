/** v11.2 range: camera-scannable Wi-Fi QR text for the leader's offline group Wi-Fi (from the Gemini draft, reviewed). */
export interface ParsedWifiQr {
  ssid: string;
  passphrase: string;
}

/**
 * Escapes special characters per the ZXing / Android Wi-Fi QR specification:
 * `\`, `;`, `,`, `:` must be backslash-escaped.
 */
export function escapeWifiQrField(value: string): string {
  return value.replace(/([\\;,:"])/g, '\\$1');
}

/**
 * Unescapes backslash-escaped sequences from a `WIFI:` QR payload field.
 */
export function unescapeWifiQrField(value: string): string {
  let out = '';
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    if (ch === '\\' && i + 1 < value.length) {
      out += value[i + 1];
      i += 1;
    } else {
      out += ch;
    }
  }
  return out;
}

/**
 * Formats an Android/iOS camera-scannable WPA2 Wi-Fi QR string:
 * `WIFI:T:WPA;S:<escaped-ssid>;P:<escaped-passphrase>;;`
 */
export function formatWifiQrPayload(ssid: string, passphrase: string): string {
  const cleanSsid = ssid.trim();
  if (!cleanSsid) {
    throw new Error('Hotspot SSID must not be empty');
  }
  const escapedSsid = escapeWifiQrField(cleanSsid);
  const escapedPass = escapeWifiQrField(passphrase);
  return `WIFI:T:WPA;S:${escapedSsid};P:${escapedPass};;`;
}

/**
 * Splits a `WIFI:` body on unescaped `;` delimiters.
 */
function splitUnescapedSemicolons(input: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let escaped = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (escaped) {
      current += `\\${ch}`;
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      escaped = true;
      continue;
    }
    if (ch === ';') {
      tokens.push(current);
      current = '';
      continue;
    }
    current += ch;
  }

  if (escaped) {
    current += '\\';
  }
  if (current.length > 0) {
    tokens.push(current);
  }

  return tokens;
}

/**
 * Parses a standard `WIFI:T:WPA;S:...;P:...;;` QR string cleanly,
 * preserving escaped `;`, `:`, `,`, and `\` characters inside SSID or passphrase.
 */
export function parseWifiQrPayload(raw: string): ParsedWifiQr | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed.toUpperCase().startsWith('WIFI:')) {
    return null;
  }

  const body = trimmed.slice(5);
  const tokens = splitUnescapedSemicolons(body);

  let ssid: string | null = null;
  let passphrase = '';

  for (const token of tokens) {
    if (!token) continue;
    const colonIdx = token.indexOf(':');
    if (colonIdx <= 0) continue;

    const key = token.slice(0, colonIdx).toUpperCase();
    const rawVal = token.slice(colonIdx + 1);

    if (key === 'S') {
      ssid = unescapeWifiQrField(rawVal);
    } else if (key === 'P') {
      passphrase = unescapeWifiQrField(rawVal);
    }
  }

  if (!ssid || ssid.trim().length === 0) {
    return null;
  }

  return {
    ssid,
    passphrase,
  };
}
