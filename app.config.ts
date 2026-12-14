import type { ExpoConfig, ConfigContext } from 'expo/config';
import admobProduction from './admob.production.json';

/**
 * Ads mode: UMRAH_ADS=production → real AdMob IDs from admob.production.json (store build).
 * Anything else → Google's official test IDs (this v9.0.0 test APK, emulator/device QA).
 * A production build fails here, before anything compiles, if a placeholder or a test ID is left.
 */
const ADS_MODE = process.env.UMRAH_ADS === 'production' ? 'production' : 'test';
const TEST_APP_IDS = { android: 'ca-app-pub-3940256099942544~3347511713', ios: 'ca-app-pub-3940256099942544~1458002511' };
// Which platform the production build must have real IDs for. Android-only today (iOS is a later build),
// so the gate validates ANDROID and leaves iOS on the test app id until real iOS IDs exist.
const PROD_PLATFORMS: ReadonlyArray<'android' | 'ios'> =
  (process.env.UMRAH_ADS_PLATFORMS?.split(',').map((p: string) => p.trim()).filter(Boolean) as ('android' | 'ios')[] | undefined) ?? ['android'];

function validatePlatformIds(os: 'android' | 'ios'): void {
  // ISL fix r4: no computed member access (the content-channel scan refuses a non-literal key); same value as admobProduction[os].
  const ids = (os === 'android' ? admobProduction.android : admobProduction.ios) as unknown as Record<string, string>;
  const bad: string[] = [];
  for (const [k, v] of Object.entries(ids)) {
    if (k.startsWith('_')) continue;
    const re = k === 'appId' ? /^ca-app-pub-\d{16}~\d{10}$/ : /^ca-app-pub-\d{16}\/\d{10}$/;
    if (!re.test(v) || v.includes('3940256099942544')) bad.push(`${os}.${k}`);
  }
  if (bad.length) {
    throw new Error(`[umrah] UMRAH_ADS=production but admob.production.json is not filled for required platform(s): ${bad.join(', ')}`);
  }
}

function admobAppIds(): { android: string; ios: string } {
  if (ADS_MODE !== 'production') return TEST_APP_IDS;
  for (const os of PROD_PLATFORMS) validatePlatformIds(os);
  // Only validated platforms use the real appId; any unvalidated platform (e.g. iOS today) keeps a valid-format
  // test app id so the native plugin config stays well-formed without shipping real IDs for that platform.
  const androidOk = PROD_PLATFORMS.includes('android');
  const iosOk = PROD_PLATFORMS.includes('ios');
  return {
    android: androidOk ? admobProduction.android.appId : TEST_APP_IDS.android,
    ios: iosOk ? admobProduction.ios.appId : TEST_APP_IDS.ios,
  };
}

const VERSION = '11.9.2';
const BUILD = 30;

