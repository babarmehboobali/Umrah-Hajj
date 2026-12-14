import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { persistStateStorage, registerPersistedStore } from '@/store/persistStorage';
import { DEFAULT_INTEROP_FLAGS, allNetworksOn, ALL_OFF_INTEROP_FLAGS, parseInteropFlags, withNetwork, type InteropFlags, type LinkedNetwork } from './flags';
import { CONSENT_VERSIONS_RECORDING_INTEROP_CHOICES } from '@/features/connectivity/consentVersion';

/** B3.2 / relay audit H2: the linked-network toggles on the first-time connectivity consent screen. */
export const INTEROP_CONSENT_TOGGLES = ['bitchat', 'bitchatTunnel', 'nostr'] as const;
export type InteropConsentToggle = (typeof INTEROP_CONSENT_TOGGLES)[number];
export type InteropConsentChoices = Record<InteropConsentToggle, boolean>;

/** Marker of the H2 consent model in the persisted blob (older blobs have none). */
export const INTEROP_CONSENT_MODEL = 2;
/**
 * B3.4 task A (device D4): marker that `explicitOff` is the complete record of the user's choices. A consentModel 2 blob
 * without it was written by B3.2 (which recorded no explicit OFF) or by B3.3 (review finding: B3.3 recorded every Agree
 * and Settings switch, but wrote no marker). Which one is decided once the ledger is loaded (resolveChoiceRecord).
 */
export const INTEROP_CHOICE_RECORD = 1;

interface InteropState {
  flags: InteropFlags;
  /** H2: 2 once the store follows the consent model (written by this version). */
  consentModel: number;
  /** H2: toggles an older version had explicitly switched off; the consent screen proposes them OFF. */
  explicitOff: InteropConsentToggle[];
  /** B3.4 task A: INTEROP_CHOICE_RECORD once explicitOff records the user's choices (0 while undecided). */
  choiceRecord: number;
  /**
   * Review finding: while an unmarked (B3.2 or B3.3) blob is undecided, the OFF switches saved in it. They are the
   * user's choices if the blob is B3.2's; the screen proposes them OFF meanwhile (privacy first). null once decided.
   */
  legacyOff: InteropConsentToggle[] | null;
  /**
   * Review finding: decides an unmarked blob from the disclosure version the user last agreed to (the ledger keeps it
   * after a withdrawal). An agreement on a build that recorded the interop choices (B3.3 or later) means explicitOff
   * is the record; otherwise (B3.2, none) the saved OFF switches are added to it. Then the marker is written.
   */
  resolveChoiceRecord: (lastAgreedVersion: string | null) => void;
  setMaster: (enabled: boolean) => void;
  setNetwork: (n: LinkedNetwork, enabled: boolean) => void;
  /** H2: the BitChat tunnel (carrying strangers' BitChat traffic over our mesh: volunteer forwarding). */
  setBitchatTunnel: (enabled: boolean) => void;
  /** B3.2: apply the consent screen's choices (decline / withdraw passes all false). Does not record choices. */
  applyConsentChoices: (c: InteropConsentChoices) => void;
  /** B3.3: 'Agree & Continue': every interop switch on the screen is the user's choice (explicit OFFs remembered). */
  recordConsentChoices: (c: InteropConsentChoices) => void;
  /** B3.3: withdraw / Stop: the tunnel off without recording it as the user's choice. */
  stopBitchatTunnel: () => void;
  enableAll: () => void;
  disableAll: () => void;
}

/**
 * What the consent screen proposes: ON, except an explicit OFF the user chose (B3.3: kept up to date). Review finding:
 * while an older blob is undecided, its saved OFF switches are proposed OFF too.
 */
export function interopPreset(s: Pick<InteropState, 'explicitOff'> & Partial<Pick<InteropState, 'legacyOff'>>): InteropConsentChoices {
  const off = new Set([...(Array.isArray(s.explicitOff) ? s.explicitOff : []), ...(Array.isArray(s.legacyOff) ? s.legacyOff : [])]);
  return { bitchat: !off.has('bitchat'), bitchatTunnel: !off.has('bitchatTunnel'), nostr: !off.has('nostr') };
}

