import { accountIdPattern, operationIdPattern, profileKeyPattern, readReport, received, reportWire } from './contract';

const retentionMs = 7 * 86_400_000;
export const maxReportAttempts = 4;

export type RegistrationAttempt = { operationId: string; accountId: string; deviceId: string };
export type RegistrationEvidence = RegistrationAttempt & { state: 'pending' | 'registered' };
export type RegistrationReply = { operationId: string; account_id: string; device_id: string; account_status: string };
type AccountStatus = 'offline' | 'pending' | 'registered';
export type ReportPhase = 'draft' | 'pending' | 'received' | 'cancelled' | 'deleted';
export type SavedReport = {
  wire: string;
  phase: ReportPhase;
  created: number;
  attempts: number;
  attempted: boolean;
  due: number;
  mode?: 'now' | 'connected';
  accountId?: string;
  realm?: string;
};

/** A refresh of the saved report cannot replace the editor's newer draft. */
export function reportForEditor(report: SavedReport | null | undefined, id: string): SavedReport | null {
  return report && readReport(report.wire)?.report_id === id ? report : null;
}

export interface SupportIo {
  profile(): Promise<string | null>;
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  now(): number;
  jitter(): number;
  allowed(): Promise<boolean>;
  authority(): ReportAuthority | null;
}

/** Provided by the authenticated identity client. It owns TLS, credentials and the account-bound request. */
export interface ReportAuthority {
  accountId: string;
  realm?: string;
  profileKey: string;
  send(wire: string, signal: AbortSignal): Promise<unknown>;
  deleteReport?(id:string,signal:AbortSignal): Promise<unknown>;
}

const recordKey = (profile: string) => 'technical-report.v1.' + profile;
const identityKey = (profile: string, realm: string) => 'registration-evidence.v1.' + profile + (realm ? '.' + realm : '');

function validAttempt(item: RegistrationAttempt): boolean {
  return typeof item?.accountId === 'string' && accountIdPattern.test(item.accountId) &&
    typeof item.operationId === 'string' && operationIdPattern.test(item.operationId) &&
    typeof item.deviceId === 'string' && operationIdPattern.test(item.deviceId);
}

export class SupportService {
  private tail: Promise<unknown> = Promise.resolve();
  private sending: { profile: string; wire: string; abort: AbortController } | undefined;

