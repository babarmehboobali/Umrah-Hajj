/**
 * t605u: group admins can "Delete for everyone" on ANY group message, with a verified Ed25519 signature; a forged delete
 * from a non-admin is ignored; content is wiped; a delete that arrives before its message is applied on arrival.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { ed25519 } from '@noble/curves/ed25519';
import { bytesToHex } from '@noble/hashes/utils';
import { parseChatCtrlBody } from '@/mesh/ChatControl';
import {
  canOfferDeleteForEveryone,
  deleteModeFor,
  isExplicitAdmin,
  signAdminDelete,
  verifyAdminDelete,
  isVerifiedIncomingAdminDelete,
  isBlockedAdminKeyChange,
} from '@/mesh/AdminDelete';
import { useMeshStore } from '@/store/useMeshStore';
import type { MeshGroup, MeshMessage } from '@/types';
import { ui140 } from '@/i18n/ui140';

const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');
const kp = () => {
  const priv = ed25519.utils.randomPrivateKey();
  return { priv: bytesToHex(priv), pub: bytesToHex(ed25519.getPublicKey(priv)) };
};

const ADMIN = 1001;
const MEMBER = 2002;
const OTHER = 3003;
const EVIL = 3003;
const T0 = 1_800_000_000_000;
const GID = 'grp-1';
const group = { groupId: GID, admins: [ADMIN] };
const claim = (over: Partial<{ gid: string; tid: string; at: number; adminId: number }> = {}) => ({ gid: GID, tid: 'm-1', at: T0 + 5_000, adminId: ADMIN, ...over });
const target = (over: Record<string, unknown> = {}) => ({ senderId: MEMBER, ts: T0, groupId: GID, ...over });

describe('admin delete: signature', () => {
  const admin = kp();
  const proof = signAdminDelete(claim(), admin.priv, admin.pub);

  it('verifies when the key matches the one on file', () => {
    expect(verifyAdminDelete(claim(), proof, admin.pub)).toBe(true);
  });
  it('rejects a forged signature made by a non-admin who claims the admin id', () => {
    const forger = kp();
    const forged = signAdminDelete(claim(), forger.priv, forger.pub);
    expect(verifyAdminDelete(claim(), forged, admin.pub)).toBe(false); // key differs from the admin's key on file
    expect(verifyAdminDelete(claim(), { apk: admin.pub, asig: forged.asig }, admin.pub)).toBe(false); // admin key, forged sig
  });
  it('rejects tampering (other message, time, group, admin id) and unknown keys', () => {
    expect(verifyAdminDelete(claim({ tid: 'm-2' }), proof, admin.pub)).toBe(false);
    expect(verifyAdminDelete(claim({ at: T0 + 6_000 }), proof, admin.pub)).toBe(false);
    expect(verifyAdminDelete(claim({ gid: 'other' }), proof, admin.pub)).toBe(false);
    expect(verifyAdminDelete(claim({ adminId: MEMBER }), proof, admin.pub)).toBe(false);
    expect(verifyAdminDelete(claim(), proof, undefined)).toBe(false);
    expect(verifyAdminDelete(claim(), undefined, admin.pub)).toBe(false);
    expect(verifyAdminDelete(claim(), { apk: 'zz', asig: 'zz' }, admin.pub)).toBe(false);
  });
});

describe('admin delete: who may delete', () => {
  it('sender may delete own message in the window (unchanged), a stranger may not', () => {
    expect(deleteModeFor(target(), MEMBER, T0 + 1000, group, false)).toBe('self');
    expect(deleteModeFor(target(), OTHER, T0 + 1000, group, false)).toBeNull();
    expect(deleteModeFor(target(), MEMBER, T0 + 25 * 3600_000, group, false)).toBeNull();
  });
  it('an explicit admin may delete ANY group message, even a day-old one, only with a verified proof', () => {
    expect(deleteModeFor(target(), ADMIN, T0 + 30 * 24 * 3600_000, group, true)).toBe('admin');
    expect(deleteModeFor(target(), ADMIN, T0 + 1000, group, false)).toBeNull();
  });
  it('a non-admin never gets admin rights, even with a "verified" flag', () => {
    expect(deleteModeFor(target(), MEMBER + 1, T0 + 1000, group, true)).toBeNull();
    expect(deleteModeFor(target({ senderId: ADMIN }), MEMBER, T0 + 1000, group, true)).toBeNull();
  });
  it('legacy groups with no admin list, private chats, system rows and other groups are excluded', () => {
    expect(isExplicitAdmin([], ADMIN)).toBe(false);
    expect(deleteModeFor(target(), ADMIN, T0 + 1000, { groupId: GID, admins: [] }, true)).toBeNull();
    expect(deleteModeFor(target({ toId: MEMBER }), ADMIN, T0 + 1000, group, true)).toBeNull();
    expect(deleteModeFor(target({ type: 'system' }), ADMIN, T0 + 1000, group, true)).toBeNull();
    expect(deleteModeFor(target({ groupId: 'elsewhere' }), ADMIN, T0 + 1000, group, true)).toBeNull();
  });
  it('the UI offers Delete for everyone to admins on any message, to senders on their own, to nobody else', () => {
    expect(canOfferDeleteForEveryone({ ...target() }, ADMIN, T0 + 1000, group)).toBe(true);
    expect(canOfferDeleteForEveryone({ ...target() }, MEMBER, T0 + 1000, group)).toBe(true);
    expect(canOfferDeleteForEveryone({ ...target() }, OTHER, T0 + 1000, group)).toBe(false);
    expect(canOfferDeleteForEveryone({ ...target(), deletedForAll: true }, ADMIN, T0 + 1000, group)).toBe(false);
    expect(canOfferDeleteForEveryone({ ...target() }, ADMIN, T0 + 1000, null)).toBe(false);
  });
});

describe('admin delete: receiver verification (what the bridge calls)', () => {
  const admin = kp();
  const evil = kp();
  const at = T0 + 5_000;
  const goodCtrl = { tid: 'm-1', at, gid: GID, ...signAdminDelete(claim({ tid: 'm-1', at }), admin.priv, admin.pub) };
  it('accepts a genuine admin-signed delete', () => {
    expect(isVerifiedIncomingAdminDelete(goodCtrl, ADMIN, group, admin.pub)).toBe(true);
  });
  it('rejects a forged delete from a non-admin (own valid signature, or unsigned)', () => {
    const own = { tid: 'm-1', at, gid: GID, ...signAdminDelete(claim({ adminId: EVIL, tid: 'm-1', at }), evil.priv, evil.pub) };
    expect(isVerifiedIncomingAdminDelete(own, EVIL, group, evil.pub)).toBe(false); // valid signature, but not an admin
    expect(isVerifiedIncomingAdminDelete({ tid: 'm-1', at }, EVIL, group, evil.pub)).toBe(false);
    expect(isVerifiedIncomingAdminDelete({ tid: 'm-1', at }, ADMIN, group, admin.pub)).toBe(false); // admin id, no signature
  });
  it('rejects impersonation of the admin id with another key, and a replay into another group', () => {
    const imp = { tid: 'm-1', at, gid: GID, ...signAdminDelete(claim({ tid: 'm-1', at }), evil.priv, evil.pub) };
    expect(isVerifiedIncomingAdminDelete(imp, ADMIN, group, admin.pub)).toBe(false);
    expect(isVerifiedIncomingAdminDelete(goodCtrl, ADMIN, { groupId: 'other', admins: [ADMIN] }, admin.pub)).toBe(false);
    expect(isVerifiedIncomingAdminDelete(goodCtrl, ADMIN, { groupId: GID, admins: [] }, admin.pub)).toBe(false);
  });
  it('an admin signing key cannot be swapped by a later hello; ordinary members may rotate', () => {
    expect(isBlockedAdminKeyChange(admin.pub, evil.pub, ADMIN, [group])).toBe(true);
    expect(isBlockedAdminKeyChange(admin.pub, admin.pub.toUpperCase(), ADMIN, [group])).toBe(false);
    expect(isBlockedAdminKeyChange(admin.pub, evil.pub, MEMBER, [group])).toBe(false);
    expect(isBlockedAdminKeyChange(undefined, evil.pub, ADMIN, [group])).toBe(false);
  });
});

describe('admin delete: wire format', () => {
  it('keeps gid / apk / asig and drops malformed ones', () => {
    const k = kp();
    const p = signAdminDelete(claim(), k.priv, k.pub);
    const ok = parseChatCtrlBody({ k: 'del', id: 'ctrl_ab12', tid: 'msg_hello', at: T0, gid: GID, apk: p.apk, asig: p.asig });
    expect(ok).toMatchObject({ k: 'del', gid: GID, apk: p.apk, asig: p.asig });
    const bad = parseChatCtrlBody({ k: 'del', id: 'ctrl_ab12', tid: 'msg_hello', at: T0, gid: GID, apk: 'xyz', asig: 12 });
    expect(bad).toEqual({ k: 'del', id: 'ctrl_ab12', tid: 'msg_hello', at: T0, gid: GID });
    // an old-style sender delete is still valid
    expect(parseChatCtrlBody({ k: 'del', id: 'ctrl_ab12', tid: 'msg_hello', at: T0 })).toEqual({ k: 'del', id: 'ctrl_ab12', tid: 'msg_hello', at: T0 });
  });
});

describe('admin delete: store', () => {
  const g: MeshGroup = {
    groupId: GID, groupName: 'G', groupKeyBase64: 'k', groupHashHex: 'h', referencePressureHpa: 1013, createdAtMs: T0,
    hotel: {} as unknown as MeshGroup['hotel'], admins: [ADMIN],
  } as MeshGroup;
  const msg = (id: string, over: Partial<MeshMessage> = {}): MeshMessage => ({
    id, senderId: MEMBER, senderName: 'Sara', type: 'text', text: 'secret words', timestampMs: T0, hopCount: 0,
    verifiedSignature: true, thread: `g:${GID}`, groupId: GID, reactions: { 1001: '👍' }, imageUri: 'file:///x.jpg', ...over,
  } as MeshMessage);
  const st = () => useMeshStore.getState();
  beforeEach(() => {
    useMeshStore.setState({ groups: [g], group: g, activeGroupId: GID, messages: [], tombstones: {} });
  });

  it('a verified admin deletes another member\'s message: content wiped, flagged as deleted by admin', () => {
    useMeshStore.setState({ messages: [msg('m-1')] });
    expect(st().deleteMessageForEveryone('m-1', ADMIN, T0 + 3 * 24 * 3600_000, { adminVerified: true })).toBe('applied');
    const m = st().messages[0]!;
    expect(m.deletedForAll).toBe(true);
    expect(m.deletedByAdmin).toBe(true);
    expect(m.deletedById).toBe(ADMIN);
    expect(m.text).toBeUndefined();
    expect(m.imageUri).toBeUndefined();
    expect(m.reactions).toBeUndefined();
    expect(JSON.stringify(m)).not.toContain('secret words');
  });
  it('a FORGED delete from a non-admin is ignored (message untouched)', () => {
    useMeshStore.setState({ messages: [msg('m-1')] });
    expect(st().deleteMessageForEveryone('m-1', OTHER, T0 + 1000, { adminVerified: false })).toBe('rejected');
    expect(st().deleteMessageForEveryone('m-1', OTHER, T0 + 1000, { adminVerified: true })).toBe('rejected'); // not in admin list
    expect(st().messages[0]!.deletedForAll).toBeUndefined();
    expect(st().messages[0]!.text).toBe('secret words');
  });
  it('an admin id without a verified signature is also ignored', () => {
    useMeshStore.setState({ messages: [msg('m-1')] });
    expect(st().deleteMessageForEveryone('m-1', ADMIN, T0 + 1000)).toBe('rejected');
    expect(st().messages[0]!.text).toBe('secret words');
  });
  it('a member still deletes their own message (not flagged as admin)', () => {
    useMeshStore.setState({ messages: [msg('m-1')] });
    expect(st().deleteMessageForEveryone('m-1', MEMBER, T0 + 1000)).toBe('applied');
    expect(st().messages[0]!.deletedForAll).toBe(true);
    expect(st().messages[0]!.deletedByAdmin).toBeUndefined();
  });
  it('quotes of the deleted message lose their preview', () => {
    useMeshStore.setState({ messages: [msg('m-1'), msg('m-2', { text: 'reply', replyTo: { id: 'm-1', senderName: 'Sara', preview: 'secret words' } })] });
    st().deleteMessageForEveryone('m-1', ADMIN, T0 + 1000, { adminVerified: true });
    expect(st().messages.find((m) => m.id === 'm-2')!.replyTo!.preview).toBe('');
  });
  it('a delete that arrives before its message is applied when the message arrives (offline member / out-of-order relay)', () => {
    expect(st().deleteMessageForEveryone('m-9', ADMIN, T0 + 1000, { adminVerified: true })).toBe('pending');
    st().addMessage(msg('m-9'));
    const m = st().messages.find((x) => x.id === 'm-9')!;
    expect(m.deletedForAll).toBe(true);
    expect(m.deletedByAdmin).toBe(true);
    expect(m.text).toBeUndefined();
    expect(st().tombstones['m-9']).toBeUndefined();
  });
  it('a pending FORGED delete never deletes the message when it shows up', () => {
    expect(st().deleteMessageForEveryone('m-8', OTHER, T0 + 1000, { adminVerified: false })).toBe('pending');
    st().addMessage(msg('m-8'));
    expect(st().messages.find((x) => x.id === 'm-8')!.deletedForAll).toBeUndefined();
    expect(st().messages.find((x) => x.id === 'm-8')!.text).toBe('secret words');
  });
  it('tombstones are persisted and capped', () => {
    for (let i = 0; i < 230; i++) st().deleteMessageForEveryone(`p-${i}`, ADMIN, T0 + i, { adminVerified: true });
    expect(Object.keys(st().tombstones).length).toBe(200);
    expect(read('src/store/useMeshStore.ts')).toContain('tombstones: s.tombstones');
  });
});

describe('admin delete: wiring and copy', () => {
  it('the sender path signs, uses the reliable outbox and wipes local media; the receiver verifies against the key on file', () => {
    const b = read('src/engines/P2PMeshBridge.ts');
    expect(b).toContain('signAdminDelete(');
    expect(b).toContain('isVerifiedIncomingAdminDelete(ctrl, from, grp,');
    expect(b).toMatch(/members\[from\]\?\.rpk/);
    expect(b).toContain('isBlockedAdminKeyChange(');
    expect(b).toMatch(/sendDeleteForEveryone[\s\S]*?sendReliable\('chat_ctrl'/);
    expect(b).not.toMatch(/canApplyDeleteForAll\(/);
  });
  it('the thread menu offers it through canOfferDeleteForEveryone and shows the right tombstone text', () => {
    const t = read('app/(modals)/thread.tsx');
    expect(t).toContain('canOfferDeleteForEveryone(');
    expect(t).toContain('ui140(language).deletedByAdmin');
    expect(t).toContain('ui140(language).youDeleted');
  });
  it('English copy matches the spec', () => {
    expect(ui140('en').deletedByAdmin).toBe('This message was deleted by admin');
    expect(ui140('en').youDeleted).toBe('You deleted this message');
    expect(ui140('ar').deletedByAdmin.length).toBeGreaterThan(5);
  });
});
