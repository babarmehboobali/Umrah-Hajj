/**
 * Stage 1 round 2 (device, Hajj H4 cold start, 3 of 3): a join link that cold-starts the app showed "Join this group?"
 * for about 0.5 s and then "Turn on Bluetooth" replaced it. app/_layout.tsx raised the join Alert and returned without
 * waiting for the answer, so the next line, resumeMeshIfArmed(), started the radio and promptForRadios() raised its
 * own Alert. React Native Android shows one Alert at a time: the join confirmation was gone and the phone never joined.
 * Now the cold-start path waits for the answer and only then resumes the mesh, in every case (join, cancel, dismiss),
 * and promptForRadios() never raises a dialog while a join confirmation is open.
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
import { confirmJoinLink, isJoinConfirmOpen, openInitialLinkThenResume } from '@/features/share/joinLinkConfirm';
import { promptForRadios } from '@/engines/MeshSession';

type Btn = { text: string; style?: string; onPress?: () => void };
const TEXTS = { title: 'Join this group?', body: 'Join Family?', cancel: 'Cancel', join: 'Join group' };
const flush = () => new Promise((r) => setImmediate(r));

function lastAlert() {
  const calls = (Alert.alert as jest.Mock).mock.calls;
  const c = calls[calls.length - 1]!;
  return { title: c[0] as string, buttons: (c[2] ?? []) as Btn[], options: (c[3] ?? {}) as { cancelable?: boolean; onDismiss?: () => void } };
}

beforeEach(() => (Alert.alert as jest.Mock).mockClear());

describe('cold-start join link: the mesh resumes only after the join answer', () => {
  async function coldStart(answer: 'join' | 'cancel' | 'dismiss') {
    const order: string[] = [];
    const handle = async () => {
      const ok = await confirmJoinLink(TEXTS);
      order.push(ok ? 'joined' : 'declined');
    };
    const done = openInitialLinkThenResume('umrahoffline://join?room=g&k=x', () => true, handle, async () => {
      order.push('resume');
    });
    await flush();
    expect(order).toEqual([]); // nothing may start the radio while "Join this group?" is open
    expect(isJoinConfirmOpen()).toBe(true);
    const a = lastAlert();
    expect(a.title).toBe(TEXTS.title);
    if (answer === 'join') a.buttons.find((b) => b.text === TEXTS.join)!.onPress!();
    else if (answer === 'cancel') a.buttons.find((b) => b.text === TEXTS.cancel)!.onPress!();
    else a.options.onDismiss!();
    await done;
    expect(isJoinConfirmOpen()).toBe(false);
    return order;
  }

  it('Join: joins, then resumes', async () => {
    expect(await coldStart('join')).toEqual(['joined', 'resume']);
  });
  it('Cancel: still resumes the armed mesh', async () => {
    expect(await coldStart('cancel')).toEqual(['declined', 'resume']);
  });
  it('dismissed (back button / outside tap): still resumes the armed mesh', async () => {
    expect(await coldStart('dismiss')).toEqual(['declined', 'resume']);
  });
  it('a failing link handler still resumes the mesh', async () => {
    const resume = jest.fn(async () => {});
    await expect(openInitialLinkThenResume('umrahoffline://join?x', () => true, async () => { throw new Error('boom'); }, resume)).rejects.toThrow('boom');
    expect(resume).toHaveBeenCalledTimes(1);
  });
  it('no link: resumes straight away', async () => {
    const resume = jest.fn(async () => {});
    const handle = jest.fn(async () => {});
    await openInitialLinkThenResume(null, () => true, handle, resume);
    expect(handle).not.toHaveBeenCalled();
    expect(resume).toHaveBeenCalledTimes(1);
  });
});

describe('a Bluetooth prompt never replaces the join confirmation', () => {
  it('promptForRadios raises nothing while "Join this group?" is open, and prompts normally afterwards', async () => {
    const bridge = UmrahP2PBridge as unknown as { getRadioState: unknown };
    const orig = bridge.getRadioState;
    bridge.getRadioState = jest.fn(async () => ({ bluetoothOn: false, bluetoothPresent: true, locationOn: true }));
    try {
      const pending = confirmJoinLink(TEXTS);
      await promptForRadios(true);
      expect((Alert.alert as jest.Mock).mock.calls.map((c) => c[0])).toEqual([TEXTS.title]);
      lastAlert().buttons.find((b) => b.text === TEXTS.cancel)!.onPress!();
      await pending;
      await promptForRadios(true);
      expect((Alert.alert as jest.Mock).mock.calls.map((c) => c[0])).toEqual([TEXTS.title, 'Turn on Bluetooth']);
    } finally {
      bridge.getRadioState = orig;
    }
  });
});

describe('a Bluetooth prompt never replaces the join confirmation (race)', () => {
  it('the join dialog opens while the radio state is being read: still no radio prompt', async () => {
    const bridge = UmrahP2PBridge as unknown as { getRadioState: unknown };
    const orig = bridge.getRadioState;
    let release!: (v: unknown) => void;
    bridge.getRadioState = jest.fn(() => new Promise((r) => (release = r)));
    try {
      const prompting = promptForRadios(true);
      await flush();
      const pending = confirmJoinLink(TEXTS);
      release({ bluetoothOn: false, bluetoothPresent: true, locationOn: true });
      await prompting;
      expect((Alert.alert as jest.Mock).mock.calls.map((c) => c[0])).toEqual([TEXTS.title]);
      lastAlert().buttons.find((b) => b.text === TEXTS.join)!.onPress!();
      expect(await pending).toBe(true);
    } finally {
      bridge.getRadioState = orig;
    }
  });
});

describe('app/_layout.tsx uses the awaited confirmation on cold start', () => {
  const layout = fs.readFileSync(path.join(__dirname, '..', 'app/_layout.tsx'), 'utf8');
  it('asks with confirmJoinLink (awaited) and resumes through openInitialLinkThenResume', () => {
    expect(layout).toMatch(/await confirmJoinLink\(/);
    expect(layout).toMatch(/openInitialLinkThenResume\(/);
    expect(layout).not.toMatch(/joinLinkConfirmTitle,\s*\n?\s*tr\.joinLinkConfirmBody[\s\S]{0,40}\[\s*\{ text: tr\.cancel/);
  });
});
