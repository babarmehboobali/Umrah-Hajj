// SmartPath Apps — confidential. Information Delivery Engine: TypeScript integration contract (Assignment 02).
//
// STATUS: a CONTRACT. The React Native binding in sdk/react-native/ implements it (2026-12-01; see its README for
// what has been run). No binding existed in Assignment 02.
// A binding (React Native JSI / TurboModule over libinfoengine, or a WebAssembly build of the same C ABI) must
// expose exactly this surface. Every member maps to one function of include/ie_c_api.h (ABI version 2); the C
// name is given next to it. The Kotlin binding (android/InformationEngine.kt) implements the same contract
// (versions 1 to 3) and is tested on the desktop JVM and on Android.
//
// ABI 3 adds the PRACTICAL configuration (PacketBuilder.dataPractical, InfoEngineSession.configurePractical): a
// fixed table over the practical codec set, ie_practical_codec_mask (src/ie_practical.cpp): RAW, DEFLATE, UTEXT and
// UTEXT + DEFLATE, plus Zstandard, Unishox2 (USX) and Brotli where compiled in (ABI 4, configuration version 2). It is
// the configuration to use unless a research mechanism has been accepted independently: the selector
// (dataSelected), QuantumPredict, LZ4, UTEXT + Zstandard and file synchronisation are research interfaces whose
// pre-registered hypotheses were not supported, and the practical configuration does not use them.
//
// Rules that hold for every binding:
//   * The engine produces FRAMES, never network packets. Frames may leave the device only inside the
//     application's approved authenticated encryption. A binding must not offer a function that returns bytes
//     "ready to send" without a SecureTransport supplied by the application (see PacketBuilder.seal).
//   * 64-bit values are bigint. Lengths and counts that fit 2^53 are number.
//   * A failed call throws InfoEngineError carrying the numeric status. Nothing is returned partially.
//   * A session object belongs to one authenticated session epoch and one direction pair. It is not thread-safe.
//   * The native library may be absent (not packaged for this ABI). isAvailable() must then return false and
//     the application sends raw; no other call may be made.

export declare const enum InfoEngineStatus {
  OK = 0,
  TRUNCATED = 1,
  MALFORMED = 2,
  NON_CANONICAL = 3,
  UNSUPPORTED_VERSION = 4,
  UNSUPPORTED_KIND = 5,
  UNSUPPORTED_CODEC = 6,
  NOT_NEGOTIATED = 7,
  UNKNOWN_CONTEXT = 8,
  LIMIT_EXCEEDED = 9,
  LENGTH_MISMATCH = 10,
  CHECK_MISMATCH = 11,
  CODEC_ERROR = 12,
  INTEGER_OVERFLOW = 13,
  INVALID_ARGUMENT = 14,
  BUFFER_TOO_SMALL = 15, // never surfaces: a binding grows its buffer and retries
  NOT_APPLICABLE = 16,
  REPLAY = 17,
  AUTH_FAILED = 18,
  IO_ERROR = 19,
  CANCELLED = 20,
}

export declare class InfoEngineError extends Error {
  readonly status: InfoEngineStatus;
  readonly statusName: string; // ie_status_name
}

/** Wire values of the codec field. A codec may be used only when both sides advertise it. */
export declare const enum InfoEngineCodec {
  RAW = 0,
  UTEXT = 1,
  DEFLATE = 2,
  ZSTD = 3,
  LZ4 = 4,
  UTEXT_DEFLATE = 5,
  UTEXT_ZSTD = 6,
  QPRED = 7, // ABI 2: exact predictive transform, then an inner codec both sides have
  USX = 8, // ABI 4: Unishox2, short text of 1 to 4,096 bytes without a zero byte, where compiled in
  BROTLI = 9, // ABI 4: where compiled in
  AUTO = 255, // encoder only: the engine chooses
}

/** Application payload types carried in a DATA frame (MESHEXPRESS_MX1_SPEC.md, section 4). */
export declare const enum InfoEngineType {
  TEXT = 0,
  BATCH = 1,
  RECEIPT = 2,
  PRESENCE = 3,
  LOCATION = 4,
  SOS = 5,
  REACTION = 6,
  STREAM = 7,
  MEDIA = 8,
  SYNC = 9,
  APPLICATION = 64, // first value free for the application
}