  constructor(private readonly io: SupportIo, private readonly realm = '') {}

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const current = this.tail.then(fn);
    this.tail = current.catch(() => undefined);
    return current;
  }

  private async requireProfile(profile: string): Promise<void> {
    if (!profileKeyPattern.test(profile) || await this.io.profile() !== profile) throw new Error('Profile unavailable');
  }

  private async registration(profile: string): Promise<RegistrationEvidence | null> {
    const json = await this.io.get(identityKey(profile,this.realm));
    if (!json) return null;
    const saved = JSON.parse(json) as RegistrationEvidence;
    if (!validAttempt(saved) || (saved.state !== 'pending' && saved.state !== 'registered')) {
      throw new Error('Registration evidence unreadable');
    }
    return saved;
  }

  /** Called after the signed identity SDK has durably queued its registration operation. */
  noteRegistrationQueued(profile: string, pending: RegistrationAttempt): Promise<void> {
    return this.serial(async () => {
      await this.requireProfile(profile);
      if (!validAttempt(pending)) throw new Error('Invalid registration attempt');
      const previous = await this.registration(profile);
      if (previous && previous.accountId !== pending.accountId) throw new Error('Account binding changed');
      if (previous?.state !== 'registered') {
        await this.io.set(identityKey(profile,this.realm), JSON.stringify({ ...pending, state:'pending' }));
      }
    });
  }

  /** Call only from the authenticated registration operation's completion callback. */
  confirmRegistration(profile: string, reply: RegistrationReply): Promise<boolean> {
    return this.serial(async () => {
      await this.requireProfile(profile);
      const pending = await this.registration(profile);
      if (!pending || reply.account_status !== 'REGISTERED' || pending.operationId !== reply.operationId ||
          pending.accountId !== reply.account_id || pending.deviceId !== reply.device_id) return false;
      if (pending.state !== 'registered') {
        await this.io.set(identityKey(profile,this.realm), JSON.stringify({ ...pending, state:'registered' }));
      }
      return true;
    });
  }

  private async report(profile: string): Promise<SavedReport | null> {
    const json = await this.io.get(recordKey(profile));
    if (!json) return null;
    const report = JSON.parse(json) as SavedReport;
    if (!report || typeof report.wire !== 'string' || !readReport(report.wire) ||
        !['draft','pending','received','cancelled','deleted'].includes(report.phase) ||
        typeof report.attempted !== 'boolean' || !Number.isSafeInteger(report.created) || !Number.isSafeInteger(report.attempts) ||
        report.attempts < 0 || report.attempts > maxReportAttempts || !Number.isSafeInteger(report.due) ||
        (report.phase === 'pending' && (!report.accountId || !accountIdPattern.test(report.accountId) ||
          (report.mode !== 'now' && report.mode !== 'connected')))) throw new Error('Report unreadable');
    if (this.io.now() - report.created > retentionMs) {
      await this.io.set(recordKey(profile),'');
      return null;
    }
    return report;
  }

  private save(profile: string, report: SavedReport): Promise<void> {
    return this.io.set(recordKey(profile),JSON.stringify(report));
  }

  accountStatus(profile: string): Promise<AccountStatus> {
    return this.serial(async () => {
      await this.requireProfile(profile);
      const account = await this.registration(profile);
      await this.requireProfile(profile);
      return account?.state ?? 'offline';
    });
  }

  hasRegisteredDevice(profile: string, accountId: string, deviceId: string): Promise<boolean> {
    return this.serial(async () => {
      await this.requireProfile(profile);
      const account = await this.registration(profile);
      await this.requireProfile(profile);
      return account?.state === 'registered' && account.accountId === accountId && account.deviceId === deviceId;
    });
  }

  async view(profile: string): Promise<{status: AccountStatus; available: boolean; report: SavedReport | null}> {
    return this.serial(async () => {
      await this.requireProfile(profile);
      const registered = await this.registration(profile);
      const report = await this.report(profile);
      await this.requireProfile(profile);
      const authority = this.io.authority();
      return {
        status: registered?.state ?? 'offline',
        available: registered?.state === 'registered' && authority?.accountId === registered.accountId && authority.profileKey === profile && (authority.realm ?? '') === this.realm,
        report,
      };
    });
  }

  saveDraft(profile: string, wire: string): Promise<void> {
    return this.serial(async () => {
      await this.requireProfile(profile);
      if (!readReport(wire)) throw new Error('Invalid report');
      const current = await this.report(profile);
      if (current?.phase === 'pending') throw new Error('Cancel pending submission first');
      if (current && current.phase !== 'draft' && readReport(current.wire)?.report_id === readReport(wire)?.report_id) {
        throw new Error('Report ID already used');
      }
      await this.save(profile,{ wire, phase:'draft', created:this.io.now(), attempts:0, attempted:false, due:0 });
    });
  }

  authorize(profile: string, wire: string, mode: 'now' | 'connected'): Promise<void> {
    return this.serial(async () => {
      await this.requireProfile(profile);
      const report = readReport(wire);
      const account = await this.registration(profile);
      const authority = this.io.authority();
      if (!report || account?.state !== 'registered' || authority?.accountId !== account.accountId || authority.profileKey !== profile || (authority.realm ?? '') !== this.realm) {
        throw new Error('Authenticated submission unavailable');
      }
      const current = await this.report(profile);
      if (current?.phase === 'pending') {
        if (current.wire !== wire || current.accountId !== account.accountId || (current.realm ?? '') !== this.realm) {
          throw new Error('Cancel pending submission first');
        }
        await this.save(profile,{ ...current, mode, due:0, attempts:0 });
        return;
      }
      if (current && current.phase !== 'draft' && readReport(current.wire)?.report_id === report.report_id) {
        throw new Error('Report ID already used');
      }
      await this.save(profile,{ wire, phase:'pending', created:this.io.now(), attempts:0, attempted:false, due:0, mode, accountId:account.accountId, realm:this.realm });
    });
  }

  cancel(profile: string, wire: string): Promise<boolean> {
    if (this.sending?.profile === profile && this.sending.wire === wire) this.sending.abort.abort();
    return this.serial(async () => {
      await this.requireProfile(profile);
      const report = await this.report(profile);
      if (!report || report.wire !== wire || report.phase !== 'pending') return false;
      if (this.sending?.profile === profile && this.sending.wire === wire) this.sending.abort.abort();
      await this.save(profile,{ ...report, phase:'cancelled' });
      return true;
    });
  }

  /** Only app foreground/connection/policy changes or an explicit Send now call can wake a submission. */
  async sendDue(profile: string, explicit = false): Promise<void> {
    const attempt = await this.serial(async () => {
      if (this.sending) return;
      await this.requireProfile(profile);
      const saved = await this.report(profile);
      if (saved?.phase !== 'pending' || (saved.realm ?? '') !== this.realm || (!explicit && saved.mode !== 'connected') || saved.due > this.io.now() ||
          saved.attempts >= maxReportAttempts || !await this.io.allowed()) return;
      const authority = this.io.authority();
      if (!authority || authority.profileKey !== profile || authority.accountId !== saved.accountId || (authority.realm ?? '') !== this.realm ||
          (await this.registration(profile))?.state !== 'registered') return;
      await this.requireProfile(profile);
      const next = { profile, wire:saved.wire, abort:new AbortController(), authority };
      await this.save(profile,{ ...saved, attempted:true, attempts:saved.attempts + 1,
        due:this.io.now() + 15_000 * 2 ** saved.attempts + this.io.jitter() });
      this.sending = next;
      return next;
    });
    if (!attempt) return;
    try {
      let match = false;
      try {
        if (!await this.io.allowed() || await this.io.profile() !== profile || this.io.authority() !== attempt.authority ||
            attempt.abort.signal.aborted) return;
        let abortWait: () => void = () => {};
        const stopped = new Promise<null>(resolve => {
          abortWait = () => resolve(null);
          attempt.abort.signal.addEventListener('abort',abortWait,{once:true});
        });
        const timer = setTimeout(() => attempt.abort.abort(),10_000);
        try {
          const response = await Promise.race([attempt.authority.send(attempt.wire,attempt.abort.signal),stopped]);
          match = received(attempt.wire,response);
        } finally {
          clearTimeout(timer);
          attempt.abort.signal.removeEventListener('abort',abortWait);
        }
      } catch {
        // Preserve the exact authorized body. A missing response may follow durable server acceptance.
      }
      if (match && !attempt.abort.signal.aborted) {
        await this.serial(async () => {
          if (attempt.abort.signal.aborted || await this.io.profile() !== profile) return;
          const saved = await this.report(profile);
          if (saved?.phase === 'pending' && saved.wire === attempt.wire && !attempt.abort.signal.aborted) {
            await this.save(profile,{ ...saved, phase:'received' });
          }
        });
      }
    } finally {
      if (this.sending === attempt) this.sending = undefined;
    }
  }

  /** A deletion only acts on a locally verified, received report from this registered account. */
  async deleteReceived(profile:string,wire:string): Promise<boolean> {
    const target = readReport(wire);
    if (!target) return false;
    const attempt = await this.serial(async () => {
      await this.requireProfile(profile);
      const current = await this.report(profile);
      const authority = this.io.authority();
      const registration = await this.registration(profile);
      if (this.sending || current?.phase !== 'received' || current.wire !== wire ||
          registration?.state !== 'registered' || current.accountId !== registration.accountId ||
          !authority?.deleteReport || authority.accountId !== current.accountId || authority.profileKey !== profile ||
          (authority.realm ?? '') !== this.realm || (current.realm ?? '') !== this.realm || !await this.io.allowed()) return;
      await this.requireProfile(profile);
      const operation = {profile,wire,authority,abort:new AbortController()};
      this.sending = operation;
      return operation;
    });
    if (!attempt) return false;
    const timer = setTimeout(() => attempt.abort.abort(),10_000);
    try {
      if (!await this.io.allowed() || await this.io.profile() !== profile || this.io.authority() !== attempt.authority ||
          attempt.abort.signal.aborted) return false;
      const result = await attempt.authority.deleteReport!(target.report_id,attempt.abort.signal);
      if (!result || typeof result !== 'object' || Object.keys(result).length !== 2 ||
          !('report_id' in result) || result.report_id !== target.report_id ||
          !('status' in result) || result.status !== 'deleted' || attempt.abort.signal.aborted) return false;
      return await this.serial(async () => {
        await this.requireProfile(profile);
        const current = await this.report(profile);
        if (current?.phase !== 'received' || current.wire !== wire || attempt.abort.signal.aborted) return false;
        // Keep only the reference and public report metadata on this device.
        const { schema_version,report_id,app,build,platform,category } = target;
        const reference = reportWire({schema_version,report_id,app,build,platform,category})!;
        await this.save(profile,{ ...current,wire:reference,phase:'deleted' });
        return true;
      });
    } finally {
      clearTimeout(timer);
      if (this.sending === attempt) this.sending = undefined;
    }
  }

  interrupt(): void {
    this.sending?.abort.abort();
  }
}
