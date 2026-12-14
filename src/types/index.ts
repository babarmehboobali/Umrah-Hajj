export type AppMode = 'pilgrimage' | 'everyday';
export type Madhhab = 'hanafi' | 'shafii' | 'maliki' | 'hanbali';
export type SupportedLanguage =
  | 'en' | 'ar' | 'ur' | 'fa' | 'ps' | 'sd'
  | 'id' | 'ms' | 'bn' | 'tr' | 'fr' | 'de'
  | 'es' | 'ru' | 'uz' | 'ha' | 'sw' | 'zh'
  | 'hi' | 'ta' | 'ml' | 'az' | 'kk' | 'sq' | 'bs' | 'so';
export type HaramFloor = 'G' | '1F' | '2F' | 'ROOF';
export type CrowdDensityProfile = 'open_courtyard' | 'normal_haram' | 'peak_tawaf';
export type ProximityZone = 'with_you' | 'nearby' | 'drifting' | 'signal_lost';
export type BeaconPacketType = 1 | 2 | 3 | 4;

export interface GeoCoord {
  lat: number;
  lng: number;
}

/** Display role on the profile (mapped onto the mesh `role` of leader/member/elderly). */
export type PilgrimRole = 'pilgrim' | 'group_leader' | 'family_head' | 'mutawwif' | 'elderly';

export interface ProfilePlace {
  name: string;
  nameAr: string;
  room: string;
  coord: GeoCoord | null;
  accuracyMeters: number | null;
  updatedAtMs: number | null;
  shareWithGroup: boolean;
}

export interface HotelAnchor {
  name: string;
  city: 'Makkah' | 'Madinah' | 'Travel';
  addressArabic: string;
  roomNumber: string;
  leaderPhone: string;
  madinahHotelName?: string;
  busMeetingPoint?: string;
  coord: GeoCoord;
}

export interface PilgrimProfile {
  memberId: number;
  displayName: string;
  age?: number;
  role: 'leader' | 'member' | 'elderly';
  bloodType: string;
  medicalNotes: string;
  emergencyPhone: string;
  ed25519PublicKeyHex: string;
  /** Short offline id, e.g. HUR-7K3P */
  userId?: string;
  /** Richer profile role; mesh still uses `role`. */
  profileRole?: PilgrimRole;
  place?: ProfilePlace;
  /** v11.2.0: own phone number (E.164) for the group "Call" button. */
  phone?: string;
  /** v11.2.0: opt-in — share `phone` with my group (OFF by default). */
  sharePhone?: boolean;
  /** v11.2.0: opt-in to show a short medical summary (blood type + notes) on my profile to my group. Default off. */
  shareMedical?: boolean;
}

export interface MeshGroup {
  groupId: string;
  groupName: string;
  groupKeyBase64: string;
  groupHashHex: string;
  referencePressureHpa: number;
  createdAtMs: number;
  hotel: HotelAnchor;
  photoUri?: string;
  description?: string;
  admins?: number[];
  inviteCode?: string;
  inviteCodeExpiresMs?: number;
  invitePayload?: string;
  /** v11.2.0: how THIS phone joined the group ('leader' = created it). Sent in hello as `jm`. */
  joinMethod?: 'qr' | 'code' | 'invite' | 'leader';
  joinedAtMs?: number;
  /**
   * A5 r6 final correction (owner decision 2026-12-08, strict group-membership verification): set when an identity restore
   * applied this group from a backup. 'pending': inactive (history and key kept; no send except evidence protocol frames
   * and SOS, no admin action, no signing) until authenticated roster evidence (engines/RestoredGroupVerification).
   */
  restoreVerification?:
    | { state: 'pending'; restoredAtMs: number }
    | { state: 'verified'; restoredAtMs: number; verifiedAtMs: number; evidence: { type: string; actor: string; ver: number; ts: number } };
}

export interface RadarPeer {
  memberId: number;
  peerId: string;
  displayName: string;
  role: 'leader' | 'member' | 'elderly';
  rawRssi: number;
  filteredRssi: number;
  distanceFeet: number;
  distanceMeters: number;
  proximityZone: ProximityZone;
  bearingDeg: number;
  pressureDeltaHpa: number;
  floorDelta: number;
  batteryPct: number;
  isSos: boolean;
  isStillnessAlert: boolean;
  lastGateId: number;
  lastSeenLandmark?: string;
  lastSeenCoord?: GeoCoord;
  degradedStreak: number;
  alarmState: 'safe' | 'warning' | 'separated' | 'floor_mismatch' | 'signal_lost';
  separatedSinceMs: number | null;
  lastSeenMs: number;
  hopCount: number;
  transport?: 'ble' | 'multipeer' | 'nearby' | 'lan_udp' | 'wifi_aware' | 'internet' | 'wifi_direct';
  ritualRoundLabel?: string;
}

