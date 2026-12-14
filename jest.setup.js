jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
// Native Expo modules are not available in Jest (pure-logic tests only).
// Gate M2: Jest models a phone whose SQLCipher store works (message stores are encrypted-only, owner decision D1).
// Rows live per database key, so a restarted phone that reads the same Keystore slot sees its own rows, and two phones
// never share them. Tests of the failure path inject their own opener (secureKv.__setSecureDbOpener).
jest.mock('expo-sqlite', () => ({
  // P0-A / A2: secureKv checks this directory for an older encrypted database before it ever creates a new key.
  defaultDatabaseDirectory: '/data/user/0/app/files/SQLite',
  openDatabaseAsync: jest.fn(async () => {
    const all = (globalThis.__jestSqlCipherRows ??= new Map());
    let rows = null;
    return {
      execAsync: async (sql) => {
        const m = /PRAGMA key = "x'([0-9a-f]+)'"/.exec(sql);
        if (m) rows = all.get(m[1]) ?? all.set(m[1], new Map()).get(m[1]);
      },
      runAsync: async (sql, ...p) => {
        if (!rows) throw new Error('file is not a database');
        if (sql.startsWith('INSERT OR REPLACE INTO kv')) rows.set(String(p[0]), String(p[1]));
        else if (sql.startsWith('DELETE FROM kv')) rows.delete(String(p[0]));
      },
      getFirstAsync: async (sql, ...p) => {
        if (!rows) throw new Error('file is not a database');
        if (sql.includes('cipher_version')) return { cipher_version: 'jest-sqlcipher' };
        if (sql.includes('sqlite_master')) return { n: rows.size };
        if (sql.startsWith('SELECT v FROM kv')) return rows.has(String(p[0])) ? { v: rows.get(String(p[0])) } : null;
        return null;
      },
    };
  }),
}));
jest.mock('expo-sqlite/kv-store', () => ({ __esModule: true, default: { getItemSync: () => null, setItemSync: () => {}, getItem: async () => null, setItem: async () => {} } }));
jest.mock('expo-file-system/legacy', () => ({ documentDirectory: 'file:///docs/', cacheDirectory: 'file:///cache/', getInfoAsync: jest.fn(async () => ({ exists: false })), writeAsStringAsync: jest.fn(), makeDirectoryAsync: jest.fn(), copyAsync: jest.fn(), deleteAsync: jest.fn(), createDownloadResumable: jest.fn() }));
jest.mock('expo-sensors', () => ({ Accelerometer: { setUpdateInterval: jest.fn(), addListener: jest.fn(() => ({ remove: jest.fn() })) }, Barometer: { isAvailableAsync: jest.fn(async () => false), setUpdateInterval: jest.fn(), addListener: jest.fn(() => ({ remove: jest.fn() })) }, Magnetometer: { setUpdateInterval: jest.fn(), addListener: jest.fn(() => ({ remove: jest.fn() })) }, DeviceMotion: { setUpdateInterval: jest.fn(), addListener: jest.fn(() => ({ remove: jest.fn() })) }, Pedometer: { watchStepCount: jest.fn(() => ({ remove: jest.fn() })) } }));
jest.mock('@modules/umrah-p2p-bridge', () => ({ UmrahP2PBridge: { isAvailable: () => false } }), { virtual: true });
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(), notificationAsync: jest.fn(), impactAsync: jest.fn(), NotificationFeedbackType: {}, ImpactFeedbackStyle: {} }));

// v10: expo-audio ships ESM only; the engine's pure helpers are what we unit-test.
jest.mock('expo-audio', () => ({
  AudioModule: { AudioStream: undefined },
  createAudioPlayer: jest.fn(() => ({ play: jest.fn(), pause: jest.fn(), remove: jest.fn(), addListener: jest.fn(() => ({ remove: jest.fn() })) })),
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: false })),
  setAudioModeAsync: jest.fn(async () => undefined),
}));

