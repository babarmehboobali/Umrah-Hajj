/**
 * §99 step 3, A30 (U070): host evidence for the existing "frames relayed for others" counter. It counts one per
 * forwarded foreign frame, holds a plain number (no peer ids, group ids or content), lives for the session only (not
 * in the persisted part of the store), and the diagnostics line shows it in en/ar/ur.
 */
import * as fs from 'fs';
import * as path from 'path';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { t } from '@/i18n/translations';

describe('A30: foreign relayed counter', () => {
  beforeEach(() => useMeshLinkStore.setState({ foreignRelayedCount: 0 } as never));

  it('starts at 0 and counts one per call', () => {
    expect(useMeshLinkStore.getState().foreignRelayedCount).toBe(0);
    useMeshLinkStore.getState().incrementForeignRelayed();
    useMeshLinkStore.getState().incrementForeignRelayed();
    useMeshLinkStore.getState().incrementForeignRelayed();
    expect(useMeshLinkStore.getState().foreignRelayedCount).toBe(3);
  });

  it('holds only a number: no peer, group or content data', () => {
    useMeshLinkStore.getState().incrementForeignRelayed();
    expect(typeof useMeshLinkStore.getState().foreignRelayedCount).toBe('number');
    expect(useMeshLinkStore.getState().incrementForeignRelayed.length).toBe(0);
  });

  it('is session-only: not in the persisted part of the store', () => {
    const src = fs.readFileSync(path.join(__dirname, '../src/store/useMeshLinkStore.ts'), 'utf8');
    const part = src.slice(src.indexOf('partialize:'));
    expect(part.slice(0, part.indexOf('\n'))).not.toMatch(/foreignRelayedCount/);
  });

  it('the bridge counts only frames marked foreign (own traffic never counts)', () => {
    const src = fs.readFileSync(path.join(__dirname, '../src/engines/P2PMeshBridge.ts'), 'utf8');
    const calls = src.split('\n').filter((l) => l.includes('incrementForeignRelayed()'));
    expect(calls).toHaveLength(3);
    const scoped = calls.filter(line => /if \(handed === 1\)/.test(line));
    expect(scoped).toHaveLength(1);
    for (const line of calls.filter(line => !scoped.includes(line))) expect(line).toMatch(/if \((item\.)?isForeign\)/);
    expect(src).toMatch(/this\.scheduleRelay\(relay, frame\.ttl, true, \{ admitted: true, ingress: peerId, scopedCourier: scope \}\)/);
    expect(src).toMatch(/const handed = await UmrahP2PBridge\.sendNearbyTokenBytes\(token, binding, bytesToBase64\(data\)\);\s*communicationQa\('dm_relay_binding',frame\.id,data\.length,handed === 1 \? 4 : 5\);\s*if \(handed === 1\) useMeshLinkStore\.getState\(\)\.incrementForeignRelayed\(\);/);
  });

  it('the diagnostics line shows the count in en/ar/ur', () => {
    useMeshLinkStore.getState().incrementForeignRelayed();
    useMeshLinkStore.getState().incrementForeignRelayed();
    const n = String(useMeshLinkStore.getState().foreignRelayedCount);
    expect(t('en').radioDiagCommunityRelayed.replace('{count}', n)).toBe('Frames relayed for others: 2');
    expect(t('ar').radioDiagCommunityRelayed.replace('{count}', n)).toBe('الإطارات المرحّلة للآخرين: 2');
    expect(t('ur').radioDiagCommunityRelayed.replace('{count}', n)).toBe('دوسروں کے لیے ریلے کیے گئے فریمز: 2'); // B3.4 UI1: one Urdu word for relay
    const diag = fs.readFileSync(path.join(__dirname, '../app/(modals)/radio-diagnostics.tsx'), 'utf8');
    expect(diag).toMatch(/radioDiagCommunityRelayed\.replace\('\{count\}', String\(foreignRelayedCount\)\)/);
  });
});
