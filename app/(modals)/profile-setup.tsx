import { PrivateProfileFields } from '@/features/profile/PrivateProfileFields';
import { ld } from '@/theme/lightAware';
import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Alert,
  Switch,
  Linking,
  Share,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { KeyboardSafeView } from '@/components/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@/components/ui/Icon';
import { QrPlate } from '@/features/qr/QrPlate';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { useMeshStore } from '@/store/useMeshStore';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { ALL_SUPPORTED_LANGUAGES, isRtlLanguage, t } from '@/i18n/translations';
import { LANGUAGE_NATIVE_NAMES } from '@/i18n/languageNames';
import type { GeoCoord, PilgrimProfile, PilgrimRole, ProfilePlace } from '@/types';
import { isValidE164, normalizePhone } from '@/engines/PhoneCall';

function toLegacyRole(r: PilgrimRole): PilgrimProfile['role'] {
  if (r === 'elderly') return 'elderly';
  if (r === 'group_leader' || r === 'family_head' || r === 'mutawwif') return 'leader';
  return 'member';
}

import { closeUtilityFlow } from '@/ads';
import { Avatar } from '@/components/chat/Avatar';
import { PlaceMapPickerModal } from '@/components/PlaceMapPickerModal';
import { useAvatarStore } from '@/store/useAvatarStore';
import { pickPhoto, makeAvatar, type PhotoSource } from '@/engines/ImageTools';
import { avatarHash } from '@/mesh/ChatModel';
import { mediaStore } from '@/engines/MediaStore';
import {
  migrateRole,
  profileIdentity,
  VALID_PILGRIM_ROLES,
} from '@/engines/ProfileIdentity';
import { directKeys } from '@/engines/DirectKeys';
import { HOTEL_FIELD_MAX } from '@/engines/hotelFieldLimits';
import {
  computeGroupHotelPatchFromPlace,
  fetchOneShotProfileLocation,
  formatCoordLabel,
  formatFixTime,
  isLowGpsAccuracy,
  parseManualLatLng,
} from '@/engines/ProfileLocation';
import { PlatinumExtras as X } from '@/theme/platinumTokens';

