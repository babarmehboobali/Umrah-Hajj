// SmartPath Apps — confidential. rm-ie-v1 group text sidecar: constants (SECURE_TRANSPORT_ADAPTER.md, section 10).
export const IE_BODY_KEY = '_ie', IE_ADVERT_KEY = 'ief', IE_ADVERT_V1_BIT = 1;
export const IE_SID_VERSION = 0x01, IE_SID_BYTES = 18, IE_EPOCH_BYTES = 15;
export const IE_MAX_SEQUENCE = 9007199254740991, IE_SEQ_ROTATE = 2 ** 31; // 2^53-1, 2^31
export const IE_EPOCH_ROTATE_MS = 12 * 3600_000, IE_EPOCH_MAX_AGE_MS = 48 * 3600_000;
export const IE_EPOCH_MAX_AHEAD_MS = 24 * 3600_000 + 600_000, IE_PRUNE_GRACE_MS = 600_000;
export const IE_MAX_TEXT_BYTES = 2048, IE_MAX_WIRE_BYTES = 4176, IE_BODY_BUDGET_BYTES = 12000;
export const IE_REPLAY_WINDOW_BITS = 512, IE_REPLAY_MAX_SIDS = 1024, IE_REPLAY_KV_KEY = 'smartpath-ie-replay-v1';
export const IE_CAP_FRESH_MS = 30 * 60_000, IE_ADVERT_FIRST_HELLOS = 3, IE_ADVERT_EVERY_N_HELLOS = 15;
export const IE_LIMITS = { maxMessageBytes: 4096, maxPacketDecodedBytes: 8192, maxFramesPerPacket: 2, maxAckRanges: 1 } as const;
export const GROUP_PROFILE_V1 = { codecMask: 0x12f, practicalConfigVersion: 2, abi: 4 } as const;
export const IE_LABELS = { rootSalt: 'smartpath-ie-group-v1', rootInfo: 'rm-ie-root', sessInfo: 'rm-ie-sess', aad: 'rm-ie-v1' } as const;
