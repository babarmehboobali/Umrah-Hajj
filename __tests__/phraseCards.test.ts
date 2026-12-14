import {
  PHRASE_CARDS,
  interpolatePhraseCard,
  filterPhraseCards,
} from '../src/data/phraseCards';
import {
  speakPhraseText,
  isTtsAvailable,
  SpeechAdapter,
} from '../src/utils/phraseSpeech';

describe('offline phrase cards engine', () => {
  it('includes all core pilgrim emergency, taxi, hospital, hotel, and Haram phrases', () => {
    const ids = new Set(PHRASE_CARDS.map((c) => c.id));
    expect(ids.has('lost_help')).toBe(true);
    expect(ids.has('take_to_hotel')).toBe(true);
    expect(ids.has('call_number')).toBe(true);
    expect(ids.has('need_doctor_hospital')).toBe(true);
    expect(ids.has('need_water_heat')).toBe(true);
    expect(ids.has('where_gate')).toBe(true);
    expect(ids.has('where_police')).toBe(true);
    expect(ids.has('where_lost_found')).toBe(true);
    expect(ids.has('how_much_fare')).toBe(true);
    expect(ids.has('official_fare_only')).toBe(true);
    expect(ids.has('where_womens_prayer')).toBe(true);
    expect(ids.has('where_toilets')).toBe(true);
    expect(ids.has('where_zamzam')).toBe(true);
    expect(ids.has('group_leader_number')).toBe(true);
    expect(ids.has('peace_greeting')).toBe(true);
    expect(ids.has('thank_you_dua')).toBe(true);
  });

  it('shows profile prompt when hotel or phone is missing instead of blank text', () => {
    const hotelCard = PHRASE_CARDS.find((c) => c.id === 'take_to_hotel')!;
    const resolved = interpolatePhraseCard(
      hotelCard,
      {},
      'Add your hotel in Profile',
      'Add emergency phone in Profile',
    );
    expect(resolved.missingHotelPrompt).toBe(true);
    expect(resolved.resolvedEn).toContain('Add your hotel in Profile');
    expect(resolved.resolvedAr).toContain('Add your hotel in Profile');
    expect(resolved.resolvedUr).toContain('Add your hotel in Profile');
  });

  it('interpolates hotel name, Arabic hotel address, room, and leader phone when set', () => {
    const roomCard = PHRASE_CARDS.find((c) => c.id === 'hotel_room_key')!;
    const resolved = interpolatePhraseCard(roomCard, {
      hotelName: 'Makkah Clock Royal Tower',
      hotelAddressArabic: 'برج الساعة الملكي مكة',
      roomNumber: '1408',
    });
    expect(resolved.missingHotelPrompt).toBe(false);
    expect(resolved.resolvedEn).toContain('Makkah Clock Royal Tower (Room 1408)');
    expect(resolved.resolvedAr).toContain('برج الساعة الملكي مكة (غرفة 1408)');
    expect(resolved.resolvedUr).toContain('Makkah Clock Royal Tower (کمرہ 1408)');

    const leaderCard = PHRASE_CARDS.find((c) => c.id === 'group_leader_number')!;
    const resolvedLeader = interpolatePhraseCard(leaderCard, {
      leaderPhone: '+966 50 123 4567',
    });
    expect(resolvedLeader.missingPhonePrompt).toBe(false);
    expect(resolvedLeader.resolvedEn).toContain('+966 50 123 4567');
    expect(resolvedLeader.resolvedAr).toContain('+966 50 123 4567');
  });

  it('filters by category and searches across English, Arabic, Urdu, and transliteration', () => {
    const policeCards = filterPhraseCards(PHRASE_CARDS, { category: 'police' });
    expect(policeCards.length).toBeGreaterThanOrEqual(2);
    expect(policeCards.every((c) => c.category === 'police')).toBe(true);

    const byArabic = filterPhraseCards(PHRASE_CARDS, { query: 'زمزم' });
    expect(byArabic.some((c) => c.id === 'where_zamzam')).toBe(true);

    const byUrdu = filterPhraseCards(PHRASE_CARDS, { query: 'کرایہ' });
    expect(byUrdu.some((c) => c.id === 'how_much_fare')).toBe(true);

    const byGate = filterPhraseCards(PHRASE_CARDS, {
      category: 'haram',
      query: '338',
      profile: { gateNumber: '338' },
    });
    expect(byGate.some((c) => c.id === 'where_gate' && c.resolvedAr.includes('338'))).toBe(true);
  });

  it('respects quietMode and handles missing TTS gracefully without throwing', async () => {
    const spoken: Array<{ text: string; language: string }> = [];
    const mockAdapter: SpeechAdapter = {
      speak: (text, opts) => {
        spoken.push({ text, language: opts.language });
      },
      stop: async () => {},
    };

    expect(isTtsAvailable(null)).toBe(false);
    expect(isTtsAvailable(mockAdapter)).toBe(true);

    const quietRes = await speakPhraseText({
      text: 'أنا تائه',
      language: 'ar-SA',
      quietMode: true,
      adapter: mockAdapter,
    });
    expect(quietRes).toEqual({ started: false, reason: 'quiet_mode' });
    expect(spoken).toHaveLength(0);

    const noTtsRes = await speakPhraseText({
      text: 'أنا تائه',
      language: 'ar-SA',
      quietMode: false,
      adapter: null,
    });
    expect(noTtsRes).toEqual({ started: false, reason: 'tts_unavailable' });

    const okRes = await speakPhraseText({
      text: 'أنا تائه',
      language: 'ar-SA',
      quietMode: false,
      adapter: mockAdapter,
    });
    expect(okRes).toEqual({ started: true });
    expect(spoken).toEqual([{ text: 'أنا تائه', language: 'ar-SA' }]);
  });
});