export default function ProfileSetupModal() {
  const { profile, updateProfile, language, setLanguage, setElderlyMode } = useAppStore();
  const { group, updateHotel } = useMeshStore();
  const tr = t(language);
  const rtl = isRtlLanguage(language);

  const [displayName, setDisplayName] = useState(profile.displayName);
  const [ageStr, setAgeStr] = useState(profile.age ? String(profile.age) : '');
  const [role, setRole] = useState<PilgrimRole>(migrateRole(profile.role));
  const [bloodType, setBloodType] = useState(profile.bloodType);
  const [medicalNotes, setMedicalNotes] = useState(profile.medicalNotes);
  const [emergencyPhone, setEmergencyPhone] = useState(profile.emergencyPhone);
  // v11.2.0 calling: optional own number, shared with the encrypted group only when opted in.
  const [myPhone, setMyPhone] = useState(profile.phone ?? '');
  const [sharePhone, setSharePhone] = useState(profile.sharePhone === true);
  const [shareMedical, setShareMedical] = useState(profile.shareMedical === true);
  const myPhoneNorm = normalizePhone(myPhone);
  const myPhoneBad = myPhone.trim().length > 0 && !isValidE164(myPhoneNorm);

  // Personal place state (initialized from profile.place, falling back to group.hotel text if blank)
  const initialPlace = profile.place;
  const [placeName, setPlaceName] = useState(initialPlace?.name ?? group?.hotel.name ?? '');
  const [placeNameAr, setPlaceNameAr] = useState(
    initialPlace?.nameAr ?? group?.hotel.addressArabic ?? ''
  );
  const [placeRoom, setPlaceRoom] = useState(initialPlace?.room ?? group?.hotel.roomNumber ?? '');
  const [placeCoord, setPlaceCoord] = useState<GeoCoord | null>(initialPlace?.coord ?? null);
  const [accuracyMeters, setAccuracyMeters] = useState<number | null>(
    initialPlace?.accuracyMeters ?? null
  );
  const [coordUpdatedAtMs, setCoordUpdatedAtMs] = useState<number | null>(
    initialPlace?.updatedAtMs ?? null
  );
  const [shareWithGroup, setShareWithGroup] = useState<boolean>(
    initialPlace?.shareWithGroup ?? false
  );

  // Manual lat/lng edit controls
  const [editingCoords, setEditingCoords] = useState(false);
  const [manualLat, setManualLat] = useState(
    initialPlace?.coord ? String(initialPlace.coord.lat) : ''
  );
  const [manualLng, setManualLng] = useState(
    initialPlace?.coord ? String(initialPlace.coord.lng) : ''
  );
  const [gpsBusy, setGpsBusy] = useState(false);
  const [gpsStatusMsg, setGpsStatusMsg] = useState<string | null>(null);
  const [gpsPermissionDenied, setGpsPermissionDenied] = useState(false);
  const [mapPickerOpen, setMapPickerOpen] = useState(false);

  // Identity & QR
  const [userId, setUserId] = useState(profile.userId ?? '');
  const [edPubHex, setEdPubHex] = useState(profile.ed25519PublicKeyHex ?? '');
  const [x25519Pub, setX25519Pub] = useState<string | null>(null);
  const qrParam = useLocalSearchParams<{ showQr?: string }>();
  const [showQrModal, setShowQrModal] = useState(qrParam.showQr === '1');

  useEffect(() => {
    let active = true;
    void (async () => {
      // B3.4 task A: the identity fails closed when the secure store cannot be read; the screen then shows none.
      let idInfo: { publicKeyHex: string; userId: string } | null = null;
      try {
        idInfo = await profileIdentity.ensure();
      } catch {
        idInfo = null;
      }
      await directKeys.ensure();
      if (!active || !idInfo) return;
      setUserId(idInfo.userId);
      setEdPubHex(idInfo.publicKeyHex);
      setX25519Pub(directKeys.publicKey());
      if (
        profile.ed25519PublicKeyHex !== idInfo.publicKeyHex ||
        profile.userId !== idInfo.userId
      ) {
        updateProfile({
          ed25519PublicKeyHex: idInfo.publicKeyHex,
          userId: idInfo.userId,
        });
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const draftProfile: PilgrimProfile = useMemo(() => {
    const placeObj: ProfilePlace = {
      name: placeName.trim(),
      nameAr: placeNameAr.trim(),
      room: placeRoom.trim(),
      coord: placeCoord,
      accuracyMeters,
      updatedAtMs: coordUpdatedAtMs,
      shareWithGroup,
    };
    return {
      ...profile,
      displayName: displayName.trim(),
      age: parseInt(ageStr, 10) || 0,
      role: toLegacyRole(role),
      profileRole: role,
      bloodType: bloodType.trim(),
      medicalNotes: medicalNotes.trim(),
      emergencyPhone: emergencyPhone.trim(),
      phone: isValidE164(myPhoneNorm) ? myPhoneNorm : undefined,
      sharePhone: sharePhone && isValidE164(myPhoneNorm),
      shareMedical,
      ed25519PublicKeyHex: edPubHex,
      userId,
      place: placeObj,
    };
  }, [
    profile,
    displayName,
    ageStr,
    role,
    bloodType,
    medicalNotes,
    emergencyPhone,
    myPhoneNorm,
    sharePhone,
    shareMedical,
    edPubHex,
    userId,
    placeName,
    placeNameAr,
    placeRoom,
    placeCoord,
    accuracyMeters,
    coordUpdatedAtMs,
    shareWithGroup,
  ]);

  const myQrUri = useMemo(() => {
    if (!edPubHex) return null;
    return profileIdentity.buildMyProfileQr({ ...draftProfile, place: undefined }, x25519Pub);
  }, [draftProfile, edPubHex, x25519Pub]);

  const hasPhoto = useAvatarStore((s) => !!s.mine);

  const choosePhoto = async (source: PhotoSource) => {
    const picked = await pickPhoto(source, true);
    if (!picked) return;
    const av = await makeAvatar(picked);
    if (!av) {
      Alert.alert(tr.profilePhotoLabel, tr.profilePhotoErr);
      return;
    }
    const h = avatarHash(av.b64);
    const uri = (await mediaStore.saveBinary(`me-avatar-${h}`, 'jpg', av.b64)) ?? av.uri;
    useAvatarStore.getState().setMine({ h, uri, b64: av.b64 });
    void p2pMeshController.onMyAvatarChanged();
  };

  const removePhoto = () => {
    useAvatarStore.getState().setMine(null);
    void p2pMeshController.onMyAvatarChanged();
  };

  const handleUseCurrentLocation = async () => {
    setGpsBusy(true);
    setGpsStatusMsg(null);
    setGpsPermissionDenied(false);
    const res = await fetchOneShotProfileLocation(12000);
    setGpsBusy(false);

    if (res.permissionDenied) {
      setGpsPermissionDenied(true);
      setGpsStatusMsg(tr.profileGpsDeniedBody);
      return;
    }
    if (!res.ok || !res.coord) {
      setGpsStatusMsg(res.error ?? tr.profileGpsFailed);
      return;
    }

    setPlaceCoord(res.coord);
    setManualLat(String(res.coord.lat));
    setManualLng(String(res.coord.lng));
    setAccuracyMeters(res.accuracyMeters ?? null);
    setCoordUpdatedAtMs(res.updatedAtMs ?? Date.now());
    setGpsStatusMsg(null);
  };

  const applyManualCoords = () => {
    const parsed = parseManualLatLng(manualLat, manualLng);
    if (!parsed.valid || !parsed.coord) {
      Alert.alert(tr.profileMyPlaceTitle, parsed.error ?? tr.profileCoordInvalid);
      return;
    }
    setPlaceCoord(parsed.coord);
    setAccuracyMeters(null);
    setCoordUpdatedAtMs(Date.now());
    setEditingCoords(false);
  };

  const roleLabel = (r: PilgrimRole): string => {
    switch (r) {
      case 'pilgrim':
        return tr.profileRolePilgrim;
      case 'group_leader':
        return tr.profileRoleGroupLeader;
      case 'family_head':
        return tr.profileRoleFamilyHead;
      case 'mutawwif':
        return tr.profileRoleMutawwif;
      case 'elderly':
        return tr.profileRoleElderly;
    }
  };

  const shareMyQr = async () => {
    if (!myQrUri) return;
    try {
      await Share.share({
        message: `${displayName || 'Pilgrim'} (${userId})\n${myQrUri}`,
      });
    } catch {}
  };

  const saveAll = () => {
    if (myPhoneBad) {
      Alert.alert(tr.myPhoneLabel, tr.myPhoneInvalid);
      return;
    }
    const parsedAge = parseInt(ageStr, 10) || 0;
    const savedPlace: ProfilePlace = {
      name: placeName.trim(),
      nameAr: placeNameAr.trim(),
      room: placeRoom.trim(),
      coord: placeCoord,
      accuracyMeters,
      updatedAtMs: coordUpdatedAtMs,
      shareWithGroup,
    };

    const nextProfile: PilgrimProfile = {
      ...profile,
      displayName: displayName.trim(),
      age: parsedAge,
      role: toLegacyRole(role),
      profileRole: role,
      bloodType: bloodType.trim(),
      medicalNotes: medicalNotes.trim(),
      emergencyPhone: emergencyPhone.trim(),
      phone: isValidE164(myPhoneNorm) ? myPhoneNorm : undefined,
      sharePhone: sharePhone && isValidE164(myPhoneNorm),
      shareMedical,
      ed25519PublicKeyHex: edPubHex,
      userId,
      place: savedPlace,
    };

    updateProfile(nextProfile);

    // Sync group hotel: only copy exact GPS coordinate when shareWithGroup is enabled.
    const hotelPatch = computeGroupHotelPatchFromPlace(savedPlace, emergencyPhone.trim());
    updateHotel(hotelPatch);

    p2pMeshController.syncContext(useMeshStore.getState().group, nextProfile);

    if (role === 'elderly' || parsedAge >= 60) {
      Alert.alert(tr.profileElderlyPromptTitle, tr.profileElderlyPromptBody, [
        {
          text: tr.profileElderlyNotNow,
          style: 'cancel',
          onPress: () => {
            router.back();
            closeUtilityFlow();
          },
        },
        {
          text: tr.profileElderlyEnable,
          onPress: () => {
            setElderlyMode(true);
            router.back();
            closeUtilityFlow();
          },
        },
      ]);
      return;
    }

    Alert.alert(tr.profileSavedTitle, tr.profileSavedBody);
    router.back();
    closeUtilityFlow();
  };

  const lowAccuracy = isLowGpsAccuracy(accuracyMeters);

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardSafeView bottomInsetApplied>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <PrivateProfileFields />
        {/* Header */}
        <View style={[styles.row, rtl && styles.rtlRow]}>
          <Text style={styles.title}>{tr.profileScreenTitle}</Text>
          <TouchableOpacity
            onPress={() => {
              router.back();
              closeUtilityFlow();
            }}
            style={styles.closeBtn}
            accessibilityRole="button"
            accessibilityLabel={tr.profileClose}
          >
            <Text style={styles.close}>{tr.profileClose}</Text>
          </TouchableOpacity>
        </View>

        {/* Identity Card: Photo + Short User ID + My QR + Friends shortcut */}
        <View style={styles.card}>
          <View style={[styles.photoRow, rtl && styles.rtlRow]}>
            <Avatar
              memberId={profile.memberId}
              name={displayName || profile.displayName || tr.meFallback}
              size={84}
            />
            <View style={{ flex: 1, gap: 6 }}>
              <Text style={styles.idBadgeLabel}>{tr.profileYourIdLabel}</Text>
              <Text style={styles.userIdLarge} selectable>
                {userId || 'HUR-••••'}
              </Text>
              <View style={[styles.actionRowWrap, rtl && styles.rtlRow]}>
                <TouchableOpacity
                  style={styles.pillBtn}
                  onPress={() => void choosePhoto('camera')}
                  accessibilityRole="button"
                  accessibilityLabel={tr.profileCamera}
                >
                  <Ionicons name="camera-outline" size={16} color={PlatinumTheme.colors.textStrong} />
                  <Text style={styles.pillTxt}>{tr.profileCamera}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.pillBtn}
                  onPress={() => void choosePhoto('library')}
                  accessibilityRole="button"
                  accessibilityLabel={tr.profileGallery}
                >
                  <Ionicons name="images-outline" size={16} color={PlatinumTheme.colors.textStrong} />
                  <Text style={styles.pillTxt}>{tr.profileGallery}</Text>
                </TouchableOpacity>
                {hasPhoto ? (
                  <TouchableOpacity
                    style={styles.pillBtn}
                    onPress={removePhoto}
                    accessibilityRole="button"
                    accessibilityLabel={tr.profileRemovePhoto}
                  >
                    <Text style={styles.pillTxt}>{tr.profileRemovePhoto}</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>
          </View>

          <View style={[styles.qrActionRow, rtl && styles.rtlRow]}>
            <TouchableOpacity
              style={[styles.secondaryBtn, { flex: 1 }]}
              onPress={() => setShowQrModal((v) => !v)}
              accessibilityRole="button"
              accessibilityLabel={tr.profileMyQrBtn}
              accessibilityState={{ expanded: showQrModal }}
            >
              <Ionicons name="qr-code-outline" size={20} color={PlatinumTheme.colors.inkOnGold} />
              <Text style={styles.secondaryBtnTxt}>
                {showQrModal ? tr.profileHideQrBtn : tr.profileMyQrBtn}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.outlineBtn, { flex: 1 }]}
              onPress={() => router.push('/(modals)/friends')}
              accessibilityRole="button"
              accessibilityLabel={tr.friendsTitle}
            >
              <Ionicons name="people-outline" size={20} color={PlatinumTheme.colors.gold} />
              <Text style={styles.outlineBtnTxt}>{tr.friendsTitle}</Text>
            </TouchableOpacity>
          </View>

          {showQrModal ? (
            <View style={styles.qrBox} testID="profile-my-qr-box">
              <QrPlate value={myQrUri} size={180} testID="profile-my-qr-code" />
              <Text style={styles.qrName}>{displayName || `Pilgrim #${profile.memberId}`}</Text>
              <Text style={styles.qrSub}>
                {userId} • {roleLabel(role)}
              </Text>
              <Text style={styles.qrHint}>{tr.profileQrScanHint}</Text>
              <TouchableOpacity
                style={styles.pillBtn}
                onPress={() => void shareMyQr()}
                accessibilityRole="button"
                accessibilityLabel={tr.profileShareQrBtn}
                disabled={!myQrUri}
              >
                <Ionicons name="share-outline" size={16} color={PlatinumTheme.colors.textStrong} />
                <Text style={styles.pillTxt}>{tr.profileShareQrBtn}</Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </View>

        {/* Name, Age, Role */}
        <View style={styles.card}>
          <Text style={styles.sectionHeader}>{tr.profileIdentitySection}</Text>

          <View style={[styles.splitRow, rtl && styles.rtlRow]}>
            <View style={{ flex: 2 }}>
              <Text style={styles.label}>{tr.profileFullName}</Text>
              <TextInput
                style={[styles.input, rtl && styles.rtlInput]}
                value={displayName}
                onChangeText={setDisplayName}
                placeholder={tr.profileFullNamePlaceholder}
                placeholderTextColor={PlatinumTheme.colors.textMuted}
                accessibilityLabel={tr.profileFullName}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>{tr.profileAge}</Text>
              <TextInput
                style={styles.input}
                value={ageStr}
                onChangeText={setAgeStr}
                keyboardType="number-pad"
                placeholder="35"
                placeholderTextColor={PlatinumTheme.colors.textMuted}
                accessibilityLabel={tr.profileAge}
              />
            </View>
          </View>

          <Text style={styles.label}>{tr.myPhoneLabel}</Text>
          <TextInput
            style={[styles.input, myPhoneBad && { borderColor: X.dangerText }]}
            value={myPhone}
            onChangeText={setMyPhone}
            keyboardType="phone-pad"
            autoComplete="tel"
            textContentType="telephoneNumber"
            placeholder="+966 5X XXX XXXX"
            placeholderTextColor={PlatinumTheme.colors.textMuted}
            accessibilityLabel={tr.myPhoneLabel}
          />
          {myPhoneBad ? <Text style={[styles.helperTxt, { color: X.dangerText }]}>{tr.myPhoneInvalid}</Text> : null}
          <View style={[styles.splitRow, rtl && styles.rtlRow, { alignItems: 'center', minHeight: 48 }]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>{tr.sharePhoneLabel}</Text>
              <Text style={styles.helperTxt}>{tr.sharePhoneHint}</Text>
            </View>
            <Switch
              value={sharePhone}
              onValueChange={setSharePhone}
              disabled={!isValidE164(myPhoneNorm)}
              accessibilityLabel={tr.sharePhoneLabel}
            />
          </View>

          <Text style={styles.label}>{tr.profileRoleLabel}</Text>
          <View style={[styles.roleGrid, rtl && styles.rtlRow]}>
            {VALID_PILGRIM_ROLES.map((r) => {
              const active = role === r;
              return (
                <TouchableOpacity
                  key={r}
                  style={[styles.roleChip, active && styles.chipActive]}
                  onPress={() => setRole(r)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={roleLabel(r)}
                >
                  <Text style={[styles.chipTxt, active && styles.chipActiveTxt]}>
                    {roleLabel(r)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* My Place & Offline GPS Location */}
        <View style={styles.card}>
          <Text style={styles.sectionHeader}>{tr.profileMyPlaceTitle}</Text>
          <Text style={styles.helperTxt}>{tr.profileMyPlaceHint}</Text>

          <Text style={styles.label}>{tr.profilePlaceNameLabel}</Text>
          <TextInput
            style={[styles.input, rtl && styles.rtlInput]}
            value={placeName}
            maxLength={HOTEL_FIELD_MAX.name}
            onChangeText={setPlaceName}
            placeholder={tr.profilePlaceNamePlaceholder}
            placeholderTextColor={PlatinumTheme.colors.textMuted}
            accessibilityLabel={tr.profilePlaceNameLabel}
          />

          <Text style={styles.label}>{tr.profilePlaceArLabel}</Text>
          <TextInput
            style={[styles.input, { textAlign: 'right' }]}
            value={placeNameAr}
            maxLength={HOTEL_FIELD_MAX.text}
            onChangeText={setPlaceNameAr}
            placeholder="فندق الصفوة — برج الغفران"
            placeholderTextColor={PlatinumTheme.colors.textMuted}
            accessibilityLabel={tr.profilePlaceArLabel}
          />

          <Text style={styles.label}>{tr.profilePlaceRoomLabel}</Text>
          <TextInput
            style={[styles.input, rtl && styles.rtlInput]}
            value={placeRoom}
            maxLength={HOTEL_FIELD_MAX.room}
            onChangeText={setPlaceRoom}
            placeholder="1204"
            placeholderTextColor={PlatinumTheme.colors.textMuted}
            accessibilityLabel={tr.profilePlaceRoomLabel}
          />

          {/* One-shot Offline GPS Button */}
          <TouchableOpacity
            style={styles.gpsBtn}
            onPress={() => void handleUseCurrentLocation()}
            disabled={gpsBusy}
            accessibilityRole="button"
            accessibilityLabel={tr.profileUseCurrentLocation}
            accessibilityState={{ busy: gpsBusy }}
          >
            <Ionicons name="locate" size={20} color={PlatinumTheme.colors.inkOnGold} />
            <Text style={styles.gpsBtnTxt}>
              {gpsBusy
                ? tr.profileFetchingLocation
                : placeCoord
                  ? tr.profileUpdateLocationNow
                  : tr.profileUseCurrentLocation}
            </Text>
          </TouchableOpacity>

          {/* Pick on Offline Map / Haram Landmarks */}
          <TouchableOpacity
            style={styles.outlineBtn}
            onPress={() => setMapPickerOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={tr.pickOnMapBtn}
          >
            <Ionicons name="map-outline" size={20} color={PlatinumTheme.colors.gold} />
            <Text style={styles.outlineBtnTxt}>{tr.pickOnMapBtn}</Text>
          </TouchableOpacity>

          {gpsPermissionDenied ? (
            <View style={styles.warnBox}>
              <Text style={styles.warnTxt}>{tr.profileGpsDeniedBody}</Text>
              <TouchableOpacity
                style={styles.pillBtn}
                onPress={() => void Linking.openSettings()}
                accessibilityRole="button"
                accessibilityLabel={tr.profileOpenSettings}
              >
                <Text style={styles.pillTxt}>{tr.profileOpenSettings}</Text>
              </TouchableOpacity>
            </View>
          ) : gpsStatusMsg ? (
            <View style={styles.warnBox}>
              <Text style={styles.warnTxt}>{gpsStatusMsg}</Text>
            </View>
          ) : null}

          {placeCoord ? (
            <View style={styles.coordBox}>
              <View style={[styles.coordHeaderRow, rtl && styles.rtlRow]}>
                <Text style={styles.coordValue} selectable>
                  {formatCoordLabel(placeCoord)}
                </Text>
                <TouchableOpacity
                  style={styles.editCoordBtn}
                  onPress={() => {
                    setManualLat(String(placeCoord.lat));
                    setManualLng(String(placeCoord.lng));
                    setEditingCoords((v) => !v);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={tr.profileEditCoordsBtn}
                >
                  <Text style={styles.editCoordTxt}>{tr.profileEditCoordsBtn}</Text>
                </TouchableOpacity>
              </View>
              <Text style={styles.coordMeta}>
                {accuracyMeters !== null
                  ? `${tr.profileAccuracyLabel}: ±${accuracyMeters} m`
                  : tr.profileManualCoordLabel}
                {coordUpdatedAtMs ? ` • ${formatFixTime(coordUpdatedAtMs)}` : ''}
              </Text>
              {lowAccuracy ? (
                <Text style={styles.lowAccWarn}>{tr.profileLowAccuracyWarning}</Text>
              ) : null}
            </View>
          ) : (
            <TouchableOpacity
              style={styles.manualLinkBtn}
              onPress={() => setEditingCoords((v) => !v)}
              accessibilityRole="button"
              accessibilityLabel={tr.profileEnterCoordsManually}
            >
              <Text style={styles.manualLinkTxt}>{tr.profileEnterCoordsManually}</Text>
            </TouchableOpacity>
          )}

          {editingCoords ? (
            <View style={styles.manualEditBox}>
              <View style={[styles.splitRow, rtl && styles.rtlRow]}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>{tr.profileLatitudeLabel}</Text>
                  <TextInput
                    style={styles.input}
                    value={manualLat}
                    onChangeText={setManualLat}
                    keyboardType="numbers-and-punctuation"
                    placeholder="21.418800"
                    placeholderTextColor={PlatinumTheme.colors.textMuted}
                    accessibilityLabel={tr.profileLatitudeLabel}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>{tr.profileLongitudeLabel}</Text>
                  <TextInput
                    style={styles.input}
                    value={manualLng}
                    onChangeText={setManualLng}
                    keyboardType="numbers-and-punctuation"
                    placeholder="39.825600"
                    placeholderTextColor={PlatinumTheme.colors.textMuted}
                    accessibilityLabel={tr.profileLongitudeLabel}
                  />
                </View>
              </View>
              <TouchableOpacity
                style={styles.secondaryBtn}
                onPress={applyManualCoords}
                accessibilityRole="button"
                accessibilityLabel={tr.profileApplyCoordsBtn}
              >
                <Text style={styles.secondaryBtnTxt}>{tr.profileApplyCoordsBtn}</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {/* Privacy toggle: off by default */}
          <View style={[styles.toggleRow, rtl && styles.rtlRow]}>
            <View style={{ flex: 1, paddingEnd: 10 }}>
              <Text style={styles.toggleTitle}>{tr.profileSharePlaceToggle}</Text>
              <Text style={styles.toggleSub}>{tr.profileSharePlaceHint}</Text>
            </View>
            <Switch
              value={shareWithGroup}
              onValueChange={setShareWithGroup}
              trackColor={{ false: PlatinumTheme.colors.border, true: PlatinumTheme.colors.emerald }}
              thumbColor="#FFFFFF"
              accessibilityRole="switch"
              accessibilityLabel={tr.profileSharePlaceToggle}
              accessibilityState={{ checked: shareWithGroup }}
            />
          </View>
        </View>

        {/* Emergency & Medical Card Fields */}
        <View style={styles.card}>
          <Text style={styles.sectionHeader}>{tr.profileEmergencySection}</Text>

          <View style={[styles.splitRow, rtl && styles.rtlRow]}>
            <View style={{ flex: 2 }}>
              <Text style={styles.label}>{tr.profileEmergencyPhone}</Text>
              <TextInput
                style={styles.input}
                value={emergencyPhone}
                maxLength={HOTEL_FIELD_MAX.phone}
                onChangeText={setEmergencyPhone}
                keyboardType="phone-pad"
                placeholder="+966 5X XXX XXXX"
                placeholderTextColor={PlatinumTheme.colors.textMuted}
                accessibilityLabel={tr.profileEmergencyPhone}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>{tr.profileBloodType}</Text>
              <TextInput
                style={styles.input}
                value={bloodType}
                onChangeText={setBloodType}
                placeholder="O+"
                placeholderTextColor={PlatinumTheme.colors.textMuted}
                accessibilityLabel={tr.profileBloodType}
              />
            </View>
          </View>

          <Text style={styles.label}>{tr.profileMedicalNotes}</Text>
          <TextInput
            style={[styles.input, rtl && styles.rtlInput]}
            value={medicalNotes}
            onChangeText={setMedicalNotes}
            placeholder={tr.profileMedicalPlaceholder}
            placeholderTextColor={PlatinumTheme.colors.textMuted}
            multiline
            accessibilityLabel={tr.profileMedicalNotes}
          />
          <View style={[styles.splitRow, rtl && styles.rtlRow, { alignItems: 'center', minHeight: 48 }]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>{tr.shareMedicalLabel}</Text>
              <Text style={styles.helperTxt}>{tr.shareMedicalHint}</Text>
            </View>
            <Switch value={shareMedical} onValueChange={setShareMedical} accessibilityLabel={tr.shareMedicalLabel} />
          </View>
        </View>

        {/* Language Selector */}
        <View style={styles.card}>
          <Text style={styles.sectionHeader}>{tr.profileLanguageLabel}</Text>
          <View style={[styles.langGrid, rtl && styles.rtlRow]}>
            {ALL_SUPPORTED_LANGUAGES.map((code) => {
              const active = language === code;
              return (
                <TouchableOpacity
                  key={code}
                  style={[styles.langChip, active && styles.chipActive]}
                  onPress={() => setLanguage(code)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={LANGUAGE_NATIVE_NAMES[code]}
                >
                  <Text style={[styles.chipTxt, active && styles.chipActiveTxt]}>
                    {LANGUAGE_NATIVE_NAMES[code]}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Big Elderly-Friendly Save Button */}
        <TouchableOpacity
          style={styles.saveBtn}
          onPress={saveAll}
          accessibilityRole="button"
          accessibilityLabel={tr.profileSaveAllBtn}
        >
          <Ionicons name="checkmark-circle" size={22} color={PlatinumTheme.colors.inkOnGold} />
          <Text style={styles.saveTxt}>{tr.profileSaveAllBtn}</Text>
        </TouchableOpacity>
      </ScrollView>
      </KeyboardSafeView>

      <PlaceMapPickerModal
        visible={mapPickerOpen}
        initialCoord={placeCoord}
        language={language}
        onClose={() => setMapPickerOpen(false)}
        onSelectCoord={(coord, label) => {
          setPlaceCoord(coord);
          setManualLat(String(coord.lat));
          setManualLng(String(coord.lng));
          setAccuracyMeters(null);
          setCoordUpdatedAtMs(Date.now());
          setGpsStatusMsg(null);
          setGpsPermissionDenied(false);
          if (label && !placeName.trim()) {
            setPlaceName(label);
          }
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  body: { padding: 16, gap: 14, paddingBottom: 40 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rtlRow: { flexDirection: 'row-reverse' },
  rtlInput: { textAlign: 'right' },
  title: { color: PlatinumTheme.colors.textStrong, fontSize: 20, fontWeight: '700', flex: 1 },
  closeBtn: {
    minWidth: 48,
    minHeight: 48,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 10,
  },
  close: { color: PlatinumTheme.colors.gold, fontSize: 15, fontWeight: '700' },
  card: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 16,
    padding: 14,
    gap: 10,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
  },
  sectionHeader: { color: PlatinumTheme.colors.gold, fontSize: 15, fontWeight: '700' },
  helperTxt: { color: PlatinumTheme.colors.textSecondary, fontSize: 13, lineHeight: 18 },
  photoRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  idBadgeLabel: { color: PlatinumTheme.colors.textMuted, fontSize: 11, fontWeight: '700' },
  userIdLarge: { color: PlatinumTheme.colors.gold, fontSize: 24, fontWeight: '700', letterSpacing: 1 },
  actionRowWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 2 },
  pillBtn: {
    minHeight: 48,
    minWidth: 48,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  pillTxt: { color: PlatinumTheme.colors.textStrong, fontSize: 13, fontWeight: '700' },
  qrActionRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  secondaryBtn: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.gold,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
  },
  secondaryBtnTxt: { color: PlatinumTheme.colors.inkOnGold, fontSize: 14, fontWeight: '700' },
  outlineBtn: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: PlatinumTheme.colors.gold,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
  },
  outlineBtnTxt: { color: PlatinumTheme.colors.gold, fontSize: 14, fontWeight: '700' },
  qrBox: {
    alignItems: 'center',
    backgroundColor: PlatinumTheme.colors.bg,
    borderRadius: 14,
    padding: 16,
    gap: 8,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  qrFrame: {
    backgroundColor: '#FFFFFF',
    padding: 12,
    borderRadius: 14,
  },
  qrName: { color: PlatinumTheme.colors.textStrong, fontSize: 17, fontWeight: '700', marginTop: 4 },
  qrSub: { color: PlatinumTheme.colors.gold, fontSize: 13, fontWeight: '700' },
  qrHint: { color: PlatinumTheme.colors.textMuted, fontSize: 12, textAlign: 'center' },
  splitRow: { flexDirection: 'row', gap: 10 },
  label: { color: PlatinumTheme.colors.textPrimary, fontSize: 13, fontWeight: '700', marginTop: 2 },
  input: {
    minHeight: 48,
    backgroundColor: PlatinumTheme.colors.bg,
    color: PlatinumTheme.colors.textStrong,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  roleGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  roleChip: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.bg,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  langGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  langChip: {
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.bg,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  chipActive: {
    backgroundColor: PlatinumTheme.colors.gold,
    borderColor: PlatinumTheme.colors.gold,
  },
  chipTxt: { color: PlatinumTheme.colors.textStrong, fontSize: 13, fontWeight: '700' },
  chipActiveTxt: { color: PlatinumTheme.colors.inkOnGold },
  gpsBtn: {
    minHeight: 52,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.gold,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
    marginTop: 4,
  },
  gpsBtnTxt: { color: PlatinumTheme.colors.inkOnGold, fontSize: 15, fontWeight: '700' },
  warnBox: {
    backgroundColor: PlatinumTheme.colors.dangerSoft,
    borderRadius: 12,
    padding: 12,
    gap: 8,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.danger,
  },
  warnTxt: { color: ld('#FECACA', '#820202'), fontSize: 13, fontWeight: '700' },
  coordBox: {
    backgroundColor: PlatinumTheme.colors.bg,
    borderRadius: 12,
    padding: 12,
    gap: 4,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  coordHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  coordValue: { color: PlatinumTheme.colors.emerald, fontSize: 15, fontWeight: '700', flex: 1 },
  editCoordBtn: {
    minHeight: 48,
    minWidth: 48,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 10,
  },
  editCoordTxt: { color: PlatinumTheme.colors.gold, fontSize: 13, fontWeight: '700' },
  coordMeta: { color: PlatinumTheme.colors.textSecondary, fontSize: 12, fontWeight: '700' },
  lowAccWarn: { color: PlatinumTheme.colors.amber, fontSize: 13, fontWeight: '700', marginTop: 4 },
  manualLinkBtn: {
    minHeight: 48,
    justifyContent: 'center',
    alignItems: 'flex-start',
  },
  manualLinkTxt: { color: PlatinumTheme.colors.gold, fontSize: 13, fontWeight: '700' },
  manualEditBox: {
    backgroundColor: PlatinumTheme.colors.bg,
    borderRadius: 12,
    padding: 12,
    gap: 10,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 56,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: PlatinumTheme.colors.border,
  },
  toggleTitle: { color: PlatinumTheme.colors.textStrong, fontSize: 14, fontWeight: '700' },
  toggleSub: { color: PlatinumTheme.colors.textMuted, fontSize: 12, marginTop: 2 },
  saveBtn: {
    minHeight: 56,
    backgroundColor: PlatinumTheme.colors.emerald,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    marginTop: 4,
  },
  saveTxt: { color: PlatinumTheme.colors.inkOnGold, fontWeight: '700', fontSize: 16 },
});
