/**
 * Nearby Connections advertising/discovery retry helpers (v11.4.2).
 * STATUS_RADIO_ERROR (8007) and other transient radio failures are retried
 * with backoff. User-facing Problems copy stays friendly; the raw status
 * stays in diagnostics only.
 */

/** Backoff after failures 1–4; later failures use NEARBY_RETRY_STEADY_MS. */
export const NEARBY_RETRY_BACKOFF_MS = [2_000, 5_000, 15_000, 30_000] as const;
export const NEARBY_RETRY_STEADY_MS = 60_000;
export const NEARBY_RETRY_TIP_AFTER = 3;

/** Machine token reported by native while a retry is in flight. */
export const NEARBY_RETRY_TOKEN = 'nearby_busy_retry';

/** Google Nearby Connections / Common Status Codes that are worth retrying. */
export const TRANSIENT_NEARBY_STATUS_CODES: ReadonlySet<number> = new Set([
  8007, // STATUS_RADIO_ERROR — radio busy
  8009, // STATUS_OUT_OF_ORDER_API_CALL — clean stop then restart
  8012, // STATUS_ENDPOINT_IO_ERROR
  13, // CommonStatusCodes.ERROR
  14, // INTERRUPTED
  15, // TIMEOUT
  7, // NETWORK_ERROR
]);

export const TRANSIENT_NEARBY_STATUS_NAMES: ReadonlySet<string> = new Set([
  'STATUS_RADIO_ERROR',
  'STATUS_OUT_OF_ORDER_API_CALL',
  'STATUS_ENDPOINT_IO_ERROR',
  'STATUS_ERROR',
  'STATUS_TIMEOUT',
  'STATUS_INTERRUPTED',
  'NETWORK_ERROR',
]);

export interface NearbyRetryInfo {
  failures: number;
  code: string;
  name: string;
}

export function nearbyRetryDelayMs(failureCount: number): number {
  const n = Number.isFinite(failureCount) ? Math.floor(failureCount) : 1;
  const i = Math.max(1, n) - 1;
  if (i < NEARBY_RETRY_BACKOFF_MS.length) return NEARBY_RETRY_BACKOFF_MS[i]!;
  return NEARBY_RETRY_STEADY_MS;
}

export function shouldRetryNearbyRadio(opts: {
  running: boolean;
  foreground: boolean;
  transient: boolean;
}): boolean {
  return Boolean(opts.running && opts.foreground && opts.transient);
}

function extractStatusCode(raw: string): number | null {
  const token = raw.match(/(?:^|[^\d])(8007|8009|8012)\b/);
  if (token) return Number(token[1]);
  const labeled = raw.match(/\bstatus(?:\s*code)?\s*[:=]?\s*(\d{1,5})\b/i);
  if (labeled) return Number(labeled[1]);
  const leading = raw.match(/^(\d{1,5})\s*:/);
  if (leading) return Number(leading[1]);
  return null;
}

function extractStatusName(raw: string): string | null {
  const m = raw.match(/\b(STATUS_[A-Z0-9_]+|NETWORK_ERROR)\b/);
  return m ? m[1]! : null;
}

export function isTransientNearbyError(codeOrMessage: number | string | null | undefined): boolean {
  if (codeOrMessage == null) return false;
  if (typeof codeOrMessage === 'number') return TRANSIENT_NEARBY_STATUS_CODES.has(codeOrMessage);
  const text = String(codeOrMessage);
  if (text.startsWith(`${NEARBY_RETRY_TOKEN}:`)) return true;
  const code = extractStatusCode(text);
  if (code != null && TRANSIENT_NEARBY_STATUS_CODES.has(code)) return true;
  const name = extractStatusName(text);
  if (name && TRANSIENT_NEARBY_STATUS_NAMES.has(name)) return true;
  return /STATUS_RADIO_ERROR|\b8007\b/i.test(text);
}

export function encodeNearbyRetryError(failures: number, code?: number | string | null, name?: string | null): string {
  const safeFail = Number.isFinite(failures) && failures > 0 ? Math.floor(failures) : 1;
  return `${NEARBY_RETRY_TOKEN}:${safeFail}:${code ?? ''}:${name ?? ''}`;
}

export function parseNearbyRetryError(raw: string | null | undefined): NearbyRetryInfo | null {
  if (!raw) return null;
  const text = String(raw);
  if (text.startsWith(`${NEARBY_RETRY_TOKEN}:`)) {
    const parts = text.split(':');
    const failures = Number(parts[1]) || 1;
    return { failures, code: parts[2] ?? '', name: parts.slice(3).join(':') };
  }
  if (isTransientNearbyError(text)) {
    return {
      failures: 1,
      code: extractStatusCode(text)?.toString() ?? '',
      name: extractStatusName(text) ?? '',
    };
  }
  return null;
}

export function formatNearbyProblemDetail(
  raw: string,
  strings: { nearbyBusyRetrying: string; nearbyRetryBluetoothTip: string },
): string {
  const parsed = parseNearbyRetryError(raw);
  if (!parsed) return raw;
  if (parsed.failures >= NEARBY_RETRY_TIP_AFTER) {
    return `${strings.nearbyBusyRetrying} ${strings.nearbyRetryBluetoothTip}`;
  }
  return strings.nearbyBusyRetrying;
}

/** Raw status for the Radio diagnostics screen only. */
export function formatNearbyDiagnosticDetail(raw: string): string {
  const parsed = parseNearbyRetryError(raw);
  if (!parsed) return raw;
  const bits = [parsed.code, parsed.name].filter((p) => p.length > 0);
  const status = bits.length ? bits.join(': ') : 'transient radio error';
  return `Nearby advertising/discovery failed: ${status} (retry ${parsed.failures})`;
}