/** Practical configuration: what the application says about the payload. A label; the bytes are not inspected. */
export declare const enum InfoEngineFamily {
  TEXT = 0,
  SOS = 1,
  LOCATION = 2,
  RECEIPT = 3,
  CONTROL = 4,
  VOICE_NOTE = 5, // already coded: sent as it is
  IMAGE = 6, // already coded: sent as it is
  DOCUMENT = 7,
  FILE = 8,
  COMPRESSED = 9, // compressed or encrypted already: sent as it is
}

/** Practical configuration: what the application says about the link. */
export declare const enum InfoEngineLinkClass {
  SLOW = 0, // up to about 512 kbit/s
  MEDIUM = 1, // about 1 to 10 Mbit/s
  FAST = 2, // above
}

export interface PeerCapabilities {
  versions: bigint;
  codecs: bigint;
  maxMessageBytes: bigint;
  flags: bigint;
}

export type InfoEngineFrame =
  | { kind: 'data'; type: bigint; codec: InfoEngineCodec; payload: Uint8Array; fromBatch: boolean }
  | { kind: 'ack'; ranges: ReadonlyArray<{ lo: bigint; hi: bigint }> }
  | { kind: 'control'; control: 'pad' | 'ping' | 'pong' | 'caps' | 'contextOffer' | 'contextState'; token?: bigint; caps?: PeerCapabilities };

/** What the application knows about the link towards the receiver (ie_c_api.h, IE_LINK_*). Omitted = default. */
export interface LinkEstimate {
  goodputBps?: number; // default 1e6
  goodputRelSigma?: number; // default 0
  loss?: number; // default 0
  rttSeconds?: number; // default 0.05
  packetPayloadBytes?: number; // default 1200
  packetOverheadBytes?: number; // default 16
  contactSeconds?: number; // 0 = always connected
  gapSeconds?: number;
  slackSeconds?: number;
}

/** Processing speed of the two devices relative to the calibration host (IE_DEVICE_*). */
export interface DeviceProfile {
  senderEncode?: { lz4?: number; zstd?: number; deflate?: number };
  receiverDecode?: { lz4?: number; zstd?: number; deflate?: number };
  factorRelSigma?: number; // default 0.15
  senderMemoryBytes?: number; // default 64 MiB
  receiverMemoryBytes?: number;
}

export interface SelectedEncoding {
  frame: Uint8Array; // one frame; still to be placed in a packet and sealed
  codec: InfoEngineCodec;
  conservative: boolean; // IE_SELECTED_CONSERVATIVE
  smallMessagePath: boolean; // IE_SELECTED_SMALL_MESSAGE
  quantumPredictExamined: boolean; // IE_SELECTED_QPRED_EXAMINED
  bothFormsTried: boolean; // IE_SELECTED_BOTH_TRIED
}

/** The application's reviewed authenticated encryption. The engine contains no cipher. */
export interface SecureTransport {
  /** Must authenticate associatedData and bind the sequence number. */
  seal(associatedData: Uint8Array, sequence: bigint, plaintext: Uint8Array): Uint8Array;
  /** Returns null when authentication fails or the sequence number was seen before. */
  open(associatedData: Uint8Array, sequence: bigint, wire: Uint8Array): Uint8Array | null;
}

