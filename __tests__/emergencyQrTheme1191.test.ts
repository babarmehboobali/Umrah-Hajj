import * as fs from 'fs';
import * as path from 'path';
import {
  DEFAULT_EMERGENCY_NUMBER,
  DEFAULT_EMERGENCY_REGION,
  emergencyNumberFor,
  formatEmergencyNumber,
  resolveEmergencyCountry,
} from '../src/engines/EmergencyNumbers';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('11.9.1 country emergency numbers', () => {
  it('uses Saudi 911 / 997 / 998 as the pilgrim default when the country is unknown', () => {
    expect(DEFAULT_EMERGENCY_REGION).toBe('SA');
    expect(formatEmergencyNumber(DEFAULT_EMERGENCY_NUMBER)).toBe('911 / 997 / 998');
    expect(formatEmergencyNumber(emergencyNumberFor(undefined))).toBe('911 / 997 / 998');
    expect(formatEmergencyNumber(emergencyNumberFor('ZZ'))).toBe('911 / 997 / 998');
    expect(resolveEmergencyCountry('auto', null).source).toBe('default');
    expect(resolveEmergencyCountry('auto', null).region).toBe('SA');
  });

  it('maps known countries and honors a Settings override', () => {
    expect(formatEmergencyNumber(emergencyNumberFor('PK'))).toBe('15 / 1122');
    expect(emergencyNumberFor('US').primary).toBe('911');
    expect(emergencyNumberFor('GB').primary).toBe('999');
    expect(emergencyNumberFor('DE').primary).toBe('112');
    const pk = resolveEmergencyCountry('PK', 'SA');
    expect(pk.source).toBe('settings');
    expect(formatEmergencyNumber(pk.numbers)).toBe('15 / 1122');
    const detected = resolveEmergencyCountry('auto', 'GB');
    expect(detected.source).toBe('detected');
    expect(detected.numbers.primary).toBe('999');
  });

  it('is on the SOS screen and in Settings, and no longer hard-codes tel:911 or Pakistan 15/1122', () => {
    expect(read('app/(modals)/sos-lost-card.tsx')).toContain('<EmergencyNumbersCard');
    expect(read('app/(modals)/settings.tsx')).toContain('<EmergencyNumbersCard');
    expect(read('app/(modals)/heat-first-aid.tsx')).toContain('<EmergencyNumbersCard');
    expect(read('app/(modals)/lost-and-found.tsx')).toContain('<EmergencyNumbersCard');
    for (const f of ['app/(modals)/heat-first-aid.tsx', 'app/(modals)/lost-and-found.tsx']) {
      expect(read(f)).not.toContain("tel:911");
    }
    expect(read('src/store/useAppStore.ts')).toContain("emergencyCountry: 'auto'");
    expect(read('src/store/useAppStore.ts')).toContain('setEmergencyCountry');
  });
});

describe('11.9.1 QR generation (My QR and group invite)', () => {
  it('draws a QR plate on My profile, Friends, and group invite', () => {
    const profile = read('app/(modals)/profile-setup.tsx');
    expect(profile).toContain('<QrPlate');
    expect(profile).toContain('testID="profile-my-qr-code"');
    expect(profile).toContain('showQrModal ? (');
    expect(profile).not.toMatch(/showQrModal && myQrUri \?/);

    const friends = read('app/(modals)/friends.tsx');
    expect(friends).toContain('<QrPlate');
    expect(friends).toContain('testID="friends-my-qr-code"');
    expect(friends).toContain('buildMyProfileQr');

    const invite = read('app/(modals)/qr-pairing.tsx');
    expect(invite).toContain('testID="group-invite-qr"');
    expect(invite).toContain('<QrPlate value={qrString}');
    expect(invite).toContain('ownInvitation(targetGroup.groupId)');
    expect(invite).toContain('ownGroupAllowed(targetGroup.groupId)');
    expect(invite).not.toContain('encodeQrPayload');
    expect(read('src/features/qrConnect/invitation.ts')).toContain('smartpath/group-request/1');
  });
});

describe('11.9.1 themes apply immediately', () => {
  it('saves the preference and reloads so light/dark/system take effect without a manual restart', () => {
    const picker = read('src/features/themes/ThemePicker.tsx');
    expect(picker).toContain('saveThemeForNextLaunch');
    expect(picker).toContain('reloadAppAsync');
    expect(picker).toContain("PICKER_IDS: ThemePref[] = [...THEME_IDS, 'system']");
  });
});