function withInteropChoice(off: readonly InteropConsentToggle[] | undefined, k: InteropConsentToggle, on: boolean): InteropConsentToggle[] {
  const rest = (Array.isArray(off) ? off : []).filter((x) => x !== k);
  return on ? rest : [...rest, k];
}

/** Review finding: a switch the user turns ON while an older blob is undecided is no longer one of its saved OFFs. */
function withoutLegacy(legacy: InteropConsentToggle[] | null | undefined, k: InteropConsentToggle, on: boolean): InteropConsentToggle[] | null {
  if (!Array.isArray(legacy)) return null;
  return on ? legacy.filter((x) => x !== k) : legacy;
}

function toggleList(raw: unknown): InteropConsentToggle[] {
  return Array.isArray(raw) ? [...new Set((raw as unknown[]).filter((k): k is InteropConsentToggle => (INTEROP_CONSENT_TOGGLES as readonly string[]).includes(k as string)))] : [];
}

/** Explicit OFF choices visible in an older (default-ON) blob: a switched-off master, network or tunnel. */
function explicitOffFrom(raw: unknown): InteropConsentToggle[] {
  if (!raw || typeof raw !== 'object') return [];
  const r = raw as { enabled?: unknown; bitchat?: { enabled?: unknown; tunnel?: unknown }; nostr?: { enabled?: unknown } };
  if (r.enabled === false) return ['bitchat', 'bitchatTunnel', 'nostr'];
  const out: InteropConsentToggle[] = [];
  if (r.bitchat?.enabled === false) out.push('bitchat', 'bitchatTunnel');
  else if (r.bitchat?.tunnel === false) out.push('bitchatTunnel');
  if (r.nostr?.enabled === false) out.push('nostr');
  return out;
}

/**
 * Persisted "Linked networks" switches. Relay audit H2 (replaces the v11.4.1 default-ON + one-time ON migration):
 * everything starts OFF and only the B3.2 consent screen or the user's own switch turns a network on. A blob from an
 * older version was ON by default, not by choice, so it is switched OFF on upgrade (never silently ON); its explicit
 * OFF choices are kept as the consent screen's proposal. A blob written by this version keeps the user's choices.
 */
