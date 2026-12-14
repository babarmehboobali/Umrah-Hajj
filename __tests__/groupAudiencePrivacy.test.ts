import { deriveDmKey, dmOpen, dmSeal, publicKeyFromPrivate } from '@/mesh/DirectCrypto';
import { GROUP_AUDIENCE, addressedOutboxRecipient, audiencePlaintext, canReuseGroupContent, canSendGroupAudience, isCurrentConversationRoute, openAudiencePlaintext, verifiedAudienceKey } from '@/mesh/GroupAudience';
import { HdMediaAssembler, chunkHdMedia } from '@/mesh/hdMedia';

const alice = new Uint8Array(32).fill(9);
const bob = new Uint8Array(32).fill(10);
const admin = new Uint8Array(32).fill(11);
const alicePk = publicKeyFromPrivate(alice);
const bobPk = publicKeyFromPrivate(bob);
const scope = { group: 'group-one', id: 'message-one', from: 101, to: 202, kind: 'chat' as const };

it('encrypts addressed text, quotes and file keys only for the selected peer', () => {
  const content = { text: 'Confidential text', re: { id: 'quoted', preview: 'Confidential quote' }, bulk: { key: 'Confidential file key' } };
  const cipher = dmSeal(audiencePlaintext(scope, content), deriveDmKey(alice, bobPk, 101, 202)!, new Uint8Array(12).fill(1));
  const envelope = { id: scope.id, to: 202, audience: GROUP_AUDIENCE, groupScope: scope.group, e2e: cipher };
  expect(canSendGroupAudience(envelope, scope.group)).toBe(true);
  expect(JSON.stringify(envelope)).not.toContain('Confidential');
  // The observer has the outer group plaintext. Their own private key and the sender public key cannot open it.
  expect(dmOpen(cipher, deriveDmKey(admin, alicePk, 333, 101)!)).toBeNull();
  expect(dmOpen(cipher, deriveDmKey(admin, alicePk, 202, 101)!)).toBeNull();
  const plain = dmOpen(cipher, deriveDmKey(bob, alicePk, 202, 101)!);
  expect(openAudiencePlaintext(plain!, scope)).toEqual(content);
  for (const changed of [{group:'different-group'},{id:'different-message'},{from:333},{to:333},{kind:'hd' as const}]) {
    expect(openAudiencePlaintext(plain!, { ...scope, ...changed })).toBeNull();
  }
  expect(canSendGroupAudience({ ...envelope, bulk: content.bulk }, scope.group)).toBe(false);
  expect(canSendGroupAudience({ id: scope.id, to: 202, ...content }, scope.group)).toBe(false);
  expect(canSendGroupAudience({ id: 'public', text: 'Meeting' }, scope.group)).toBe(true);
  expect(addressedOutboxRecipient(JSON.stringify(envelope))).toBe(202);
});

it('requires the unique safety-number verified identity and prevents wider replies', () => {
  const key = '9'.repeat(64);
  const contact = { memberId: 202, userId: 'bob', verified: true, verifiedEd25519Hex: key, ed25519PublicKeyHex: key, x25519PublicKey: bobPk };
  expect(verifiedAudienceKey(202, [contact], () => false)).toBe(bobPk);
  expect(verifiedAudienceKey(202, [contact, { ...contact, userId: 'colliding-id' }], () => false)).toBeUndefined();
  expect(verifiedAudienceKey(202, [{ ...contact, verifiedEd25519Hex: '8'.repeat(64) }], () => false)).toBeUndefined();
  expect(verifiedAudienceKey(202, [contact], () => true)).toBeUndefined();
  expect(canReuseGroupContent(undefined, { senderId: 202, toId: 101 }, 101)).toBe(false);
  expect(canReuseGroupContent(333, { senderId: 101, toId: 202 }, 101)).toBe(false);
  expect(canReuseGroupContent(202, { senderId: 202, toId: 101 }, 101)).toBe(true);
});

it('keeps eligible addressed HD upgrades separate from shared group chunks', () => {
  const chunks = chunkHdMedia({mid: scope.id, kind: 'photo', b64: 'A'.repeat(20_000), w: 128, h: 128});
  const assembler = new HdMediaAssembler();
  expect(assembler.accept(101, chunks[0]!, 0, '["group-one",null]')).toBeNull();
  const hdScope = {...scope, kind: 'hd' as const};
  const sealed = dmSeal(audiencePlaintext(hdScope, {hd: chunks[1]}), deriveDmKey(alice, bobPk, 101, 202)!, new Uint8Array(12).fill(2));
  expect(dmOpen(sealed, deriveDmKey(admin, alicePk, 202, 101)!)).toBeNull();
  const received = openAudiencePlaintext(dmOpen(sealed, deriveDmKey(bob, alicePk, 202, 101)!)!, hdScope);
  expect(received?.hd).toEqual(chunks[1]);
  expect(assembler.accept(101, chunks[1]!, 1, '["group-one",202]')).toBeNull();
  expect(assembler.accept(101, chunks[0]!, 2, '["group-one",202]')?.b64).toHaveLength(20_000);
});


it('fails closed for malformed or mismatched conversation routes', () => {
  expect(isCurrentConversationRoute('dm:invalid', 'current', 101)).toBe(false);
  expect(isCurrentConversationRoute('g:other:dm:202', 'current', 101)).toBe(false);
  expect(isCurrentConversationRoute('g::dm:202', 'current', 101)).toBe(false);
  expect(isCurrentConversationRoute('dm:101', 'current', 101)).toBe(false);
  expect(isCurrentConversationRoute('g:current:dm:202', 'current', 101)).toBe(true);
  expect(isCurrentConversationRoute('g:current', 'current', 101)).toBe(true);
});
