// SmartPath Apps — confidential. rm-ie-v1 group text kit (documentation/SECURE_TRANSPORT_ADAPTER.md, section 10).
// Pure TypeScript: no React, Expo, application or cipher import. Crypto primitives and storage are injected.
export * from './constants';
export type { GroupCrypto } from './crypto';
export { constantTimeEqual, mx1AssociatedData, parseMx1AssociatedData } from './mx1';
export { groupSid, newEpoch, parseGroupSid, type GroupSid } from './sid';
export { aeadAad, deriveGroupRootKey, nonceFor, SessionKeyCache, type GroupRootKey } from './keys';
export { createGroupTransport, type GroupOpenFailure, type GroupTransport, type OpenerTransport } from './transport';
export { encodeIeField, fitsIeBudget, isCanonicalBase64, isValidBodyId, parseIeField, type IeFieldV1 } from './field';
export { ReplayStore, type KvPort, type ReplayVerdict } from './replay';
export { advertFields, EngineFrameCaps, engineAdvertMask, groupProfileCaps } from './caps';
export { GroupTextReceiver, GroupTextSender, type GroupOpenResult, type GroupTextSkip } from './groupText';
export { groupLoopbackSelfTest } from './loopback';