export const useInteropStore = create<InteropState>()(
  persist(
    (set) => ({
      flags: parseInteropFlags(DEFAULT_INTEROP_FLAGS),
      consentModel: INTEROP_CONSENT_MODEL,
      explicitOff: [],
      choiceRecord: INTEROP_CHOICE_RECORD,
      legacyOff: null,
      setMaster: (enabled) => set((s) => ({ flags: { ...s.flags, enabled } })),
      // B3.3: the user's own switches record their choice for the consent screen.
      setNetwork: (n, enabled) =>
        set((s) =>
          n === 'bitchat' || n === 'nostr'
            ? { flags: withNetwork(s.flags, n, enabled), explicitOff: withInteropChoice(s.explicitOff, n, enabled), legacyOff: withoutLegacy(s.legacyOff, n, enabled) }
            : { flags: withNetwork(s.flags, n, enabled) },
        ),
      setBitchatTunnel: (tunnel) =>
        set((s) => ({
          flags: { ...s.flags, bitchat: { ...s.flags.bitchat, tunnel: tunnel === true } },
          explicitOff: withInteropChoice(s.explicitOff, 'bitchatTunnel', tunnel === true),
          legacyOff: withoutLegacy(s.legacyOff, 'bitchatTunnel', tunnel === true),
        })),
      stopBitchatTunnel: () => set((s) => ({ flags: { ...s.flags, bitchat: { ...s.flags.bitchat, tunnel: false } } })),
      // An Agree records every switch: the record is complete (an undecided older blob is decided by it).
      recordConsentChoices: (c) => set(() => ({ explicitOff: INTEROP_CONSENT_TOGGLES.filter((k) => c[k] !== true), legacyOff: null, choiceRecord: INTEROP_CHOICE_RECORD })),
      resolveChoiceRecord: (lastAgreedVersion) =>
        set((s) => {
          if (!Array.isArray(s.legacyOff)) return s.choiceRecord === INTEROP_CHOICE_RECORD ? {} : { choiceRecord: INTEROP_CHOICE_RECORD };
          const recorded = typeof lastAgreedVersion === 'string' && CONSENT_VERSIONS_RECORDING_INTEROP_CHOICES.includes(lastAgreedVersion);
          const explicitOff = recorded ? s.explicitOff : [...new Set([...s.explicitOff, ...s.legacyOff])];
          return { explicitOff, legacyOff: null, choiceRecord: INTEROP_CHOICE_RECORD };
        }),
      applyConsentChoices: (c) =>
        set((s) => ({
          flags: {
            ...s.flags,
            enabled: c.bitchat === true || c.nostr === true || s.flags.telegram.enabled || s.flags.matrix.enabled || s.flags.deltachat.enabled || s.flags.briar.enabled,
            bitchat: { ...s.flags.bitchat, enabled: c.bitchat === true, tunnel: c.bitchat === true && c.bitchatTunnel === true },
            nostr: { enabled: c.nostr === true },
          },
        })),
      enableAll: () => set((s) => ({ flags: allNetworksOn(s.flags) })),
      disableAll: () => set(() => ({ flags: parseInteropFlags({ ...ALL_OFF_INTEROP_FLAGS, bitchat: { ...ALL_OFF_INTEROP_FLAGS.bitchat, tunnel: false } }) })),
    }),
    {
      name: 'umrah-interop-v1',
      storage: createJSONStorage(() => persistStateStorage),
      partialize: (s) => ({ flags: s.flags, consentModel: s.consentModel, explicitOff: s.explicitOff, choiceRecord: s.choiceRecord, legacyOff: s.legacyOff ?? null }),
      merge: (persisted, current) => {
        const p = persisted as { flags?: unknown; consentModel?: unknown; explicitOff?: unknown; choiceRecord?: unknown; legacyOff?: unknown } | undefined;
        if (!p) return current;
        if (p.consentModel === INTEROP_CONSENT_MODEL) {
          const off = toggleList(p.explicitOff);
          if (p.choiceRecord !== INTEROP_CHOICE_RECORD) {
            // B3.4 task A (device D4) and review finding: a B3.2 or a B3.3 blob (neither wrote the marker). B3.2 recorded
            // no explicit OFF, so its saved OFF switches are the user's choices; B3.3 recorded every choice in explicitOff
            // and its decline / Withdraw switched the flags OFF without changing them. The ledger decides which
            // (resolveChoiceRecord, at start-up reconciliation); until then the saved OFF switches are proposed OFF too
            // (privacy first) and the question stays open in the saved blob. The switches themselves are unchanged.
            const legacyOff = Array.isArray(p.legacyOff) ? toggleList(p.legacyOff) : explicitOffFrom(p.flags);
            return { ...current, flags: parseInteropFlags(p.flags), consentModel: INTEROP_CONSENT_MODEL, explicitOff: off, choiceRecord: 0, legacyOff };
          }
          return { ...current, flags: parseInteropFlags(p.flags), consentModel: INTEROP_CONSENT_MODEL, explicitOff: off, choiceRecord: INTEROP_CHOICE_RECORD, legacyOff: null };
        }
        // H2: an older blob was ON by default (or by the v11.4.1 one-time migration), not by consent.
        return { ...current, flags: parseInteropFlags(DEFAULT_INTEROP_FLAGS), consentModel: INTEROP_CONSENT_MODEL, explicitOff: explicitOffFrom(p.flags), choiceRecord: INTEROP_CHOICE_RECORD, legacyOff: null };
      },
    },
  ),
);

/** Secure boot gate: this store is loaded again when its record could not be read at start-up (review D-1). */
registerPersistedStore(useInteropStore);