export interface PacketBuilder {
  data(payload: Uint8Array, type: bigint | InfoEngineType, options?: { codec?: InfoEngineCodec; context?: bigint; checkBytes?: 0 | 2 | 4 }): PacketBuilder; // ie_encode_data
  /** Chooses the representation for minimum predicted verified delivery time. ie_encode_data_selected */
  dataSelected(payload: Uint8Array, type: bigint | InfoEngineType, link: LinkEstimate, device?: DeviceProfile): PacketBuilder;
  /** Fixed rules: family, link class, dictionary and memory budget decide codec and level; at most two encodes (short text); RAW when not smaller. ie_practical_encode */
  dataPractical(payload: Uint8Array, type: bigint | InfoEngineType, family: InfoEngineFamily, linkClass: InfoEngineLinkClass): PacketBuilder;
  ack(ranges: ReadonlyArray<{ lo: bigint; hi: bigint }>): PacketBuilder; // ie_encode_ack
  ping(token: bigint): PacketBuilder; // ie_encode_ping
  localCapabilities(): PacketBuilder; // ie_encode_local_caps
  /** The only way bytes meant for a transport are produced. ie_associated_data + SecureTransport.seal */
  seal(transport: SecureTransport, sessionId: Uint8Array, direction: 0 | 1, sequence: bigint, options?: { padToPadme?: boolean }): Uint8Array;
}

export interface InfoEngineSession {
  setLocalCodecs(mask: number): void; // ie_session_set_local_codecs
  /**
   * Advertise and accept the practical codecs only (RAW, DEFLATE, UTEXT and UTEXT + DEFLATE, plus Zstandard, Unishox2
   * and Brotli where compiled in); call before the capability exchange. With a budget (ABI 4, at least 2 MiB, default 64 MiB)
   * the Zstandard level is lowered until its encoder fits half of it.
   * ie_practical_session_configure / ie_practical_session_configure_budget
   */
  configurePractical(memoryBudgetBytes?: bigint): void;
  /** ABI 4. Bytes the codec workspace of this session holds now. ie_session_codec_memory_bytes */
  codecMemoryBytes(): bigint;
  /** ABI 4. Frees the codec workspace (kept per session otherwise); the next frame rebuilds it. ie_session_release_codec_memory */
  releaseCodecMemory(): void;
  /**
   * Optional (C ABI 4 addendum, whole-engine memory accounting): what this session holds now (codec workspace, copied
   * contexts, its own state). null when the session is closed or the library or bridge predates it. ie_session_memory_bytes
   */
  memoryBytes?(): bigint | null;
  setLimits(limits: { maxMessageBytes: number; maxPacketDecodedBytes: number; maxFramesPerPacket: number; maxAckRanges: number }): void; // ie_session_set_limits
  /** Only with capabilities received inside an authenticated packet of this session. ie_session_apply_peer_caps */
  applyPeerCapabilities(caps: PeerCapabilities): void;
  peerCodecs(): number; // ie_session_peer_codecs
  /** Receiver-held content both sides agreed on. slot >= 1. ie_session_add_context */
  addContext(slot: bigint, content: Uint8Array, options?: { zstdDictionary?: Uint8Array; dynamic?: boolean }): void;
  /**
   * Adds a context only when this side's copy of the content gives the offered token (throws AUTH_FAILED
   * otherwise). The key comes from the session's key schedule. ie_session_add_offered_context
   */
  addOfferedContext(slot: bigint, flags: number, token16: Uint8Array, key: Uint8Array, content: Uint8Array): void;
  removeContext(slot: bigint): void; // ie_session_remove_context
  setDefaults(defaults: { defaultContext?: bigint; defaultContextUtext?: bigint; utextPageKind?: 0 | 1 | 2 | 3; utextPageParam?: number }): void; // ie_session_set_defaults
  newPacket(): PacketBuilder;
  /** Opens, checks the sequence, and decodes all frames or none. ie_decode_packet */
  openAndDecode(transport: SecureTransport, sessionId: Uint8Array, direction: 0 | 1, sequence: bigint, wire: Uint8Array): InfoEngineFrame[];
  close(): void; // ie_session_destroy
}

/** QuantumSync on files. Nothing is sent by these calls: a patch is a file the application transports. */
export interface SyncEncodeResult {
  patchBytes: bigint;
  copiedBytes: bigint;
  selfCopiedBytes: bigint;
  newBytes: bigint;
  newCodedBytes: bigint;
  basesDeclared: number;
  workingBytes: bigint;
}
export type SyncApplyResult =
  | { ok: true; targetBytes: bigint; basesUsed: number; workingBytes: bigint }
  /** The patch names a base this side does not hold: ask for another patch or for the object itself. */
  | { ok: false; missingBaseId: Uint8Array; missingBaseBytes: bigint };

