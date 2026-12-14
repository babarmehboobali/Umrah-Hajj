/**
 * Stage 1 round 3 (R3-HJ2): the cold-start path waited without a bound for the "Join this group?" answer before
 * resumeMeshIfArmed(). If the user backgrounded the app without answering, or the Alert callback was dropped (Android
 * recreated the Activity, so the old React root unmounted with the dialog), the armed mesh never resumed and
 * isJoinConfirmOpen() stayed true for the rest of the process, so no radio prompt could ever appear.
 * Now the hold is bounded (180 s, as in RoamMesh): the mesh resumes while the dialog stays answerable, and the radio
 * prompt still never replaces a confirmation that is really open. A dialog whose React root went away is released.
 */
jest.mock('expo-crypto', () => {
  const nodeCrypto = require('crypto');
  return {
    getRandomBytes: jest.fn((n: number) => new Uint8Array(nodeCrypto.randomBytes(n))),
    getRandomBytesAsync: jest.fn(async (n: number) => new Uint8Array(nodeCrypto.randomBytes(n))),
    digestStringAsync: jest.fn(async (_alg: string, s: string) => nodeCrypto.createHash('sha256').update(s).digest('hex')),
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  };
});
jest.mock('expo-battery', () => ({}));
jest.mock('expo-network', () => ({}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));

import * as fs from 'fs';
import * as path from 'path';
import { Alert } from 'react-native';
import { UmrahP2PBridge } from '@modules/umrah-p2p-bridge';
import * as JoinConfirm from '@/features/share/joinLinkConfirm';
import { confirmJoinLink, isJoinConfirmOpen, openInitialLinkThenResume } from '@/features/share/joinLinkConfirm';
import { promptForRadios } from '@/engines/MeshSession';

type Btn = { text: string; onPress?: () => void };
const TEXTS = { title: 'Join this group?', body: 'Join Family?', cancel: 'Cancel', join: 'Join group' };
const titles = () => (Alert.alert as jest.Mock).mock.calls.map((c) => c[0] as string);
const lastButtons = () => {
  const calls = (Alert.alert as jest.Mock).mock.calls;
  return (calls[calls.length - 1]![2] ?? []) as Btn[];
};

beforeEach(() => (Alert.alert as jest.Mock).mockClear());
afterEach(() => jest.useRealTimers());

describe('R3-HJ2: the cold-start hold before resuming the mesh is bounded', () => {
  it('exports the 180 s bound (RoamMesh parity)', () => {
    expect((JoinConfirm as Record<string, unknown>).JOIN_CONFIRM_MAX_HOLD_MS).toBe(180_000);
  });

  it('unanswered dialog (app backgrounded): the mesh resumes after 180 s, no radio prompt replaces the open dialog, and a late answer still counts', async () => {
    jest.useFakeTimers();
    const bridge = UmrahP2PBridge as unknown as { getRadioState: unknown };
    const orig = bridge.getRadioState;
    bridge.getRadioState = jest.fn(async () => ({ bluetoothOn: false, bluetoothPresent: true, locationOn: true }));
    try {
      const order: string[] = [];
      const done = openInitialLinkThenResume(
        'umrahoffline://join?room=g&k=x',
        () => true,
        async () => {
          order.push((await confirmJoinLink(TEXTS)) ? 'joined' : 'declined');
        },
        async () => {
          order.push('resume');
          await promptForRadios(true); // what the resumed radio does when Bluetooth is off
        },
      );
      await jest.advanceTimersByTimeAsync(179_000);
      expect(order).toEqual([]);
      await jest.advanceTimersByTimeAsync(1_000);
      await done;
      expect(order).toEqual(['resume']);
      expect(isJoinConfirmOpen()).toBe(true); // still answerable
      expect(titles()).toEqual([TEXTS.title]); // the Bluetooth prompt did not replace it
      lastButtons().find((b) => b.text === TEXTS.join)!.onPress!();
      await jest.advanceTimersByTimeAsync(0);
      expect(order).toEqual(['resume', 'joined']);
      expect(isJoinConfirmOpen()).toBe(false);
    } finally {
      bridge.getRadioState = orig;
    }
  });

  it('an answer before the bound resumes at once and leaves no timer behind', async () => {
    jest.useFakeTimers();
    const resume = jest.fn(async () => {});
    const done = openInitialLinkThenResume('umrahoffline://join?x', () => true, async () => {
      await confirmJoinLink(TEXTS);
    }, resume);
    await jest.advanceTimersByTimeAsync(10);
    lastButtons().find((b) => b.text === TEXTS.cancel)!.onPress!();
    await done;
    expect(resume).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('a dialog whose React root went away (Activity recreated, callback dropped) is released: radio prompts work again', async () => {
    const life = new AbortController();
    const pending = (confirmJoinLink as (t: typeof TEXTS, s?: AbortSignal) => Promise<boolean>)(TEXTS, life.signal);
    expect(isJoinConfirmOpen()).toBe(true);
    life.abort();
    await expect(pending).resolves.toBe(false);
    expect(isJoinConfirmOpen()).toBe(false);
    // an already-ended root never shows the dialog
    const gone = new AbortController();
    gone.abort();
    (Alert.alert as jest.Mock).mockClear();
    await expect((confirmJoinLink as (t: typeof TEXTS, s?: AbortSignal) => Promise<boolean>)(TEXTS, gone.signal)).resolves.toBe(false);
    expect(titles()).toEqual([]);
    expect(isJoinConfirmOpen()).toBe(false);
  });

  it('app/_layout.tsx ties its join confirmations to the runtime effect and releases them on unmount', () => {
    const layout = fs.readFileSync(path.join(__dirname, '..', 'app/_layout.tsx'), 'utf8');
    expect(layout).toMatch(/const life = new AbortController\(\)/);
    expect(layout).toMatch(/await confirmJoinLink\(\s*\{[\s\S]*?\},\s*life\.signal,?\s*\)/);
    expect(layout).toMatch(/life\.abort\(\)/);
  });
});
