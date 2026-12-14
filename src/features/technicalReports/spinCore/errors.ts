/**
 * Error responses and what the client does with them (documentation/identity/API_CONTRACT.md §4, §1 Retry-After,
 * §7.1, §9; ARCHITECTURE.md §3 client behaviour on DEVICE_REVOKED, D-48; §11.13 pending registrations preserved).
 *
 * Clients act on `code` only. Any 5xx other than 503 is treated as RETRY_LATER. 428, 429, 503, ACCOUNT_RESTRICTED and
 * VERIFICATION_REQUIRED never remove an operation from the outbox; nothing here ever drops one.
 */

import { matches } from './encoding';

export const ERROR_HTTP: Readonly<Record<string, number>> = {
  INVALID_REQUEST: 400,
  UNSUPPORTED_VERSION: 400,
  AUTHORIZATION_REQUIRED: 401,
  REQUEST_EXPIRED: 401,
  INVALID_IDENTITY: 422,
  DEVICE_REVOKED: 403,
  ACCOUNT_SUSPENDED: 403,
  ACCOUNT_RESTRICTED: 403,
  VERIFICATION_REQUIRED: 403,
  VERIFICATION_FAILED: 422,
  ACCOUNT_NOT_ACTIVE: 409,
  FORBIDDEN: 403,
  CONSENT_REQUIRED: 403,
  NOT_FOUND: 404,
  USERNAME_TAKEN: 409,
  USERNAME_INVALID: 422,
  VERSION_CONFLICT: 409,
  IDEMPOTENCY_MISMATCH: 422,
  LINK_INVALID: 410,
  RECOVERY_FAILED: 403,
  RATE_LIMITED: 429,
  WORK_REQUIRED: 428,
  LINK_CERT_EXPIRED: 409,
  DEVICE_LIMIT_REACHED: 409,
  PAYLOAD_TOO_LARGE: 413,
  RETRY_LATER: 503,
};

export interface SpinError {
  code: string;
  http: number;
  message: string;
  details: Record<string, unknown>;
  /** From Retry-After (seconds) or error.retry_after_s. */
  retry_after_s: number | null;
  server_time: number | null;
  request_id: string | null;
  /** True when the body did not follow #/$defs/Error and the code was inferred from the HTTP status. */
  inferred: boolean;
}

function retryAfterHeader(headers: Record<string, string | undefined> | undefined): number | null {
  if (!headers) return null;
  for (const k of Object.keys(headers)) {
    if (k.toLowerCase() === 'retry-after') {
      const v = headers[k];
      if (v !== undefined && /^[0-9]{1,6}$/.test(v.trim())) return Number(v.trim());
    }
  }
  return null;
}

/** Inner error object (also the `error` of a sync push result). Null when it does not follow §1.1 Error. */
export function parseErrorObject(e: unknown, http: number | null): SpinError | null {
  if (e === null || typeof e !== 'object' || Array.isArray(e)) return null;
  const o = e as Record<string, unknown>;
  if (!matches('ErrorCode', o.code)) return null;
  const details = o.details !== null && typeof o.details === 'object' && !Array.isArray(o.details) ? (o.details as Record<string, unknown>) : {};
  const ra = typeof o.retry_after_s === 'number' && Number.isInteger(o.retry_after_s) && o.retry_after_s >= 1 ? o.retry_after_s : null;
  return {
    code: o.code as string,
    http: http ?? ERROR_HTTP[o.code as string] ?? 400,
    message: typeof o.message === 'string' ? o.message.slice(0, 200) : '',
    details,
    retry_after_s: ra,
    server_time: typeof o.server_time === 'number' ? o.server_time : null,
    request_id: typeof o.request_id === 'string' ? o.request_id : null,
    inferred: false,
  };
}

