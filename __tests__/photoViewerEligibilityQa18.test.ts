/**
 * QA18: eligibility of the photo viewer's actions. Forward / Save / Share are offered only where the existing rules
 * already allow them, the viewer is bound to the exact message (id, sender, media URI), and every action re-checks the
 * live state when it runs.
 */
import {
  boundGroupPhoto, groupPhotoCopyAllowed, groupPhotoViewerActions, privatePhotoCopyAllowed, privatePhotoViewerActions,
  privateRecallAllowed, runViewerAction, type GroupPhoto, type PrivatePhoto,
} from '../src/features/chat/photoViewerActions';
import { readFileSync } from 'fs';
import { join } from 'path';

const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');
const DOC = 'file:///doc/';
const URI = DOC + 'mesh-media/photo-1.jpg';
const labels = { forward: 'Forward', deleteMe: 'Delete for me', deleteAll: 'Delete for everyone' };

describe('private (friend) photos', () => {
  const ok: PrivatePhoto = { id: 'a1', hash: 'h1', peer: 'friend-a', mine: false, complete: true, offset: 100, created: 1_000, media: { kind: 'image' } };
  const ctx = { peer: 'friend-a', trusted: true, transmissionBlocked: false };

  test('a completed photo from a trusted friend can be saved, shared and forwarded', () => {
    expect(privatePhotoCopyAllowed(ok, ctx)).toBe(true);
  });
  test('partial, removed, cancelled, foreign, untrusted or blocked-transmission photos cannot', () => {
    const bad: [PrivatePhoto | undefined, typeof ctx][] = [
      [undefined, ctx],
      [{ ...ok, complete: false }, ctx],
      [{ ...ok, removed: true }, ctx],
      [{ ...ok, hold: 'cancel' }, ctx],
      [{ ...ok, remote: 'cancel' }, ctx],
      [{ ...ok, peer: 'friend-b' }, ctx],
      [ok, { ...ctx, trusted: false }],
      [ok, { ...ctx, transmissionBlocked: true }],
    ];
    for (const [item, c] of bad) expect(privatePhotoCopyAllowed(item, c)).toBe(false);
  });
  test('delete for everyone keeps the existing recall rule (own, sent, under 24 hours)', () => {
    expect(privateRecallAllowed({ ...ok, mine: true }, true, 2_000)).toBe(true);
    expect(privateRecallAllowed(ok, true, 2_000)).toBe(false);
    expect(privateRecallAllowed({ ...ok, mine: true }, false, 2_000)).toBe(false);
    expect(privateRecallAllowed({ ...ok, mine: true }, true, 1_000 + 86_400_000)).toBe(false);
    expect(privateRecallAllowed({ ...ok, mine: true, complete: false, offset: 0 }, true, 2_000)).toBe(false);
  });
  test('actions follow the live item and re-check when pressed', () => {
    let live: PrivatePhoto | undefined = ok;
    const forward = jest.fn(), deleteForMe = jest.fn(), deleteForAll = jest.fn();
    const actions = privatePhotoViewerActions({
      current: () => live, copyAllowed: (i) => privatePhotoCopyAllowed(i, ctx), recallAllowed: (i) => privateRecallAllowed(i, true, 2_000),
      labels, forward, deleteForMe, deleteForAll,
    });
    const by = (k: string) => actions.find((a) => a.key === k)!;
    expect(actions.filter((a) => a.allowed()).map((a) => a.key)).toEqual(['forward', 'deleteMe']);
    expect(runViewerAction(by('forward'), () => {})).toBe(true);
    expect(forward).toHaveBeenCalledWith(ok);
    // The transfer is removed while the viewer is open: Forward is refused at press time.
    live = { ...ok, removed: true };
    const refused = jest.fn();
    expect(runViewerAction(by('forward'), refused)).toBe(false);
    expect(refused).toHaveBeenCalledTimes(1);
    expect(forward).toHaveBeenCalledTimes(1);
    // The bubble no longer shows the same file: nothing is allowed.
    live = undefined;
    expect(actions.some((a) => a.allowed())).toBe(false);
    by('deleteAll').run();
    expect(deleteForAll).not.toHaveBeenCalled();
  });
});

