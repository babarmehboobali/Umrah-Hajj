// SmartPath Apps — confidential. Capability advert (`ief` in sealed hellos) and the in-memory record of what members
// advertised (section 8). Nothing here is persisted.
import type { InfoEngine, PeerCapabilities } from '../infoengine';
import { isMemberId } from './bytes';
import { GROUP_PROFILE_V1, IE_ADVERT_EVERY_N_HELLOS, IE_ADVERT_FIRST_HELLOS, IE_ADVERT_V1_BIT, IE_CAP_FRESH_MS } from './constants';

const FUTURE_SKEW_MS = 10 * 60_000;
const MAX_ENTRIES = 1024;

/**
 * 1 when the library is available and matches GROUP_PROFILE_V1 (ABI 4, practical configuration 2, codec mask ⊇ 0x12f).
 * The host adds platform, replay store and loopback checks. Never throws.
 */
export function engineAdvertMask(engine: InfoEngine): 0 | 1 {
  try {
    if (!engine.isAvailable()) return 0; // infoengine.d.ts: no other call may be made when unavailable
    if (engine.abiVersion() !== GROUP_PROFILE_V1.abi) return 0;
    if (engine.practicalConfigVersion() !== GROUP_PROFILE_V1.practicalConfigVersion) return 0;
    return (engine.practicalCodecMask() & GROUP_PROFILE_V1.codecMask) === GROUP_PROFILE_V1.codecMask ? 1 : 0;
  } catch {
    return 0;
  }
}

/** {ief: 1} on hellos 0, 1, 2 and every 15th after, only when mask is 1; otherwise {}. */
export function advertFields(mask: 0 | 1, helloIndex: number): { ief?: 1 } {
  if (mask !== 1 || !Number.isSafeInteger(helloIndex) || helloIndex < 0) return {};
  return helloIndex < IE_ADVERT_FIRST_HELLOS || helloIndex % IE_ADVERT_EVERY_N_HELLOS === 0 ? { ief: 1 } : {};
}

export class EngineFrameCaps {
  private readonly entries = new Map<number, { mask: number; at: number }>();

  /** advert 1..0xffff stores it (unknown bits kept); 0 revokes; anything else (absent, malformed) changes nothing. */
  note(memberId: number, advert: unknown, now: number): void {
    if (!isMemberId(memberId) || !Number.isFinite(now)) return;
    if (advert === 0) {
      this.entries.delete(memberId);
      return;
    }
    if (typeof advert !== 'number' || !Number.isSafeInteger(advert) || advert < 1 || advert > 0xffff) return;
    this.entries.delete(memberId);
    this.entries.set(memberId, { mask: advert & 0xffff, at: now });
    while (this.entries.size > MAX_ENTRIES) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  /** The advertised mask while fresh (now - at <= 30 min and now >= at - 10 min); 0 when stale or absent. */
  maskOf(memberId: number, now: number): number {
    const e = this.entries.get(memberId);
    if (!e || !Number.isFinite(now)) return 0;
    return now - e.at <= IE_CAP_FRESH_MS && now >= e.at - FUTURE_SKEW_MS ? e.mask : 0;
  }

  /** True only for a non-empty roster (self excluded) in which every member has a fresh advert with the bit. */
  allFresh(roster: readonly number[], selfId: number, now: number, bit: number = IE_ADVERT_V1_BIT): boolean {
    if (!Array.isArray(roster) || !Number.isSafeInteger(bit) || bit <= 0) return false;
    let n = 0;
    for (const m of roster) {
      if (m === selfId) continue;
      if ((this.maskOf(m, now) & bit) !== bit) return false;
      n++;
    }
    return n > 0;
  }

  clear(): void {
    this.entries.clear();
  }
}

/**
 * The fixed GROUP_PROFILE_V1 capabilities. Approved by the SDK owner on 2026-12-01 for QA send builds (section 18,
 * decision record D1); GroupTextSender applies it once per epoch session only when the host passes profileApproved.
 */
export function groupProfileCaps(engine: InfoEngine): PeerCapabilities {
  return {
    versions: 1n,
    codecs: BigInt((GROUP_PROFILE_V1.codecMask & engine.practicalCodecMask()) | 1),
    maxMessageBytes: 4096n,
    flags: 0n,
  };
}
