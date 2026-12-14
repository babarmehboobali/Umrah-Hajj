import {
  isKeyVersionAccepted,
  replayRosterLog,
  signRosterEvent,
  verifyRosterEventSignature,
  type RosterEvent,
  type RosterEventType,
  type RosterState,
} from './RosterLog';
import type { GroupRole } from './RoleMapper';
import { identityRestoreGeneration, identityRestoreRunning, registerIdentityRestoreInvalidator } from './IdentityRestoreJournal';

/**
 * A5 r6 final correction (owner decision 2026-12-08, item 2): a roster event this phone created and applied in memory
 * that belongs to a superseded identity: a restore transaction or a recovery ran in this process before the event
 * became durable, and the roster signer active afterwards is another key than the event's actor. It is taken out of the
 * live log and kept here (and durably, by RosterIdentity, in an encrypted quarantine record): never replayed, persisted
 * into the roster log, broadcast or re-applied, and never deleted by the app.
 */
export interface QuarantinedRosterEvent {
  gid: string;
  event: RosterEvent;
  reason: 'superseded_identity';
  atMs: number;
}

export interface RosterSigner {
  publicKeyHex: string;
  privateKeyHex: string;
}

export interface RosterSyncResult {
  state: RosterState;
  appliedCount: number;
  rejectedCount: number;
}

export interface RosterMutationResult extends RosterSyncResult {
  event: RosterEvent;
}

const VALID_EVENT_TYPES = new Set<RosterEventType>([
  'create',
  'add',
  'remove',
  'leave',
  'promote',
  'demote',
  'rename',
  'photo',
  'rotate',
]);

/** Runtime validator for incoming wire `ch === 'roster'` event arrays. */
export function isRosterEventArray(raw: unknown): raw is RosterEvent[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 200) return false;
  return raw.every((item) => {
    if (!item || typeof item !== 'object') return false;
    const e = item as Record<string, unknown>;
    return (
      typeof e.gid === 'string' &&
      e.gid.length > 0 &&
      typeof e.ver === 'number' &&
      Number.isInteger(e.ver) &&
      e.ver >= 1 &&
      typeof e.type === 'string' &&
      VALID_EVENT_TYPES.has(e.type as RosterEventType) &&
      typeof e.actor === 'string' &&
      e.actor.length > 0 &&
      typeof e.ts === 'number' &&
      Number.isFinite(e.ts) &&
      typeof e.sig === 'string' &&
      e.sig.length > 0
    );
  });
}

let defaultSigner: RosterSigner | null = null;

/** Sets the Ed25519 signer used when a call does not pass one (e.g. this phone's profile identity). */
export function setDefaultRosterSigner(signer: RosterSigner | null): void {
  defaultSigner = signer;
}

export function getDefaultRosterSigner(): RosterSigner | null {
  return defaultSigner;
}

function resolveSigner(override?: RosterSigner): RosterSigner {
  const signer = override ?? defaultSigner;
  if (!signer) throw new Error('No roster signer configured');
  return signer;
}

export type RosterListener = (gid: string, state: RosterState) => void;

export class RosterSyncBridge {
  private logsByGroup = new Map<string, RosterEvent[]>();
  private stateByGroup = new Map<string, RosterState>();
  private listeners = new Set<RosterListener>();
  /**
   * A5 r6 final correction (item 2): own events applied in memory but not yet durable, per group, with the in-process
   * restore generation they were signed in and their actor. Cleared for an event once a roster-log write that contains
   * it completed in the same generation (confirmPersisted). A reservation released without a transaction does not move
   * the generation (the identity was not superseded; the in-flight action itself is refused by its authority fence).
   */
  private pendingOwn = new Map<string, Map<string, { gen: number; actor: string }>>();
  /**
   * Own pending events of an earlier generation while it is not yet known whether the identity was superseded (a restore
   * is running, or no roster signer is active yet): out of the live log and state, never replayed or persisted, kept
   * here. Re-admitted when the active roster signer is the same key (a same-identity restore), quarantined otherwise.
   */
  private withheld = new Map<string, Map<string, RosterEvent>>();
  private quarantined: QuarantinedRosterEvent[] = [];
  private quarantinedSigs = new Set<string>();
  private undurable: QuarantinedRosterEvent[] = [];