/** ABI 4. One field of a compact structured record (format SR1, STRUCTURED_RECORD_SPEC.md). Decimals are exact. */
export type RecordField =
  | { id: number; type: 'uint' | 'sint' | 'time'; value: bigint }
  | { id: number; type: 'decimal'; mantissa: bigint; scale: number }
  | { id: number; type: 'bytes'; value: Uint8Array }
  | { id: number; type: 'string'; value: string }
  | { id: number; type: 'bool'; value: boolean };

export declare const enum InfoEngineRecordKind { LOCATION = 1, SOS = 2, RECEIPT = 3, CONTROL = 4, CAPABILITIES = 5, NUMERIC = 6, GENERIC = 15 }

/**
 * C ABI 4 addendum: bytes the engine holds now, by pool (ie_engine_memory_stats, IE_MEMORY_*), process-wide, by the engine's
 * own accounting. Each pool returns to 0 when its sessions are closed and its calls have returned.
 */
export interface EngineMemoryStats {
  totalBytes: bigint;
  codecWorkspaceBytes: bigint;
  contextBytes: bigint;
  sessionBytes: bigint;
  decodedBytes: bigint;
  reassemblyBytes: bigint;
  syncBytes: bigint;
  queueBytes: bigint;
  callBufferBytes: bigint;
  /** The highest total since start-up or resetMemoryPeak(). */
  peakTotalBytes: bigint;
}

export interface InfoEngine {
  /** ABI 4. null when the values cannot be represented (send the record in its original form). ie_record_encode */
  encodeRecord(kind: InfoEngineRecordKind, fields: ReadonlyArray<RecordField>): Uint8Array | null;
  /** ABI 4. Canonical decode; throws on anything else. ie_record_decode */
  decodeRecord(record: Uint8Array): { kind: InfoEngineRecordKind; fields: RecordField[] };
  isAvailable(): boolean;
  abiVersion(): number; // ie_abi_version (4)
  compiledCodecMask(): number; // ie_compiled_codec_mask
  practicalCodecMask(): number; // ie_practical_codec_mask (ABI 3)
  practicalConfigVersion(): number; // ie_practical_config_version (2)
  codecLibraryVersions(): string; // ie_codec_library_versions
  digestProviderName(): string; // ie_digest_provider_name
  createSession(): InfoEngineSession; // ie_session_create
  /** Optional (C ABI 4 addendum): null when the native module is absent or the library or bridge predates it. ie_engine_memory_stats */
  engineMemory?(): EngineMemoryStats | null;
  /** Optional (C ABI 4 addendum): false when not available. ie_engine_memory_reset_peak */
  resetMemoryPeak?(): boolean;
  padmeLength(length: number): number; // ie_padme_length
  /** About 0.1 s of work: the factors of this device for DeviceProfile. ie_measure_device */
  measureDevice(): { encode: { lz4: number; zstd: number; deflate: number }; decode: { lz4: number; zstd: number; deflate: number } };
  /** token = first 16 bytes of HMAC-SHA-256(key, "MX1-CTX" 00 | slot | flags | length | SHA-256(content)). ie_context_token */
  contextToken(key: Uint8Array, slot: bigint, flags: number, content: Uint8Array): Uint8Array;
  /** First 16 bytes of the SHA-256 of a file, the digest itself and the length. ie_object_id_file */
  objectIdOfFile(path: string): { id16: Uint8Array; sha256: Uint8Array; bytes: bigint };
  /** bases: most likely first. level 1..19. ie_sync_encode_file */
  syncEncodeFile(targetPath: string, bases: ReadonlyArray<{ path: string; id16: Uint8Array }>, level: number, patchPath: string): SyncEncodeResult;
  /** Throws CHECK_MISMATCH when the result is not what the sender stated: the output file must be discarded. ie_sync_apply_file */
  syncApplyFile(patchPath: string, bases: ReadonlyArray<{ path: string; id16: Uint8Array }>, outPath: string, maxTargetBytes: bigint): SyncApplyResult;
}