/** A non-2xx HTTP response (direct) or an inner status of a verified sealed response. */
export function parseErrorResponse(http: number, headers: Record<string, string | undefined> | undefined, body: string | Record<string, unknown> | null): SpinError {
  let parsed: SpinError | null = null;
  let obj: unknown = body;
  if (typeof body === 'string') {
    try {
      obj = JSON.parse(body);
    } catch {
      obj = null;
    }
  }
  if (obj !== null && typeof obj === 'object' && !Array.isArray(obj)) parsed = parseErrorObject((obj as Record<string, unknown>).error, http);
  const header = retryAfterHeader(headers);
  if (parsed === null) {
    parsed = {
      code: http >= 500 ? 'RETRY_LATER' : http === 429 ? 'RATE_LIMITED' : http === 428 ? 'WORK_REQUIRED' : 'UNKNOWN_ERROR',
      http, message: '', details: {}, retry_after_s: null, server_time: null, request_id: null, inferred: true,
    };
  }
  // §4: any 5xx other than 503 is treated as RETRY_LATER.
  if (http >= 500 && parsed.code !== 'RETRY_LATER') parsed = { ...parsed, code: 'RETRY_LATER' };
  if (header !== null) parsed = { ...parsed, retry_after_s: Math.max(header, parsed.retry_after_s ?? 0) };
  return parsed;
}

/** What the outbox does with the operation. */
export type Disposition =
  /** Keep queued; retry no sooner than Retry-After, with back-off. */
  | 'retry_after'
  /** Keep queued; re-sign the transport headers (corrected clock) and retry now. */
  | 'resign_now'
  /** Keep queued; compute a work stamp of `work_bits` and resend. */
  | 'needs_work'
  /** Keep queued for a direct connection (sealed overflow). */
  | 'needs_direct'
  /** Keep; the SDK must rebuild the body (new operation_id): re-sign records, refetch and merge. */
  | 'needs_rebuild'
  /** Keep; waits for an account or device state change (or the user), retried at the back-off cap. */
  | 'held'
  /** Final for this body: kept until the app has explained it and removes it. Never silently dropped. */
  | 'refused';

export type ClientAction =
  | 'fix_request' | 'update_app' | 'reauthenticate' | 'resign_with_sd1' | 'correct_clock_and_resign'
  | 'resign_with_current_key' | 'relink' | 'identity_refused' | 'defensive_registration' | 'go_revoked'
  | 'show_suspended' | 'show_restriction' | 'offer_verification' | 'offer_evidence_or_appeal' | 'restart_verification'
  | 'show_account_state' | 'show_contested_recovery' | 'use_primary_install' | 'show_consent' | 'not_found'
  | 'pick_another_username' | 'refetch_merge_resubmit' | 'stale_cancel' | 'new_operation_id' | 'start_link_again'
  | 'restart_recovery' | 'check_recovery_code' | 'keep_queued' | 'compute_work' | 'offer_device_revoke_or_rescue'
  | 'offer_device_revoke' | 'send_direct' | 'renew_link_cert' | 'unknown_error';

export interface ActionContext {
  /** The install holds the **current** account key in secure storage (ARCHITECTURE §3, D-48). */
  holdsCurrentAccountKey?: boolean;
  /** Account state as last known (for DEVICE_LIMIT_REACHED: rescue rotation is not offered in RECOVERY_PENDING). */
  accountStatus?: 'REGISTERED' | 'RECOVERY_PENDING' | 'SUSPENDED' | 'DELETION_PENDING';
}

export interface ClientDecision {
  action: ClientAction;
  disposition: Disposition;
  retry_after_s?: number;
  work_bits?: number;
  /** After defensive registration: read GET /v1/accounts/me and show pending recovery, deletion or code (D-48 step 4). */
  then_read_account?: boolean;
}

function reason(e: SpinError): unknown {
  return e.details.reason;
}

