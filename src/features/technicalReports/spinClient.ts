import { ed25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha256';
import { accountIdFromPublicKey, deviceIdFromPublicKey } from './spinCore/ids';
import { signSd1 } from './spinCore/sd1';
import { jcs } from './spinCore/jcs';
import { IdentityOutbox, type OutboxEntry } from './spinCore/outbox';
import { fromHex, toHex, utf8 } from './spinCore/encoding';
import { signedBytes, validateRecord } from './spinCore/records';
import type { ReportAuthority, SupportService } from './service';

const registerPath = '/v1/accounts/register';
const reportPath = '/v1/technical-reports';
const deletePath = '/v1/technical-reports/delete';
const signer = {
  sha256,
  ed25519Sign: (bytes: Uint8Array, seed: Uint8Array) => ed25519.sign(bytes,seed),
  ed25519PublicKey: (seed: Uint8Array) => ed25519.getPublicKey(seed),
};

export interface SpinOptions {
  origin: string;
  realm: string;
  appPackage: string;
  appVersion: string;
  policyVersion: string;
  profile(): Promise<string | null>;
  signProfile(profile: string, bytes: Uint8Array): Promise<string>;
  getSecret(key: string): Promise<string | null>;
  setSecret(key: string, value: string): Promise<void>;
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  allowed(): Promise<boolean>;
  now(): number;
  randomBytes(length: number): Uint8Array;
  post(url: string, init: RequestInit): Promise<{
    status: number;
    headers: { get(name: string): string | null };
    text(): Promise<string>;
  }>;
  support: SupportService;
  registrationTrace?(stage: string, outcome: string): void;
}

export function isolatedSpinHost(origin: string): string | null {
  const match = /^https:\/\/(127\.0\.0\.1:[1-9][0-9]{0,4})$/.exec(origin);
  return match?.[1] && Number(match[1].split(':')[1]) <= 65535 ? match[1] : null;
}

/** Direct SD1 transport for the isolated QA realm. The app supplies its reviewed TLS fetch adapter. */
export class SpinReportClient {
  private registration: AbortController | undefined;
  private readonly host: string;

  constructor(private readonly io: SpinOptions) {
    const host = isolatedSpinHost(io.origin);
    if (!host || !/^[0-9a-f]{64}$/.test(io.realm)) throw new Error('SPIN QA identity origin is invalid');
    this.host = host;
  }

  stop(): void {
    this.registration?.abort();
  }

  private key(profile: string, purpose: 'device' | 'outbox'): string {
    return 'spin-report-v1.' + purpose + '.' + this.io.realm + '.' + profile;
  }

  private async requireProfile(profile: string): Promise<void> {
    if (!/^[0-9a-f]{64}$/.test(profile) || await this.io.profile() !== profile) throw new Error('Profile unavailable');
  }

  private async deviceSeed(profile: string): Promise<Uint8Array | null> {
    const saved = await this.io.getSecret(this.key(profile,'device'));
    return saved === null ? null : fromHex(saved,32);
  }

  private openOutbox(profile: string): Promise<IdentityOutbox> {
    const key = this.key(profile,'outbox');
    return IdentityOutbox.open({
      load: () => this.io.get(key),
      save: text => this.io.set(key,text),
    },{ now:this.io.now },{ randomBytes:this.io.randomBytes },signer);
  }

  private async send(profile: string, seed: Uint8Array, path: typeof registerPath | typeof reportPath | typeof deletePath,
    body: string | OutboxEntry['body'], signal: AbortSignal, ts: number) {
    await this.requireProfile(profile);
    if (!await this.io.allowed() || signal.aborted) throw new Error('SPIN is paused');
    const signed = signSd1(signer,seed,{ host:this.host, method:'POST', path, ts,
      body:typeof body === 'string' ? utf8(body) : body, includePublicKey:path === registerPath });
    await this.requireProfile(profile);
    if (signal.aborted) throw new Error('SPIN is paused');
    return this.io.post(this.io.origin + path,{
      method:'POST', body:typeof body === 'string' ? body : jcs(body,{profile:'general'}), signal, redirect:'error',
      credentials:'omit', headers:{ 'Content-Type':'application/json', ...signed.headers },
    });
  }

  /** Restores only the credential that matches durable account and device confirmation, even offline. */
  async restore(profile: string): Promise<ReportAuthority | null> {
    await this.requireProfile(profile);
    const seed = await this.deviceSeed(profile);
    if (!seed) return null;
    const deviceId = deviceIdFromPublicKey(signer,signer.ed25519PublicKey(seed));
    seed.fill(0);
    const accountId = accountIdFromPublicKey(signer,fromHex(profile,32));
    if (!await this.io.support.hasRegisteredDevice(profile,accountId,deviceId)) return null;
    const submit = async (path:typeof reportPath | typeof deletePath,wire:string,signal:AbortSignal) => {
      const key = await this.deviceSeed(profile);
      if (!key) throw new Error('Device credential unavailable');
      try {
        if (deviceIdFromPublicKey(signer,signer.ed25519PublicKey(key)) !== deviceId) throw new Error('Device credential changed');
        const outbox = await this.openOutbox(profile);
        const reply = await this.send(profile,key,path,wire,signal,outbox.serverNow());
        if (reply.status !== 200) return null;
        const text = await reply.text();
        return text.length <= 256 ? JSON.parse(text) as unknown : null;
      } finally {
        key.fill(0);
      }
    };
    return {
      profileKey:profile, accountId, realm:this.io.realm,
      send:(wire,signal) => submit(reportPath,wire,signal),
      deleteReport:(id,signal) => submit(deletePath,JSON.stringify({ schema_version:1,report_id:id }),signal),
    };
  }

  async register(profile: string): Promise<ReportAuthority> {
    if (this.registration) throw new Error('Registration already in progress');
    const cancel = new AbortController();
    this.registration = cancel;
    const deadline = setTimeout(() => cancel.abort(),12_000);
    let seed: Uint8Array | null = null;
    let stage = 'local-profile';
    try {
      await this.requireProfile(profile);
      const prior = await this.restore(profile);
      if (prior) return prior;
      stage = 'connection-policy';
      if (!await this.io.allowed()) throw new Error('A permitted connection is needed');
      const accountId = accountIdFromPublicKey(signer,fromHex(profile,32));
      stage = 'secure-outbox';
      const outbox = await this.openOutbox(profile);
      let entry = outbox.list()[0];
      if (outbox.list().length > 1 || (entry && entry.path !== registerPath)) throw new Error('Unexpected registration queue');
      stage = 'device-key';
      seed = await this.deviceSeed(profile);
      if (!seed) {
        if (entry || await this.io.support.accountStatus(profile) !== 'offline') throw new Error('Device credential unavailable');
        seed = this.io.randomBytes(32);
        await this.io.setSecret(this.key(profile,'device'),toHex(seed));
        const persisted = await this.deviceSeed(profile);
        if (!persisted) throw new Error('Device credential could not be stored');
        const matches = toHex(persisted) === toHex(seed);
        persisted.fill(0);
        if (!matches) throw new Error('Device credential could not be stored');
      }
      const devicePk = signer.ed25519PublicKey(seed);
      const deviceId = deviceIdFromPublicKey(signer,devicePk);
      if (!entry) {
        stage = 'device-certificate';
        const at = outbox.serverNow();
        const certificate = {
          t:'smartpath-device-cert', v:1, account_id:accountId, key_version:1, device_id:deviceId, device_pk:toHex(devicePk),
          app_package:this.io.appPackage, platform:'android', perms:['profile'], link_nonce:null, issued_at:at,
        };
        validateRecord({ ...certificate, sig:'0'.repeat(128) });
        const deviceCert = validateRecord({ ...certificate, sig:await this.io.signProfile(profile,signedBytes(certificate)) });
        entry = await outbox.enqueue({
          kind:'register', method:'POST', path:registerPath, oldestRecordAt:at,
          body:{
            account:{account_id:accountId,key_version:1,account_pk:profile},
            device:{app_package:this.io.appPackage,platform:'android',app_version:this.io.appVersion},
            device_cert:deviceCert,
            consents:['account_sync','privacy_policy'].map(consent_type => ({consent_type,policy_version:this.io.policyVersion,status:'granted'})),
          },
        });
      }
      const savedCert = entry.body.device_cert as Record<string,unknown>;
      if (savedCert.account_id !== accountId || savedCert.device_id !== deviceId) throw new Error('Registration binding changed');
      stage = 'pending-registration';
      await this.io.support.noteRegistrationQueued(profile,{accountId,deviceId,operationId:entry.operation_id});
      if (!outbox.due().some(item => item.operation_id === entry.operation_id)) throw new Error('Registration is waiting before retry');
      const operation = entry.operation_id;
      let reply;
      let text;
      stage = 'signed-tls-request';
      try {
        reply = await this.send(profile,seed,registerPath,entry.body,cancel.signal,outbox.serverNow());
        this.io.registrationTrace?.(stage,'http-' + reply.status);
        text = await reply.text();
        if (cancel.signal.aborted) throw new Error('Registration paused');
      } catch (error) {
        await outbox.recordTransportFailure(operation);
        throw error;
      }
      stage = 'registration-receipt';
      if (text.length > 16_384) throw new Error('Registration response is too large');
      const body = JSON.parse(text) as Record<string,unknown>;
      const serverTime = body?.server_time;
      if (typeof serverTime === 'number' && Number.isSafeInteger(serverTime)) await outbox.observeDirectServerTime(serverTime);
      const result = await outbox.recordDirectResponse(operation,{
        status:reply.status, body:text, headers:{ 'retry-after':reply.headers.get('retry-after') ?? undefined,
          'x-spin-replayed':reply.headers.get('x-spin-replayed') ?? undefined },
      },{},async () => {
        if (cancel.signal.aborted || body.account_id !== accountId || body.device_id !== deviceId || body.account_status !== 'REGISTERED' ||
            !await this.io.support.confirmRegistration(profile,{ operationId:operation,account_id:accountId,device_id:deviceId,account_status:'REGISTERED' })) {
          throw new Error('Registration confirmation did not match the signed request');
        }
      });
      if (result.kind !== 'done') throw new Error('Registration is waiting before retry');
      const confirmed = await this.restore(profile);
      if (!confirmed) throw new Error('Registration confirmation could not be restored');
      return confirmed;
    } catch (error) {
      const detail = error instanceof Error ? error.message : '';
      const outcome = cancel.signal.aborted ? 'cancelled' :
        /trust|ssl|tls|handshake|certificate verify/i.test(detail) ? 'tls-verification' :
        /network|fetch|socket|connect failed/i.test(detail) ? 'transport-error' :
        /utf.?8|TextEncoder|TextDecoder/i.test(detail) ? 'encoding-error' : 'stopped';
      this.io.registrationTrace?.(stage,outcome);
      throw error;
    } finally {
      clearTimeout(deadline);
      seed?.fill(0);
      if (this.registration === cancel) this.registration = undefined;
    }
  }
}