export interface MeshMessage {
  id: string;
  senderId: number;
  senderName: string;
  type: 'text' | 'voice' | 'photo' | 'anchor' | 'system' | 'rollcall' | 'chime';
  text?: string;
  /** §99 step 3, A22 (U034): a voice note's caption (`text`) came from on-device speech-to-text, not typed; shown with a label. */
  captionAuto?: boolean;
  /** v10.2: 'group' or `dm:<memberId>` (missing on older messages = group). v11 also uses `g:<groupId>` and `g:<groupId>:dm:<id>`. */
  thread?: string;
  /** v11: which stored group this message belongs to. */
  groupId?: string;
  /** v10.2: private recipient (undefined = whole group). */
  toId?: number;
  /** v10.2: the private message was end-to-end encrypted. */
  e2e?: boolean;
  /** v10.2: voice clip stored as a file (opus base64 text) instead of inside the persisted store. */
  opusUri?: string;
  /** v10.2: photo file (JPEG). */
  imageUri?: string;
  imageW?: number;
  imageH?: number;
  /** v11.4.2: the photo or voice note was upgraded (or sent locally) as HD. */
  mediaQuality?: 'normal' | 'hd';
  /** v10.2: quoted message. */
  replyTo?: { id: string; senderName: string; preview: string };
  /** v10.2: when this phone received it (local clock; used for unread counts). */
  receivedMs?: number;
  voiceDurationSec?: number;
  voiceUri?: string;
  opusBase64?: string;
  compressedBytes?: number;
  originalBytes?: number;
  anchorGateId?: number;
  anchorLabel?: string;
  timestampMs: number;
  hopCount: number;
  verifiedSignature: boolean;
  /** v11.2: WhatsApp-grade message actions and rich attachments. */
  editedAtMs?: number;
  deletedAtMs?: number;
  deletedForAll?: boolean;
  /** t605u: who deleted it for everyone, and whether an admin deleted somebody else's message. */
  deletedById?: number;
  deletedByAdmin?: boolean;
  forwarded?: boolean;
  reactions?: Record<number, string>;
  starred?: boolean;
  mentions?: number[];
  expiresAtMs?: number;
  location?: { lat: number; lng: number; label?: string };
  contact?: { memberId: number; name: string; userId?: string; pk?: string };
  file?: { name: string; mime: string; size: number; dataB64: string };
  /** 1.1.3 rich chat (rv 2). Older versions receive only the fallback text. */
  poll?: { q: string; o: string[]; multi?: boolean; votes?: Record<number, number[]> };
  viewOnce?: { uri?: string; w?: number; h?: number; openedAtMs?: number; openedBy?: number[] };
  live?: { until: number; lat?: number; lng?: number; updatedMs?: number; ended?: boolean };
  sticker?: string;
  bulk?: {
    k: 'video' | 'doc';
    name: string;
    mime: string;
    size: number;
    n: number;
    key?: string;
    dur?: number;
    w?: number;
    h?: number;
    /** Local file once complete (sender: own copy). */
    uri?: string;
    /** Chunks received so far (receiver progress). */
    got?: number;
    failed?: boolean;
    /** §99 step 3, A19 (U027): receiver deferred the file, not enough free storage (local only, never sent). */
    lowStorage?: boolean;
  };
  /** Pinned for everyone by this member (1.1.3 `chat_ctrl/pin`). */
  pinnedBy?: number;
}

export interface PinnedAnchor {
  id: string;
  kind: 'gate' | 'shoe_rack' | 'meeting_point' | 'hotel' | 'parked_car' | 'airport_gate' | 'mina_tent' | 'custom';
  label: string;
  gateId?: number;
  floor: HaramFloor;
  pressureOffsetHpa?: number;
  coord: GeoCoord;
  photoUri?: string;
  note?: string;
  pinnedBy: string;
  timestampMs: number;
}

export type RitualPhase =
  | 'ihram_miqat'
  | 'enter_haram'
  | 'tawaf'
  | 'maqam_ibrahim'
  | 'zamzam'
  | 'sai'
  | 'halq_taqsir'
  | 'completed';

export type PermitCategory = PermitDocument['category'];

export interface PermitDocument {
  id: string;
  title: string;
  category: 'nusuk_umrah' | 'nusuk_rawdah' | 'visa' | 'hotel' | 'train' | 'flight' | 'passport' | 'other';
  referenceCode: string;
  dateLabel: string;
  fileUri?: string;
  mimeType?: string;
  notes: string;
  addedAtMs: number;
}

export interface OfflinePack {
  id: string;
  title: string;
  subtitle: string;
  sizeMb: number;
  version: string;
  status: 'not_installed' | 'downloading' | 'installed';
  progressPct: number;
  localPath?: string;
  sha256?: string;
}

export interface FiqhRuling {
  id: string;
  category: 'tawaf' | 'sai' | 'ihram' | 'wudu' | 'dam' | 'women' | 'elderly' | 'hajj';
  question: string;
  urgentPill?: string;
  rulings: Record<Madhhab, string>;
  reference: string;
  keywords: string[];
}

export interface HaramLandmark {
  id: number;
  city: 'Makkah' | 'Madinah' | 'Mashair';
  kind: 'gate' | 'zamzam' | 'ramp' | 'ziyarah' | 'ritual' | 'mashair' | 'meeting_point';
  nameEn: string;
  nameAr: string;
  gateNumber?: number;
  floor: HaramFloor;
  coord: GeoCoord;
  description: string;
  historicalNote?: string;
}

export interface HajjDayStage {
  day: 8 | 9 | 10 | 11 | 12 | 13;
  hijriLabel: string;
  title: string;
  location: string;
  tasks: string[];
}