export function clientActionFor(e: SpinError, ctx: ActionContext = {}): ClientDecision {
  const ra = e.retry_after_s ?? undefined;
  switch (e.code) {
    case 'INVALID_REQUEST':
      return { action: 'fix_request', disposition: 'refused' };
    case 'UNSUPPORTED_VERSION':
      return { action: 'update_app', disposition: 'held' };
    case 'AUTHORIZATION_REQUIRED':
      return reason(e) === 'sd1_required' ? { action: 'resign_with_sd1', disposition: 'resign_now' } : { action: 'reauthenticate', disposition: 'resign_now' };
    case 'REQUEST_EXPIRED':
      return { action: 'correct_clock_and_resign', disposition: 'resign_now' };
    case 'INVALID_IDENTITY': {
      const r = reason(e);
      if (r === 'stale_key_version' || r === 'revoked_key') return { action: 'resign_with_current_key', disposition: 'needs_rebuild' };
      // A pre-v1.4 server reports an expired linked certificate this way; v1.4 servers answer LINK_CERT_EXPIRED
      // instead. Either way: re-link, then the same registration with the new certificate replaces the entry under a
      // new operation_id (§6.13); it is never dropped.
      if (r === 'cert_expired') return { action: 'relink', disposition: 'needs_rebuild' };
      return { action: 'identity_refused', disposition: 'refused' };
    }
    case 'DEVICE_REVOKED':
      // D-48: an install that still holds the current account key registers a new device key at once (defensive
      // registration) unless the revocation says the key was superseded; otherwise REVOKED.
      if (ctx.holdsCurrentAccountKey === true && reason(e) !== 'key_superseded') {
        return { action: 'defensive_registration', disposition: 'held', then_read_account: true };
      }
      return { action: 'go_revoked', disposition: 'refused' };
    case 'ACCOUNT_SUSPENDED':
      return { action: 'show_suspended', disposition: 'held' };
    case 'ACCOUNT_RESTRICTED':
      return { action: 'show_restriction', disposition: 'retry_after', retry_after_s: ra };
    case 'VERIFICATION_REQUIRED':
      return reason(e) === 'review_pending' ? { action: 'offer_evidence_or_appeal', disposition: 'held' } : { action: 'offer_verification', disposition: 'held' };
    case 'VERIFICATION_FAILED':
      return { action: 'restart_verification', disposition: 'refused' };
    case 'ACCOUNT_NOT_ACTIVE':
      if (reason(e) === 'purge_due') return { action: 'go_revoked', disposition: 'refused' };
      if (reason(e) === 'contested') return { action: 'show_contested_recovery', disposition: 'refused' };
      return { action: 'show_account_state', disposition: 'held' };
    case 'FORBIDDEN':
      return { action: 'use_primary_install', disposition: 'refused' };
    case 'CONSENT_REQUIRED':
      return { action: 'show_consent', disposition: 'held' };
    case 'NOT_FOUND':
      return { action: 'not_found', disposition: 'refused' };
    case 'USERNAME_TAKEN':
    case 'USERNAME_INVALID':
      return { action: 'pick_another_username', disposition: 'refused' };
    case 'VERSION_CONFLICT':
      return reason(e) === 'stale_cancel' ? { action: 'stale_cancel', disposition: 'refused' } : { action: 'refetch_merge_resubmit', disposition: 'needs_rebuild' };
    case 'IDEMPOTENCY_MISMATCH':
      return { action: 'new_operation_id', disposition: 'needs_rebuild' };
    case 'LINK_INVALID':
      return { action: 'start_link_again', disposition: 'refused' };
    case 'RECOVERY_FAILED':
      return reason(e) === 'state_changed' ? { action: 'restart_recovery', disposition: 'refused' } : { action: 'check_recovery_code', disposition: 'refused' };
    case 'RATE_LIMITED':
    case 'RETRY_LATER':
      return { action: 'keep_queued', disposition: 'retry_after', retry_after_s: ra };
    case 'WORK_REQUIRED': {
      const bits = e.details.bits;
      return { action: 'compute_work', disposition: 'needs_work', work_bits: typeof bits === 'number' && Number.isInteger(bits) ? bits : undefined };
    }
    case 'LINK_CERT_EXPIRED':
      // v1.4 (Y-07, D-59; API §4, §6.13, §9): transient, nothing stored. The SDK renews the linked certificate for the
      // same device key from the confirming install, then replaces the entry with the same registration carrying the
      // new certificate under a new operation_id. Resending the same body would only repeat the expired certificate.
      return { action: 'renew_link_cert', disposition: 'needs_rebuild' };
    case 'DEVICE_LIMIT_REACHED':
      return ctx.holdsCurrentAccountKey === true && ctx.accountStatus !== 'RECOVERY_PENDING'
        ? { action: 'offer_device_revoke_or_rescue', disposition: 'held' }
        : { action: 'offer_device_revoke', disposition: 'held' };
    case 'PAYLOAD_TOO_LARGE':
      return reason(e) === 'sealed_overflow' ? { action: 'send_direct', disposition: 'needs_direct' } : { action: 'fix_request', disposition: 'refused' };
    default:
      // A code this build does not know (a newer server): never drop; 5xx was already mapped to RETRY_LATER.
      return { action: 'unknown_error', disposition: 'held' };
  }
}
