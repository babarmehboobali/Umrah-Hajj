import { GROUP_THREAD, parseThreadId } from './ChatModel';
import { isDmSealed, isPublicKey, type DmSealed } from './DirectCrypto';

export const GROUP_AUDIENCE = 'smartpath-group-audience-v1';

interface Contact {
  userId: string;
  memberId: number;
  verified?: boolean;
  verifiedEd25519Hex?: string;
  ed25519PublicKeyHex: string;
  x25519PublicKey?: string;
}

/** Shared group discovery and sender-carried keys cannot establish a private recipient. */
export function verifiedAudienceKey(memberId: number, contacts: readonly Contact[], blocked: (contact: Contact) => boolean): string | undefined {
  const matching = contacts.filter(contact => contact.memberId === memberId);
  if (matching.length !== 1) return;
  const contact = matching[0]!;
  if (!contact.userId || contact.verified !== true || blocked(contact) ||
      !/^[0-9a-f]{64}$/i.test(contact.ed25519PublicKeyHex) ||
      contact.verifiedEd25519Hex?.toLowerCase() !== contact.ed25519PublicKeyHex.toLowerCase() ||
      !isPublicKey(contact.x25519PublicKey)) return;
  return contact.x25519PublicKey;
}

export type AudienceKind = 'chat' | 'chat_ctrl' | 'photo' | 'voice' | 'hd' | 'sos';

interface Audience {
  group: string;
  id: string;
  from: number;
  to: number;
  kind: AudienceKind;
}

export function audiencePlaintext(audience: Audience, content: Record<string, unknown>): string {
  return JSON.stringify({ scheme: GROUP_AUDIENCE, ...audience, content });
}

export function openAudiencePlaintext(plaintext: string, expected: Audience): Record<string, unknown> | null {
  try {
    const value = JSON.parse(plaintext);
    if (!value || value.scheme !== GROUP_AUDIENCE || value.group !== expected.group || value.id !== expected.id ||
        value.from !== expected.from || value.to !== expected.to || value.kind !== expected.kind ||
        !value.content || typeof value.content !== 'object' || Array.isArray(value.content)) return null;
    const reserved = new Set(['id', 'to', 'from', 'e2e', 'audience', 'groupScope', 'sentMs', 'senderName', '__proto__', 'constructor', 'prototype']);
    return Object.fromEntries(Object.entries(value.content).filter(([key]) => !reserved.has(key)));
  } catch {
    return null;
  }
}

export function isGroupAudienceEnvelope(body: Record<string, unknown>, group: string): body is Record<string, unknown> & {id: string; to: number; e2e: DmSealed} {
  return body.audience === GROUP_AUDIENCE && body.groupScope === group && typeof body.id === 'string' &&
    body.id.length > 0 && body.id.length <= 128 && typeof body.to === 'number' &&
    Number.isInteger(body.to) && body.to > 0 && body.to <= 65535 && isDmSealed(body.e2e) && body.e2e.v === 2;
}

export function canSendGroupAudience(body: Record<string, unknown>, group: string): boolean {
  if (body.to === undefined) return body.audience === undefined && body.e2e === undefined;
  return isGroupAudienceEnvelope(body, group) && Object.keys(body).every(key =>
    ['id', 'to', 'audience', 'groupScope', 'e2e', 'sentMs'].includes(key));
}

export function canReuseGroupContent(to: number | undefined, source: {senderId: number; toId?: number} | undefined, self: number): boolean {
  if (!source) return false;
  if (source.toId === undefined) return true;
  if (source.senderId === self) return to === source.toId;
  return source.toId === self && to === source.senderId;
}

export function addressedOutboxRecipient(serializedBody: string): number | undefined {
  try {
    const body = JSON.parse(serializedBody);
    if (body && typeof body.to === 'number' && Number.isInteger(body.to) && body.to >= 1 && body.to <= 65535) return body.to;
  } catch { /* Invalid outbox body. */ }
  return undefined;
}

/** Refuse a malformed private/deep-link route instead of treating its absent peer as a group broadcast. */
export function isCurrentConversationRoute(thread: string, groupId: string | undefined, self: number): boolean {
  const parsed = parseThreadId(thread);
  if (thread === GROUP_THREAD) return true;
  if (thread.startsWith('g:') && (!parsed.groupId || parsed.groupId !== groupId)) return false;
  if (!thread.startsWith('g:') && !thread.startsWith('dm:')) return false;
  return parsed.isGroup || (parsed.memberId !== undefined && parsed.memberId <= 65535 && parsed.memberId !== self);
}