describe('group photos', () => {
  const ok: GroupPhoto = { id: 'm1', senderId: 7, type: 'photo', imageUri: URI, verifiedSignature: true };
  const ctx = { documentDirectory: DOC, belongs: () => true, blocked: () => false };

  test('an ordinary verified group photo can be saved and forwarded', () => {
    expect(groupPhotoCopyAllowed(ok, ctx)).toBe(true);
  });
  test('confidential, view-once, expired, deleted, live, bulk, poll, sticker, unverified, blocked, foreign or non-local photos cannot', () => {
    const bad: GroupPhoto[] = [
      { ...ok, toId: 3 }, { ...ok, e2e: true }, { ...ok, viewOnce: {} }, { ...ok, expiresAtMs: 5 }, { ...ok, deletedForAll: true },
      { ...ok, deletedAtMs: 5 }, { ...ok, live: {} }, { ...ok, bulk: {} }, { ...ok, poll: {} }, { ...ok, sticker: 's' },
      { ...ok, verifiedSignature: false }, { ...ok, verifiedSignature: undefined }, { ...ok, type: 'text' }, { ...ok, imageUri: undefined },
      { ...ok, imageUri: DOC + 'mesh-media/photo-1-vo.jpg' }, { ...ok, imageUri: 'https://example.invalid/mesh-media/x.jpg' },
      { ...ok, imageUri: DOC + 'mesh-media/../secret.jpg' },
    ];
    for (const m of bad) expect(groupPhotoCopyAllowed(m, ctx)).toBe(false);
    expect(groupPhotoCopyAllowed(ok, { ...ctx, blocked: () => true })).toBe(false);
    expect(groupPhotoCopyAllowed(ok, { ...ctx, belongs: () => false })).toBe(false);
    expect(groupPhotoCopyAllowed(undefined, ctx)).toBe(false);
  });
  test('the viewer is bound to the exact message id, sender and media uri', () => {
    const bind = { id: 'm1', senderId: 7, uri: URI };
    expect(boundGroupPhoto(ok, bind)).toBe(ok);
    for (const m of [{ ...ok, id: 'm2' }, { ...ok, senderId: 8 }, { ...ok, imageUri: DOC + 'mesh-media/other.jpg' }, { ...ok, deletedForAll: true }])
      expect(boundGroupPhoto(m, bind)).toBeUndefined();
  });
  test('Forward hands the exact message id to the existing forward flow and is re-checked when pressed', () => {
    let store: GroupPhoto[] = [ok];
    const forward = jest.fn(), deleteForAll = jest.fn();
    let mayDeleteAll = false;
    const actions = groupPhotoViewerActions({
      bind: { id: 'm1', senderId: 7, uri: URI }, live: (id) => store.find((m) => m.id === id),
      copyAllowed: (m) => groupPhotoCopyAllowed(m, ctx), deleteAllAllowed: () => mayDeleteAll,
      labels, forward, deleteForMe: jest.fn(), deleteForAll,
    });
    const by = (k: string) => actions.find((a) => a.key === k)!;
    expect(actions.filter((a) => a.allowed()).map((a) => a.key)).toEqual(['forward', 'deleteMe']);
    expect(runViewerAction(by('forward'), () => {})).toBe(true);
    expect(forward).toHaveBeenCalledWith('m1');
    mayDeleteAll = true;
    expect(by('deleteAll').allowed()).toBe(true);
    // Became view-once / expiring while open: no Forward.
    store = [{ ...ok, expiresAtMs: 99 }];
    expect(runViewerAction(by('forward'), () => {})).toBe(false);
    // A different message now uses the same id (or the photo was replaced): nothing is allowed.
    store = [{ ...ok, imageUri: DOC + 'mesh-media/other.jpg' }];
    expect(actions.some((a) => a.allowed())).toBe(false);
    by('forward').run();
    by('deleteAll').run();
    expect(forward).toHaveBeenCalledTimes(1);
    expect(deleteForAll).not.toHaveBeenCalled();
  });
});

test('both chats wire the viewer actions to the existing flows', () => {
  const g = read('app/(modals)/thread.tsx');
  expect(g).toContain('actions={viewerActions}');
  expect(g).toContain('forward:id=>{setViewerFor(null);setForwardIds([id]);setForwardOpen(true);}');
  expect(g).toContain('deleteAllAllowed:canDeleteForAll');
  expect(g).toContain('setViewerFor({ id: m.id, senderId: m.senderId, uri: m.imageUri })');
  const dm = read('src/components/chat/DirectAttachmentPanel.tsx');
  expect(dm).toContain('actions={viewerActions}');
  expect(dm).toContain('forward:()=>{setZoom(false);fwd.open();}');
  expect(dm).toContain('usePrivateForward({peer,file:item})');
  const fp = read('src/components/chat/ForwardPrivate.tsx');
  expect(fp).toContain('if(locked.current||!available)return;');
});