  constructor() {
    // Runs synchronously at every restore reservation, transaction start and recovery start (the transaction and the
    // recovery move the generation first): own events of the earlier generation leave the live log before anything can
    // replay or persist them. Memory only.
    registerIdentityRestoreInvalidator(() => {
      this.invalidateSupersededOwnEvents();
    });
  }

  private trackOwn(gid: string, event: RosterEvent, accepted: RosterEvent[]): void {
    if (!accepted.some((e) => e.sig === event.sig)) return;
    let pending = this.pendingOwn.get(gid);
    if (!pending) {
      pending = new Map();
      this.pendingOwn.set(gid, pending);
    }
    pending.set(event.sig, { gen: identityRestoreGeneration(), actor: event.actor.toLowerCase() });
  }

  /** The roster signer active now, or null while a restore runs or none is loaded (cannot decide yet). */
  private activeSignerKey(): string | null {
    if (identityRestoreRunning()) return null;
    try {
      const pk = defaultSigner?.publicKeyHex;
      return typeof pk === 'string' && pk !== '' ? pk.toLowerCase() : null;
    } catch {
      return null;
    }
  }

  private replayGroup(gid: string, events: RosterEvent[]): void {
    const replayed = replayRosterLog(gid, events);
    this.logsByGroup.set(gid, replayed.acceptedEvents);
    this.stateByGroup.set(gid, replayed);
    for (const l of this.listeners) {
      try {
        l(gid, replayed);
      } catch {
        /* a listener never stops the invalidation */
      }
    }
  }

  /**
   * A5 r6 final correction (item 2): own events signed in an earlier restore generation that never became durable are
   * withheld from the live log (the state is replayed without them) until the active roster signer is known; then they
   * are re-admitted (same key: the identity was not superseded) or quarantined (another key). Returns how many were
   * quarantined. Never throws.
   */
  public invalidateSupersededOwnEvents(nowMs = Date.now()): number {
    if (this.pendingOwn.size === 0 && this.withheld.size === 0) return 0;
    const gen = identityRestoreGeneration();
    const signer = this.activeSignerKey();
    let quarantinedNow = 0;
    const gids = new Set<string>([...this.pendingOwn.keys(), ...this.withheld.keys()]);
    for (const gid of gids) {
      const pending = this.pendingOwn.get(gid);
      let held = this.withheld.get(gid);
      if (pending) {
        const stale = [...pending].filter(([, p]) => p.gen !== gen).map(([sig]) => sig);
        if (stale.length > 0) {
          const staleSet = new Set(stale);
          const log = this.logsByGroup.get(gid) ?? [];
          for (const e of log) {
            if (!staleSet.has(e.sig)) continue;
            if (!held) {
              held = new Map();
              this.withheld.set(gid, held);
            }
            held.set(e.sig, e);
          }
          if (log.some((e) => staleSet.has(e.sig))) {
            this.replayGroup(gid, log.filter((e) => !staleSet.has(e.sig)));
          }
        }
      }
      if (!held || held.size === 0 || signer === null) {
        if (held && held.size === 0) this.withheld.delete(gid);
        continue;
      }
      const readmit: RosterEvent[] = [];
      for (const [sig, e] of held) {
        const actor = pending?.get(sig)?.actor ?? e.actor.toLowerCase();
        if (actor === signer) {
          readmit.push(e);
          pending?.set(sig, { gen, actor });
        } else {
          const q: QuarantinedRosterEvent = { gid, event: e, reason: 'superseded_identity', atMs: nowMs };
          this.quarantined.push(q);
          this.quarantinedSigs.add(`${gid}:${sig}`);
          this.undurable.push(q);
          pending?.delete(sig);
          quarantinedNow += 1;
        }
      }
      this.withheld.delete(gid);
      if (pending && pending.size === 0) this.pendingOwn.delete(gid);
      if (readmit.length > 0) {
        this.replayGroup(gid, [...(this.logsByGroup.get(gid) ?? []), ...readmit]);
      }
    }
    return quarantinedNow;
  }

