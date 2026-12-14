import { buildOnboardingProfile } from '../src/features/profile/onboardingProfile';

describe('v11.3 onboarding profile', () => {
  it('skipping gives safe defaults', () => {
    const p = buildOnboardingProfile({});
    expect(p.displayName).toBe('Pilgrim');
    expect(p.role).toBe('member');
    expect(p.profileRole).toBe('pilgrim');
    expect(p.phone).toBeUndefined();
    expect(p.sharePhone).toBe(false);
    expect(p.shareMedical).toBe(false);
    expect(p.place).toBeUndefined();
  });
  it('leader with phone, room and medical note', () => {
    const p = buildOnboardingProfile({
      name: '  Mehboob \n Ali ', role: 'leader', phone: '+92 300 123 4567', sharePhone: true,
      room: 'Hilton 1204', shareMedical: true, medicalNote: 'Diabetic, insulin',
    });
    expect(p.displayName).toBe('Mehboob Ali');
    expect(p.role).toBe('leader');
    expect(p.profileRole).toBe('group_leader');
    expect(p.phone).toBe('+923001234567');
    expect(p.sharePhone).toBe(true);
    expect(p.place?.room).toBe('Hilton 1204');
    expect(p.place?.shareWithGroup).toBe(false);
    expect(p.shareMedical).toBe(true);
    expect(p.medicalNotes).toBe('Diabetic, insulin');
  });
  it('invalid phone never shares; empty medical note never shares', () => {
    const p = buildOnboardingProfile({ role: 'family', phone: '12', sharePhone: true, shareMedical: true, medicalNote: '  ' });
    expect(p.profileRole).toBe('family_head');
    expect(p.phone).toBeUndefined();
    expect(p.sharePhone).toBe(false);
    expect(p.shareMedical).toBe(false);
    expect(p.medicalNotes).toBeUndefined();
  });
  it('keeps existing place fields and caps lengths', () => {
    const existing = { place: { name: 'Swissotel', nameAr: '', room: '1', coord: null, accuracyMeters: null, updatedAtMs: 5, shareWithGroup: true } };
    const p = buildOnboardingProfile({ name: 'x'.repeat(40), room: 'r'.repeat(50) }, existing);
    expect(p.displayName).toHaveLength(24);
    expect(p.place?.name).toBe('Swissotel');
    expect(p.place?.room).toHaveLength(32);
  });
});
