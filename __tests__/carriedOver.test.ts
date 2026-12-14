// @ts-nocheck — array index + fixture typings; logic still exercised by Jest
import {
  getRoleMetadata,
  isAdminRole,
  migrateLegacyRole,
  normalizeRole,
} from '../src/engines/RoleMapper';
import {
  buildEmergencySmsBody,
  buildPlatformSmsUrl,
  buildSosDispatchPlan,
  createQueuedSmsIntent,
  evaluateSmsQueueOnConnectivity,
} from '../src/engines/SosFallbackEngine';
import { FIQH_RULINGS } from '../src/data/fiqhDatabase';
import { buildSafeFtsQuery } from '../src/engines/FiqhEngine';
import { clampFontScale, minTap } from '../src/theme/scale';
import {
  formatHotelTemplateText,
  parseHotelTemplateText,
} from '../src/engines/HotelTemplate';

describe('RoleMapper migration and permissions', () => {
  test('maps legacy leader/member/elderly and new roles accurately', () => {
    expect(normalizeRole('leader')).toBe('group_leader');
    expect(normalizeRole('member')).toBe('pilgrim');
    expect(normalizeRole('elderly')).toBe('pilgrim');
    expect(normalizeRole('family_head')).toBe('family_head');
    expect(normalizeRole('mutawwif')).toBe('mutawwif');
    expect(normalizeRole(undefined)).toBe('pilgrim');

    expect(migrateLegacyRole('elderly')).toEqual({
      role: 'pilgrim',
      preserveSeniorMode: true,
    });
    expect(isAdminRole('mutawwif')).toBe(true);
    expect(isAdminRole('group_leader')).toBe(true);
    expect(isAdminRole('family_head')).toBe(false);
    expect(getRoleMetadata('mutawwif').i18nKey).toBe('roleMutawwif');
  });
});

describe('SosFallbackEngine target selection and queued SMS confirmation', () => {
  const groups = [
    { id: 'g1', name: 'Main Caravan', isActive: true },
    { id: 'g2', name: 'Family Subgroup', isActive: false },
  ];

  test('defaults to all groups + close family and flags secondary groups honestly', () => {
    const plan = buildSosDispatchPlan(groups, {
      selectedGroupIds: [],
      includeCloseFamily: true,
      trustedMemberIds: ['m_wife', 'm_son'],
    });

    expect(plan.activeGroupId).toBe('g1');
    expect(plan.queuedSecondaryGroups).toHaveLength(1);
    expect(plan.queuedSecondaryGroups[0].id).toBe('g2');
    expect(plan.closeFamilyRecipientIds).toEqual(['m_wife', 'm_son']);
    expect(plan.honestRadioNoticeKey).toBe('sosRadioActiveOnlyNotice');
  });

  test('never launches SMS without first-time user confirmation', () => {
    const unconfirmed = createQueuedSmsIntent({
      emergencyPhone: '+966500000000',
      payload: {
        pilgrimName: 'Ahmed',
        hotelName: 'Dar Al Tawhid',
        latitude: 21.4225,
        longitude: 39.8262,
        shareLocationEnabled: true,
      },
      userConfirmedFirstTime: false,
      hasNetworkSignal: true,
      now: 1000,
    });

    expect(unconfirmed.status).toBe('awaiting_confirmation');
    const evalUnconfirmed = evaluateSmsQueueOnConnectivity(unconfirmed, true);
    expect(evalUnconfirmed.shouldPromptOpenComposer).toBe(false);

    const confirmedOffline = createQueuedSmsIntent({
      emergencyPhone: '+966500000000',
      payload: {
        pilgrimName: 'Ahmed',
        hotelName: 'Dar Al Tawhid',
        latitude: 21.4225,
        longitude: 39.8262,
        shareLocationEnabled: true,
      },
      userConfirmedFirstTime: true,
      hasNetworkSignal: false,
      now: 2000,
    });

    expect(confirmedOffline.status).toBe('queued_offline');
    const evalOnline = evaluateSmsQueueOnConnectivity(confirmedOffline, true);
    expect(evalOnline.shouldPromptOpenComposer).toBe(true);
    expect(evalOnline.updatedIntent.status).toBe('ready_to_launch');
  });

  test('builds platform SMS URL and omits GPS if location sharing is off', () => {
    const bodyNoGps = buildEmergencySmsBody({
      pilgrimName: 'Fatima',
      hotelName: 'Pullman Zamzam',
      latitude: 21.42,
      longitude: 39.82,
      shareLocationEnabled: false,
    });
    expect(bodyNoGps).toContain('Fatima');
    expect(bodyNoGps).not.toContain('21.42');

    const iosUrl = buildPlatformSmsUrl('+966 55 123 4567', bodyNoGps, 'ios');
    const androidUrl = buildPlatformSmsUrl('+966 55 123 4567', bodyNoGps, 'android');
    expect(iosUrl.startsWith('sms:+966551234567&body=')).toBe(true);
    expect(androidUrl.startsWith('sms:+966551234567?body=')).toBe(true);
  });
});

describe('FiqhDatabase additions & buildSafeFtsQuery compatibility', () => {
  test('contains new widely agreed rulings with scholar disclaimers where madhhabs differ', () => {
    const ids = new Set(FIQH_RULINGS.map((r) => r.id));
    expect(ids.has('women-menstruation-tawaf')).toBe(true);
    expect(ids.has('ihram-perfume-soap')).toBe(true);
    expect(ids.has('lost-count-tawaf')).toBe(true);
    expect(ids.has('missed-jamarat-or-mina')).toBe(true);
    expect(ids.has('wheelchair-elderly')).toBe(true);
    expect(FIQH_RULINGS.length).toBeGreaterThanOrEqual(11);
  });

  test('buildSafeFtsQuery continues to sanitize punctuation and quote tokens', () => {
    expect(buildSafeFtsQuery('wudu; DROP TABLE fiqh_rulings--')).toBe(
      '"wudu"* OR "drop"* OR "table"* OR "fiqh"* OR "rulings"*'
    );
    expect(buildSafeFtsQuery('   ')).toBe('');
  });
});

describe('Scale helpers & Mutawwif hotel template parser', () => {
  test('minTap and clampFontScale enforce senior accessibility bounds', () => {
    expect(minTap(32)).toBe(48);
    expect(minTap(40, true)).toBe(56);
    expect(clampFontScale(2.6)).toBe(2.0);
    expect(clampFontScale(1.8)).toBe(1.8);
  });

  test('round-trips hotel template text cleanly', () => {
    const formatted = formatHotelTemplateText({
      name: 'Hilton Suites Makkah',
      arabicAddress: 'جبل عمر، مكة',
      meetingPoint: 'Gate 88',
      busPoint: 'Bay 3',
    });
    expect(parseHotelTemplateText(formatted)).toEqual({
      name: 'Hilton Suites Makkah',
      arabicAddress: 'جبل عمر، مكة',
      meetingPoint: 'Gate 88',
      busPoint: 'Bay 3',
    });
  });
});