  /** A roster-log write containing `events` completed: own events among them signed in this generation are durable. */
  public confirmPersisted(gid: string, events: readonly RosterEvent[]): void {
    const pending = this.pendingOwn.get(gid);
    if (!pending) return;
    const gen = identityRestoreGeneration();
    for (const e of events) {
      if (pending.get(e.sig)?.gen === gen) pending.delete(e.sig);
    }
    if (pending.size === 0) this.pendingOwn.delete(gid);
  }

  /**
   * True when `e` must not be written into the roster log or sent now: a quarantined own event of a superseded identity,
   * a withheld one, or an own pending event of an earlier generation (not decided yet).
   */
  public isSuperseded(gid: string, e: RosterEvent): boolean {
    if (this.quarantinedSigs.has(`${gid}:${e.sig}`) || this.withheld.get(gid)?.has(e.sig)) return true;
    const p = this.pendingOwn.get(gid)?.get(e.sig);
    return p !== undefined && p.gen !== identityRestoreGeneration();
  }

  public containsSuperseded(gid: string, events: readonly RosterEvent[]): boolean {
    return events.some((e) => this.isSuperseded(gid, e));
  }

  /** Every quarantined own event of this process (visible to recovery). */
  public quarantinedOwnEvents(): QuarantinedRosterEvent[] {
    return [...this.quarantined];
  }

  /** Quarantined events not yet written to a durable quarantine record (taken by RosterIdentity, put back on failure). */
  public takeUndurableQuarantine(): QuarantinedRosterEvent[] {
    const out = this.undurable;
    this.undurable = [];
    return out;
  }

  public returnUndurableQuarantine(entries: readonly QuarantinedRosterEvent[]): void {
    this.undurable = [...entries, ...this.undurable];
  }