jest.mock('react-native', () => ({
  Platform: { OS: 'android', select: (o) => (o && o.android) || (o && o.default) },
  StyleSheet: { create: (st) => st, absoluteFill: {} },
  Dimensions: { get: () => ({ width: 360, height: 800, scale: 2, fontScale: 1 }) },
  PixelRatio: { get: () => 2, getFontScale: () => 1, roundToNearestPixel: (n) => n },
  I18nManager: { isRTL: false, allowRTL: jest.fn(), forceRTL: jest.fn() },
  Alert: { alert: jest.fn() },
  Vibration: { vibrate: jest.fn() },
  AccessibilityInfo: { isReduceMotionEnabled: jest.fn(async () => false), addEventListener: jest.fn(() => ({ remove: jest.fn() })) },
  AppState: { currentState: 'active', addEventListener: jest.fn(() => ({ remove: jest.fn() })) },
  Linking: { openURL: jest.fn(), getInitialURL: jest.fn(async () => null), addEventListener: jest.fn(() => ({ remove: jest.fn() })) },
}), { virtual: false });
jest.mock('expo-notifications', () => ({
  scheduleNotificationAsync: jest.fn(),
  cancelScheduledNotificationAsync: jest.fn(),
  cancelAllScheduledNotificationsAsync: jest.fn(),
  getAllScheduledNotificationsAsync: jest.fn(async () => []),
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(),
  getPermissionsAsync: jest.fn(async () => ({ status: 'granted', granted: true })),
  requestPermissionsAsync: jest.fn(async () => ({ status: 'granted', granted: true })),
  AndroidImportance: { HIGH: 4, DEFAULT: 3 },
  SchedulableTriggerInputTypes: { DAILY: 'daily' },
}));
jest.mock('expo-secure-store', () => {
  // Gate M2: only the encrypted-database key slot is remembered (per module instance, i.e. per simulated phone), so
  // that phone's SQLCipher store opens; every other slot keeps the historical "nothing stored" behaviour.
  const kept = new Map();
  // P0-A / A4: the profile seed and the X25519 key are remembered too (a new identity key is used only after it reads
  // back, so a phone whose Keystore keeps nothing has no identity at all).
  // A4 r3: the Keystore probe slot too (an identity is generated only after the Keystore stores and reads back a probe).
  // A5 fix r2: the roster signer slot too (a new roster signer is used only after it reads back).
  const remembered = (key) => key === 'smartpath_secure_db_key_v1' || key === 'umrah_identity_ed25519_v10_2' || key === 'umrah_dm_x25519_v10_2' || key === 'smartpath_identity_keystore_probe_v1' || key === 'umrah_roster_ed25519_v11_2';
  return {
    setItemAsync: jest.fn(async (key, value) => { if (remembered(key)) kept.set(key, value); }),
    getItemAsync: jest.fn(async (key) => (remembered(key) ? kept.get(key) ?? null : null)),
    deleteItemAsync: jest.fn(async (key) => { kept.delete(key); }),
    AFTER_FIRST_UNLOCK: 1,
  };
});
jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  getCurrentPositionAsync: jest.fn(async () => ({ coords: { latitude: 21.4225, longitude: 39.8262, accuracy: 8 } })),
  Accuracy: { BestForNavigation: 6, Balanced: 3 },
}));

jest.mock('expo-crypto', () => ({
  // v11.2.0: real CSPRNG bytes (all-zero bytes made every generated roster key identical).
  getRandomBytes: jest.fn((n) => new Uint8Array(require('crypto').randomBytes(n))),
  getRandomBytesAsync: jest.fn(async (n) => new Uint8Array(require('crypto').randomBytes(n))),
  digestStringAsync: jest.fn(async () => 'abc'),
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
  useLocalSearchParams: () => ({}),
  useFocusEffect: jest.fn(),
  Stack: { Screen: 'Screen' },
  Tabs: { Screen: 'Screen' },
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: 'SafeAreaView',
  SafeAreaProvider: 'SafeAreaProvider',
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('react-native-reanimated', () => ({ Easing: { bezier: jest.fn(() => jest.fn()), linear: jest.fn(), in: jest.fn(), out: jest.fn(), inOut: jest.fn() }, withSpring: jest.fn(), withTiming: jest.fn(), useSharedValue: jest.fn(), useAnimatedStyle: jest.fn() }));
