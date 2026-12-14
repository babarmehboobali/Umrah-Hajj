/**
 * BitChat BLE mesh — wire constants.
 *
 * CLEAN-ROOM NOTE: written from the public-domain (Unlicense) iOS repo permissionlesstech/bitchat
 * @ 04995f68e470a18d1fc99f86fa326c2a87bab4f2 and its WHITEPAPER.md. No code was copied from the GPL-3.0
 * bitchat-android repo. Facts used (file → value):
 *   bitchat/Services/BLE/BLEService.swift            serviceUUID (mainnet/testnet), characteristicUUID
 *   localPackages/BitFoundation/.../MessageType.swift message type bytes
 *   localPackages/BitFoundation/.../BinaryProtocol.swift header sizes, flag bits, big-endian layout
 *   localPackages/BitFoundation/.../MessagePadding.swift PKCS#7 block sizes 256/512/1024/2048 (+16 overhead)
 *   bitchat/Services/TransportConfig.swift            messageTTLDefault = 7, bleDefaultFragmentSize = 469
 *   localPackages/BitFoundation/.../Constants.swift   compressionThresholdBytes = 100
 *   localPackages/BitFoundation/.../PacketPayloadLimits.swift maxDeflateRatio = 1032, per-type caps
 * "BitChat" is used only factually ("works with BitChat"); no logo or name is used as our branding.
 */

export const BITCHAT_SERVICE_UUID_MAINNET = 'F47B5E2D-4A9E-4C5A-9B3F-8E1D2C3A4B5C';
export const BITCHAT_SERVICE_UUID_TESTNET = 'F47B5E2D-4A9E-4C5A-9B3F-8E1D2C3A4B5A';
export const BITCHAT_CHARACTERISTIC_UUID = 'A1B2C3D4-E5F6-4A5B-8C9D-0E1F2A3B4C5D';

export const BitchatType = {
  announce: 0x01,
  message: 0x02,
  leave: 0x03,
  courierEnvelope: 0x04,
  noiseHandshake: 0x10,
  noiseEncrypted: 0x11,
  fragment: 0x20,
  requestSync: 0x21,
  fileTransfer: 0x22,
  boardPost: 0x23,
  prekeyBundle: 0x24,
  groupMessage: 0x25,
  ping: 0x26,
  pong: 0x27,
  nostrCarrier: 0x28,
  voiceFrame: 0x29,
} as const;

export const BitchatFlags = {
  hasRecipient: 0x01,
  hasSignature: 0x02,
  isCompressed: 0x04,
  hasRoute: 0x08,
  isRSR: 0x10,
} as const;

export const V1_HEADER_SIZE = 14;
export const V2_HEADER_SIZE = 16;
export const SENDER_ID_SIZE = 8;
export const RECIPIENT_ID_SIZE = 8;
export const SIGNATURE_SIZE = 64;
export const FLAGS_OFFSET = 11;

/** BitChat originates packets at TTL 7 and clamps relays to it. */
export const BITCHAT_MAX_TTL = 7;
export const BITCHAT_DEFAULT_FRAGMENT_SIZE = 469;
export const COMPRESSION_THRESHOLD = 100;
export const MAX_DEFLATE_RATIO = 1032;
export const PAD_BLOCK_SIZES = [256, 512, 1024, 2048] as const;

/** Per-type ceilings on the decoded payload (PacketPayloadLimits.swift). We are stricter where it costs nothing. */
export function maxPayloadBytes(type: number): number {
  switch (type) {
    case BitchatType.fragment:
      return 1280;
    case BitchatType.requestSync:
      return 8 * 1024;
    case BitchatType.message:
    case BitchatType.groupMessage:
      return 64 * 1024;
    case BitchatType.announce:
    case BitchatType.leave:
    case BitchatType.voiceFrame:
    case BitchatType.noiseHandshake:
    case BitchatType.ping:
    case BitchatType.pong:
    case BitchatType.boardPost:
    case BitchatType.prekeyBundle:
      return 4 * 1024;
    default:
      return 64 * 1024;
  }
}

/** The all-0xFF recipient means "broadcast". */
export const BROADCAST_RECIPIENT = new Uint8Array(8).fill(0xff);