  /** Subscribe to authoritative roster changes (UI / mesh layer). Returns an unsubscribe function. */
  public subscribe(listener: RosterListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Returns the current authoritative replayed state for a group.
   */
  public getRosterState(gid: string): RosterState | undefined {
    this.invalidateSupersededOwnEvents();
    return this.stateByGroup.get(gid);
  }

  /**
   * Returns all stored signed roster events for a group in version order.
   */
  public getEventLog(gid: string): RosterEvent[] {
    // A5 r6 final correction (item 2): a delayed sync replay or persistence never carries a superseded own event.
    this.invalidateSupersededOwnEvents();
    return [...(this.logsByGroup.get(gid) ?? [])].sort((a, b) => a.ver - b.ver);
  }

  /**
   * Exports all stored signed roster events for a group (alias of `getEventLog` for persistence/sync).
   */
  public exportEvents(gid: string): RosterEvent[] {
    return this.getEventLog(gid);
  }

  /**
   * Hydrates persisted or synced roster events for a group through `ingestEvents` so replay & signature rules always apply.
   */
  public hydrateEvents(gid: string, events: RosterEvent[]): RosterSyncResult {
    return this.ingestEvents(gid, events);
  }

  /**
   * Initializes a new group roster log with a signed `create` event at version 1.
   */
  public createGroupRoster(
    gid: string,
    groupName: string,
    options?: {
      actorRole?: GroupRole;
      actorName?: string;
      photoHash?: string;
      nowMs?: number;
      signer?: RosterSigner;
    }
  ): RosterMutationResult {
    const signer = resolveSigner(options?.signer);
    const unsigned: Omit<RosterEvent, 'sig'> = {
      gid,
      ver: 1,
      type: 'create',
      actor: signer.publicKeyHex,
      name: groupName,
      role: options?.actorRole ?? 'group_leader',
      ...(options?.photoHash ? { photoHash: options.photoHash } : {}),
      keyVer: 1,
      ts: options?.nowMs ?? Date.now(),
    };
    const signed = signRosterEvent(unsigned, signer.privateKeyHex);
    const result = this.ingestEvents(gid, [signed]);
    this.trackOwn(gid, signed, result.state.acceptedEvents);
    return { event: signed, state: result.state, appliedCount: result.appliedCount, rejectedCount: result.rejectedCount };
  }

  /**
   * Creates and ingests a signed `add` roster event (`admin_add`).
   */
  public createAdminAddEvent(
    gid: string,
    subjectPubKey: string,
    options?: {
      name?: string;
      role?: GroupRole;
      photoHash?: string;
      nowMs?: number;
      signer?: RosterSigner;
    }
  ): RosterMutationResult {
    return this.appendSignedMutation(gid, 'add', {
      subject: subjectPubKey,
      name: options?.name,
      role: options?.role ?? 'pilgrim',
      photoHash: options?.photoHash,
      nowMs: options?.nowMs,
      signer: options?.signer,
    });
  }

  /**
   * Creates and ingests a signed `remove` roster event (`admin_remove`).
   */
  public createAdminRemoveEvent(
    gid: string,
    subjectPubKey: string,
    options?: {
      nowMs?: number;
      signer?: RosterSigner;
    }
  ): RosterMutationResult {
    return this.appendSignedMutation(gid, 'remove', {
      subject: subjectPubKey,
      nowMs: options?.nowMs,
      signer: options?.signer,
    });
  }

  /**
   * Creates and ingests a signed `rename` roster event for the group (or a specific subject if provided).
   */
  public createRenameEvent(
    gid: string,
    newName: string,
    options?: {
      subjectPubKey?: string;
      nowMs?: number;
      signer?: RosterSigner;
    }
  ): RosterMutationResult {
    return this.appendSignedMutation(gid, 'rename', {
      name: newName,
      subject: options?.subjectPubKey,
      nowMs: options?.nowMs,
      signer: options?.signer,
    });
  }

  /**
   * Creates and ingests a signed `promote` roster event elevating `subjectPubKey` to an admin role.
   */
  public createPromoteEvent(
    gid: string,
    subjectPubKey: string,
    options?: {
      role?: GroupRole;
      nowMs?: number;
      signer?: RosterSigner;
    }
  ): RosterMutationResult {
    return this.appendSignedMutation(gid, 'promote', {
      subject: subjectPubKey,
      role: options?.role ?? 'group_leader',
      nowMs: options?.nowMs,
      signer: options?.signer,
    });
  }

  /**
   * Creates and ingests a signed `demote` roster event returning `subjectPubKey` to a non-admin role.
   */
  public createDemoteEvent(
    gid: string,
    subjectPubKey: string,
    options?: {
      role?: GroupRole;
      nowMs?: number;
      signer?: RosterSigner;
    }
  ): RosterMutationResult {
    return this.appendSignedMutation(gid, 'demote', {
      subject: subjectPubKey,
      role: options?.role ?? 'pilgrim',
      nowMs: options?.nowMs,
      signer: options?.signer,
    });
  }

  /**
   * Creates and ingests a signed `leave` roster event for the signing actor.
   */
  public createLeaveEvent(
    gid: string,
    options?: {
      nowMs?: number;
      signer?: RosterSigner;
    }
  ): RosterMutationResult {
    const signer = resolveSigner(options?.signer);
    return this.appendSignedMutation(gid, 'leave', {
      subject: signer.publicKeyHex,
      nowMs: options?.nowMs,
      signer,
    });
  }

  /**
   * Creates and ingests a signed `rotate` roster event (`key_rotate`),
   * incrementing `keyVer` and opening the 10-minute overlap window.
   */
  public createKeyRotateEvent(
    gid: string,
    sealedKeys?: Record<string, string>,
    options?: {
      nowMs?: number;
      signer?: RosterSigner;
    }
  ): RosterMutationResult {
    this.invalidateSupersededOwnEvents();
    const current = this.stateByGroup.get(gid);
    const nextKeyVer = (current?.keyVer ?? 1) + 1;
    return this.appendSignedMutation(gid, 'rotate', {
      keyVer: nextKeyVer,
      sealedKeys,
      nowMs: options?.nowMs,
      signer: options?.signer,
    });
  }

  private appendSignedMutation(
    gid: string,
    type: RosterEventType,
    params: {
      subject?: string;
      name?: string;
      role?: GroupRole;
      photoHash?: string;
      keyVer?: number;
      sealedKeys?: Record<string, string>;
      nowMs?: number;
      signer?: RosterSigner;
    }
  ): RosterMutationResult {
    const signer = resolveSigner(params.signer);
    this.invalidateSupersededOwnEvents();
    const current = this.stateByGroup.get(gid);
    const nextVer = (current?.ver ?? 0) + 1;

    const unsigned: Omit<RosterEvent, 'sig'> = {
      gid,
      ver: nextVer,
      type,
      actor: signer.publicKeyHex,
      ...(params.subject ? { subject: params.subject } : {}),
      ...(params.name ? { name: params.name } : {}),
      ...(params.role ? { role: params.role } : {}),
      ...(params.photoHash ? { photoHash: params.photoHash } : {}),
      ...(params.keyVer !== undefined ? { keyVer: params.keyVer } : {}),
      ...(params.sealedKeys ? { sealedKeys: params.sealedKeys } : {}),
      ts: params.nowMs ?? Date.now(),
    };

    const signed = signRosterEvent(unsigned, signer.privateKeyHex);
    const res = this.ingestEvents(gid, [signed]);
    this.trackOwn(gid, signed, res.state.acceptedEvents);
    return { event: signed, state: res.state, appliedCount: res.appliedCount, rejectedCount: res.rejectedCount };
  }

  /**
   * Merges incoming remote or local roster events, deduplicates by (ver, actor, sig),
   * replays the full log deterministically, enforces version ordering, and syncs
   * authoritative state to subscribers.
   */
  public ingestEvents(gid: string, incoming: RosterEvent[]): RosterSyncResult {
    this.invalidateSupersededOwnEvents();
    const existing = this.logsByGroup.get(gid) ?? [];
    const seen = new Set<string>(existing.map((e) => `${e.ver}:${e.actor}:${e.sig}`));
    const merged: RosterEvent[] = [...existing];

    for (const ev of incoming) {
      if (ev.gid !== gid) continue;
      if (!verifyRosterEventSignature(ev)) continue;
      const dedupeKey = `${ev.ver}:${ev.actor}:${ev.sig}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      merged.push(ev);
    }

    const replayed = replayRosterLog(gid, merged);
    this.logsByGroup.set(gid, replayed.acceptedEvents);
    this.stateByGroup.set(gid, replayed);
    for (const l of this.listeners) l(gid, replayed);

    return {
      state: replayed,
      appliedCount: replayed.acceptedEvents.length,
      rejectedCount: replayed.rejectedEvents.length,
    };
  }

  /**
   * Checks whether an encrypted mesh packet's key version is currently valid
   * (either active keyVer or within the 10-minute rotation overlap window).
   */
  public isPacketKeyAccepted(gid: string, packetKeyVer: number, nowMs = Date.now()): boolean {
    const state = this.stateByGroup.get(gid);
    if (!state) return packetKeyVer === 1;
    return isKeyVersionAccepted(state, packetKeyVer, nowMs);
  }
}

export const rosterSyncBridge = new RosterSyncBridge();