export default ({ config }: ConfigContext): ExpoConfig => {
  const next: ExpoConfig = {
    ...config,
    name: 'Hajj & Umrah Offline Chat',
    slug: 'umrah-tawaf-radar',
    // Native tooling (expo-localization's Gradle anchor, iOS short version) needs a numeric version; a pre-release
    // suffix such as '-interop' is applied to Android versionName by scripts/build-release.sh after prebuild.
    version: VERSION.replace(/-.*$/, ''),
    orientation: 'portrait',
    scheme: process.env.SMARTPATH_FRIENDS_QA === '1' ? 'umrahoffline-qa' : 'umrahoffline',
    userInterfaceStyle: 'automatic',
    icon: './assets/launch-branding/icon.png',
    ios: {
      icon: './assets/launch-branding/icon.png',
      scheme: ['umrah', 'smartpath-invite'],
      bundleIdentifier: 'com.smartpathapps.umrahoffline',
      buildNumber: String(BUILD),
      supportsTablet: false,
      privacyManifests: {
        NSPrivacyAccessedAPITypes: [
          { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryUserDefaults', NSPrivacyAccessedAPITypeReasons: ['CA92.1'] },
          { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryFileTimestamp', NSPrivacyAccessedAPITypeReasons: ['C617.1'] },
          { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategorySystemBootTime', NSPrivacyAccessedAPITypeReasons: ['35F9.1'] },
          { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryDiskSpace', NSPrivacyAccessedAPITypeReasons: ['E174.1'] },
        ],
      },
      infoPlist: {
        ITSAppUsesNonExemptEncryption: false,
        UIBackgroundModes: ['bluetooth-central', 'bluetooth-peripheral', 'audio'],
        NSBonjourServices: ['_umrahmesh._tcp', '_umrahmesh._udp'],
        NSLocalNetworkUsageDescription: 'Connects your phone directly to nearby family phones without internet or a SIM card.',
        NSBluetoothAlwaysUsageDescription: 'Finds your family’s phones nearby for the offline radar and walkie-talkie.',
        NSLocationWhenInUseUsageDescription: 'Shows distance and direction to your group, nearest Haram gate and Qibla while you use the app.',
        NSMotionUsageDescription: 'Uses the barometer and motion sensors for floor changes, fall alerts and Tawaf/Sa’i counting.',
        NSMicrophoneUsageDescription: 'Records your voice only while you hold the talk button, to send it to your group offline.',
        NSCameraUsageDescription: 'Scans your group’s QR code and takes optional photos of where you left things.',
        NSPhotoLibraryUsageDescription: 'Lets you attach a photo of a permit or ticket to your offline notes.',
        NSFaceIDUsageDescription: 'Unlocks your offline permit and ticket notes.',
      },
    },
    android: {
      icon: './assets/launch-branding/icon.png',
      package: process.env.SMARTPATH_FRIENDS_QA === '1' ? 'com.smartpathapps.umrahoffline.qa' : 'com.smartpathapps.umrahoffline',
      versionCode: BUILD,
      // 1.3.0 / 11.8.0: no adb/cloud backup of app files (the encrypted DB key lives in the Keystore and cannot move).
      allowBackup: false,
      intentFilters: [
        { action: 'VIEW', category: ['DEFAULT','BROWSABLE'], data: [{scheme:'umrah',host:'u',pathPrefix:'/'}] },
        { action: 'VIEW', category: ['DEFAULT','BROWSABLE'], data: [{scheme:'smartpath-invite',host:'group',pathPrefix:'/'}] }
      ],
      adaptiveIcon: {
        foregroundImage: './assets/launch-branding/adaptive-foreground.png',
        monochromeImage: './assets/launch-branding/adaptive-monochrome.png',
        backgroundColor: '#031B40',
      },
      permissions: [
        'android.permission.BLUETOOTH_SCAN',
        'android.permission.BLUETOOTH_ADVERTISE',
        'android.permission.BLUETOOTH_CONNECT',
        'android.permission.NEARBY_WIFI_DEVICES',
        'android.permission.ACCESS_FINE_LOCATION',
        'android.permission.ACCESS_COARSE_LOCATION',
        'android.permission.ACCESS_WIFI_STATE',
        'android.permission.CHANGE_WIFI_STATE',
        'android.permission.CHANGE_WIFI_MULTICAST_STATE',
        'android.permission.ACCESS_NETWORK_STATE',
        'android.permission.CHANGE_NETWORK_STATE',
        'android.permission.FOREGROUND_SERVICE',
        'android.permission.FOREGROUND_SERVICE_CONNECTED_DEVICE',
        // §99 step 3, A9 (owner-visible): resume an armed mesh after reboot / app update; never after a force-stop.
        'android.permission.RECEIVE_BOOT_COMPLETED',
        'android.permission.POST_NOTIFICATIONS',
        'android.permission.RECORD_AUDIO',
        'android.permission.CAMERA',
        'android.permission.VIBRATE',
        'android.permission.USE_BIOMETRIC',
      ],
      blockedPermissions: [
        // t411u: Play policy — never request the direct battery-optimisation exemption; we only open the system list.
        'android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
        'android.permission.SEND_SMS',
        'android.permission.READ_SMS',
        'android.permission.RECEIVE_SMS',
        'android.permission.ACCESS_BACKGROUND_LOCATION',
        // expo-sensors ships ACTIVITY_RECOGNITION for Pedometer/DeviceMotion. We only use
        // Magnetometer, Accelerometer and Barometer, so strip it from the merged manifest.
        'android.permission.ACTIVITY_RECOGNITION',
        'android.permission.USE_FINGERPRINT',
        'android.permission.SYSTEM_ALERT_WINDOW',
        'android.permission.READ_EXTERNAL_STORAGE',
        'android.permission.WRITE_EXTERNAL_STORAGE',
      ],
      // Predictive back OFF: on RN 0.88 with it on, the system Back key closed the app from pushed screens (factory QA 2026-11-17).
      predictiveBackGestureEnabled: false,
    },
    plugins: [
      ['expo-sharing', { android: { enabled: true, singleShareMimeTypes: ['image/png','image/jpeg','image/webp','text/plain'] }, ios: { enabled: false } }],
      'expo-router',
      [
        'expo-font',
        {
          // v11.4.1: bundle the OFL Arabic display face natively so Arabic headings render consistently
          // across OEMs/Android versions. Licence: assets/fonts/OFL.txt (SIL OFL 1.1).
          fonts: ['./assets/fonts/Amiri-Regular.ttf', './assets/fonts/Amiri-Bold.ttf'],
        },
      ],
      [
        'expo-splash-screen',
        {
          // Materialized from the supplied helper. The release guard permits only declarative app configuration.
          image: './assets/launch-branding/splash-icon.png',
          backgroundColor: '#031B40',
          imageWidth: 220,
          resizeMode: 'contain',
          enableFullScreenImage_legacy: false,
          dark: { image: './assets/launch-branding/splash-icon.png', backgroundColor: '#031B40' },
        },
      ],
      './plugins/signing/withReleaseSigning',
      // 1.3.0 / 11.8.0: SQLCipher build of expo-sqlite (encrypted message DB, see src/store/secureKv.ts).
      ['expo-sqlite', { useSQLCipher: true }],
      'expo-sensors',
      'expo-secure-store',
      ['expo-local-authentication', { faceIDPermission: 'Unlocks your offline permit and ticket notes.' }],
      ['expo-location', { isAndroidBackgroundLocationEnabled: false, isIosBackgroundLocationEnabled: false }],
      // v10: never pass `false` for camera/microphone to these plugins — Expo turns `false` into a manifest
      // tools:node="remove", which silently stripped CAMERA and RECORD_AUDIO from the v9 APK (root cause of
      // "Camera not enabled" and "no voice"). Strings keep the permission; recordAudioAndroid:false only means
      // expo-camera itself does not add it (expo-audio does).
      ['expo-camera', { cameraPermission: 'Scans your group’s QR code and takes optional photos of where you left things.', recordAudioAndroid: false, barcodeScannerEnabled: true }],
      ['expo-audio', { microphonePermission: 'Records your voice only while you hold the talk button, to send it to your group offline.', recordAudioAndroid: true, enableBackgroundPlayback: false }],
      ['expo-image-picker', { photosPermission: 'Lets you pick a profile photo, or a photo to send to your group offline.', cameraPermission: 'Takes your profile photo, or a photo to send to your group offline.' }],
      // v10.2 local notifications for incoming messages / voice / SOS (no push server, no Firebase).
      ['expo-notifications', { color: '#E5B95C' }],
      // v10.2 on-device captions for voice messages (only where the phone has an offline speech pack).
      ['expo-speech-recognition', { microphonePermission: 'Records your voice only while you hold the talk button, to send it to your group offline.', speechRecognitionPermission: 'Turns your voice message into a short text caption on this phone, so elderly family can read it.', androidSpeechServicePackages: ['com.google.android.googlequicksearchbox', 'com.google.android.as'] }],
      '@maplibre/maplibre-react-native',
      [
        'expo-build-properties',
        {
          android: {
            // Expo SDK 58 libraries require compiling against API 37; behaviour targets API 36.
            compileSdkVersion: 37,
            targetSdkVersion: 36,
            minSdkVersion: 26,
            ndkVersion: '28.2.13676358',
            enableMinifyInReleaseBuilds: true,
            enableShrinkResourcesInReleaseBuilds: true,
            packagingOptions: { jniLibs: { useLegacyPackaging: false } },
            extraProguardRules: [
              '-keep class com.google.android.gms.ads.** { *; }',
              '-keep class com.google.android.ump.** { *; }',
              '-keep class io.invertase.googlemobileads.** { *; }',
              // Play Billing via react-native-iap 17 (Nitro + OpenIAP).
              '-keep class com.android.billingclient.** { *; }',
              '-keep class com.margelo.nitro.** { *; }',
              
              '-keep class dev.hyo.** { *; }',
              '-keep class com.shopify.reactnative.skia.** { *; }',
              '-keep class com.swmansion.reanimated.** { *; }',
              '-keep class com.swmansion.worklets.** { *; }',
              '-keep class com.swmansion.gesturehandler.** { *; }',
              '-keep class com.facebook.react.turbomodule.** { *; }',
              '-keep class com.facebook.jni.** { *; }',
              '-keep class expo.modules.** { *; }',
              '-keep class org.maplibre.** { *; }',
              '-keep class org.maplibre.reactnative.** { *; }',
              '-keep class com.smartpathapps.umrahp2p.** { *; }',
              '-keep class com.google.android.gms.nearby.** { *; }',
              '-keepclasseswithmembernames class * { native <methods>; }',
              // v11.5.0 / v1.1.0 hardening: strip verbose/debug/info logcat calls from release code (warn/error stay).
              '-assumenosideeffects class android.util.Log { public static int v(...); public static int d(...); public static int i(...); }',
              '-keepclassmembers class * { @androidx.annotation.Keep *; }',
              // AndroidX Room / WorkManager / Startup reflective constructors (Play Services Ads, expo modules).
              '-keep class * extends androidx.room.RoomDatabase { <init>(); }',
              '-keep class androidx.work.impl.WorkDatabase_Impl { *; }',
              '-keep class * extends androidx.work.ListenableWorker { public <init>(android.content.Context, androidx.work.WorkerParameters); }',
              '-keep class * implements androidx.startup.Initializer { <init>(); }',
              '-dontwarn com.google.android.gms.**',
              '-dontwarn org.maplibre.**',
            ].join('\n'),
          },
          ios: { deploymentTarget: '16.4', useFrameworks: 'static' },
        },
      ],
      [
        'react-native-google-mobile-ads',
        {
          androidAppId: admobAppIds().android,
          iosAppId: admobAppIds().ios,
          delayAppMeasurementInit: true,
          userTrackingUsageDescription: 'This identifier will be used to deliver personalized ads to you.',
        },
      ],
      ['expo-tracking-transparency', { userTrackingPermission: 'This identifier will be used to deliver personalized ads to you.' }],
      [
        'expo-localization',
        {
          // I18nManager synchronizes with the saved app language after hydration.
          supportsRTL: true,
          forcesRTL: false,
          supportedLocales: ['en', 'ar', 'ur', 'fa', 'ps', 'sd', 'id', 'ms', 'bn', 'tr', 'fr', 'de', 'es', 'ru', 'uz', 'ha', 'sw', 'zh', 'hi', 'ta', 'ml', 'az', 'kk', 'sq', 'bs', 'so'],
        },
      ],
      './plugins/withAndroid16KbAlignment',
      './plugins/withStoreReviewHardening',
      // QA only: cleartext to a local bridge when EXPO_PUBLIC_SMARTPATH_BRIDGE=device-qa (inert Gradle block otherwise).
      './plugins/withQaBridgeCleartext',
    ],
    experiments: { typedRoutes: true },
    extra: {
      eas: { projectId: 'REPLACE_WITH_EAS_PROJECT_ID' },
      appVersion: VERSION,
      adsMode: ADS_MODE,
      umpDebugEea: ADS_MODE !== 'production' && process.env.UMRAH_UMP_DEBUG === 'eea',
      packCdnBaseUrl: '',
      storeShareUrl: 'https://play.google.com/store/apps/details?id=com.smartpathapps.umrahoffline',
      meshBridgeUrl: process.env.UMRAH_MESH_BRIDGE_URL || 'https://umrah-mesh-bridge.smartpathapps.workers.dev',
      meshBridgeKey: process.env.UMRAH_MESH_BRIDGE_KEY || '',
      meshBridgeTier: 'free',
      // ISL-OD-1: 'release' unless HAJJ_CONTENT_CHANNEL=internal-review (labelled internal review build).
      contentChannel: process.env.HAJJ_CONTENT_CHANNEL === 'internal-review' ? 'internal-review' : 'release',
    },
  };

  // Top-level splash is still read by Expo prebuild; SDK 58 types only list it under web.
  (next as ExpoConfig & { splash?: object }).splash = {
    image: './assets/launch-branding/splash-icon.png',
    backgroundColor: '#031B40',
    resizeMode: 'contain',
  };
  return next;
};
