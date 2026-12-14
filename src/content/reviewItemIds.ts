/**
 * ISL fix r1: identifiers of the religious-content items that the release-content manifest lists. Identifiers only,
 * never the religious text itself, so the manifest still lists every item in a release build, where the internal
 * review modules (src/content/internalReview) are replaced by an empty stub. Tests keep these lists in step with
 * the data.
 */

/** Common Mistakes notes (src/data/commonMistakes.ts): instructional rulings, gated as fiqh_ruling items. */
export const COMMON_MISTAKE_IDS: readonly string[] = [
  'tawaf-start',
  'tawaf-hijr',
  'tawaf-push',
  'tawaf-dua-per-round',
  'tawaf-doubt',
  'tawaf-wudu',
  'tawaf-idtiba',
  'tawaf-raml',
  'maqam-crowd',
  'sai-count',
  'sai-run',
  'ihram-perfume',
  'ihram-miqat',
  'halq',
  'jamarat-all-at-once',
  'women-period',
  'women-ihram-clothes',
  'women-mahram-travel',
  'women-crowd-safety',
  'rawdah-permit',
];

/** Fiqh rulings (src/content/internalReview/fiqhRulings.ts), in data order. */
export const FIQH_RULING_IDS: readonly string[] = [
  'wudu-tawaf',
  'lost-count-tawaf',
  'wudu-sai',
  'ihram-perfume-soap',
  'passed-miqat-without-ihram',
  'cut-hair-nails-ihram',
  'missed-jamarat-or-mina',
  'women-menstruation-tawaf',
  'women-ihram-dress-mahram',
  'wheelchair-elderly',
  'hijr-ismail',
  'hair-trim-halq',
  'arafat-boundary-time',
  'muzdalifah-weak-elderly',
  'women-covering-face-feet-ihram',
];

/**
 * ISL fix r8 (R7-5): the category of each fiqh ruling (a screen-section code, not text). The per-language reviewed
 * projection (src/content/reviewedFiqh.ts) places a ruling with this and never reads the shared English ruling JSON,
 * which only an English approval covers. __tests__/islFixR8ContentScreens.test.ts checks it against the fixtures.
 */
export const FIQH_RULING_CATEGORIES: Readonly<Record<string, 'tawaf' | 'sai' | 'ihram' | 'wudu' | 'dam' | 'women' | 'elderly' | 'hajj'>> = {
  'wudu-tawaf': 'wudu',
  'lost-count-tawaf': 'tawaf',
  'wudu-sai': 'sai',
  'ihram-perfume-soap': 'dam',
  'passed-miqat-without-ihram': 'dam',
  'cut-hair-nails-ihram': 'dam',
  'missed-jamarat-or-mina': 'dam',
  'women-menstruation-tawaf': 'women',
  'women-ihram-dress-mahram': 'women',
  'wheelchair-elderly': 'elderly',
  'hijr-ismail': 'tawaf',
  'hair-trim-halq': 'ihram',
  'arafat-boundary-time': 'hajj',
  'muzdalifah-weak-elderly': 'elderly',
  'women-covering-face-feet-ihram': 'women',
};

/** Du'as (src/data/ritualDuas.ts RITUAL_DUAS), in data order. */
export const RITUAL_DUA_IDS: readonly string[] = [
  'tawaf-istilam',
  'tawaf-yemeni',
  'maqam-ibrahim-ayah',
  'zamzam-dua',
  'sai-safa',
  'sai-green-lights',
  'talbiyah',
  'niyyah-umrah',
  'niyyah-hajj',
  'enter-masjid',
  'leave-masjid',
  'kaaba-accept',
  'safa-dhikr',
  'arafah-best',
  'arafah-afw',
  'istighfar-sayyid',
  'muzdalifah-dhikr',
  'jamarat-takbir',
  'sacrifice',
  'takbir-tashreeq',
  'salam-prophet',
  'visit-graves',
  'travel',
  'hasbunallah',
  'yunus',
  'steadfast-heart',
  'parents',
];

/**
 * ISL fix r2 (R2-3): du'a Arabic shown outside the du'a list, with no meaning item: the keepsake card's
 * "Taqabbal Allahu minna wa minkum" line (shown on the card and in the image it shares).
 */
export const STANDALONE_DUA_ARABIC_IDS: readonly string[] = ['keepsake-taqabbal'];

/** The seven Umrah steps of the Tawaf screen; each step's tip is a ritual instruction note. */
export const UMRAH_STEP_PHASES: readonly string[] = [
  'ihram_miqat',
  'enter_haram',
  'tawaf',
  'maqam_ibrahim',
  'zamzam',
  'sai',
  'halq_taqsir',
];

/** The days of the Hajj companion roadmap (8 to 13 Dhul Hijjah); each day's task sentences are one ritual note. */
export const HAJJ_ROADMAP_DAYS: readonly number[] = [8, 9, 10, 11, 12, 13];

/** Task string keys per roadmap day (src/content/internalReview/noteStrings), in display order. */
export const HAJJ_ROADMAP_TASK_KEYS: Readonly<Record<number, readonly string[]>> = {
  8: ['hajjDay8Task1', 'hajjDay8Task2', 'hajjDay8Task3'],
  9: ['hajjDay9Task1', 'hajjDay9Task2', 'hajjDay9Task3', 'hajjDay9Task4'],
  10: ['hajjDay10Task1', 'hajjDay10Task2', 'hajjDay10Task3', 'hajjDay10Task4'],
  11: ['hajjDay11Task1', 'hajjDay11Task2', 'hajjDay11Task3'],
  12: ['hajjDay12Task1', 'hajjDay12Task2'],
  13: ['hajjDay13Task1', 'hajjDay13Task2'],
};

/**
 * ISL fix r3 (C1-C7): the string keys (src/content/internalReview/noteStrings, moved unchanged from the locales) of
 * each new ritual note item.
 */
export const R3_RITUAL_NOTE_KEYS: Readonly<Record<string, readonly string[]>> = {
  // C1, C2: Hajj al-Badal school-specific rulings, validity ruling and niyyah formula (with du'a Arabic in fa/ps/sd).
  'hajj-badal': ['hajjBadalPoint1', 'hajjBadalPoint2', 'hajjBadalPoint3', 'hajjBadalPoint4'],
  // C3: day-10 stoning, sacrifice, shaving and Tawaf/Sa'i step details (the step titles stay).
  'hajj-day10-steps': ['hajjDay10Step1Detail', 'hajjDay10Step2Detail', 'hajjDay10Step3Detail', 'hajjDay10Step4Detail'],
  // C4: Jamarat and Nafr rulings, the takbir hint and the Sa'i reminder (women / green lights).
  'jamarat-rule-day10': ['hajjJamaratDay10Rule'],
  'jamarat-rule-days11to13': ['hajjJamaratDays11to13Rule'],
  'jamarat-takbir-hint': ['hajjAllahuAkbarHint'],
  'jamarat-nafr-49-notice': ['hajjDay13Target49Notice'],
  'hajj-sai-reminder': ['hajjSaiReminderBody'],
  // C5: Wuquf, Zawal and Nafr timing per day ("where you should be").
  ...Object.fromEntries(HAJJ_ROADMAP_DAYS.map((d) => [`hajj-where:${d}`, [`hajjDay${d}WhereYouShouldBe`]])),
  // C6: landmark descriptions with rulings (men's brisk walk, renewing Ihram, Wadi Uranah, 49 or 70 pebbles).
  'landmark-101': ['haramLandmark101Desc'],
  'landmark-112': ['haramLandmark112Desc'],
  'landmark-403': ['haramLandmark403Desc'],
  'landmark-404': ['haramLandmark404Desc'],
  // C7: the Umrah timer completion title, which carries the Taqabbal du'a.
  'umrah-timer-summary-title': ['umrahTimerSummaryTitle'],
};

/**
 * ISL fix r4 (content D1, D2, D3 and the tawafModeTawaf hint): ritual direction and ruling text that review r4 found in
 * labels and titles. The full strings moved word for word from the 26 locales into the internal review fixtures; release
 * shows the `<key>Neutral` locale value, which is the moved value cut before its trailing parenthetical (or before the
 * " · " direction hint), so no word was written or translated. The Sa'i direction line has no release text (the numeric
 * counter stays).
 */
export const R4_RITUAL_NOTE_KEYS: Readonly<Record<string, readonly string[]>> = {
  // D1: "Next lap: Walk from Safa → Marwah", "Sa'i complete (… finished at Marwah)".
  'sai-direction': ['saiDirSafaToMarwah', 'saiDirMarwahToSafa', 'saiDirComplete'],
  // D2: landmark 101 name with the men's jogging practice in parentheses.
  'landmark-101-name': ['haramLandmark101Name'],
  // D3: day titles with the pebble count / nafr awwal, and the day-10 step 4 title with "+ Sa'i".
  'hajj-title:11': ['hajjDay11Title'],
  'hajj-title:12': ['hajjDay12Title'],
  'hajj-day10-step4-title': ['hajjDay10Step4Title'],
  // Minor: the Tawaf mode label's counter-clockwise hint.
  'tawaf-mode-direction': ['tawafModeTawaf'],
};

/** ISL fix r4: the release (neutral) locale key of each moved title / label key that has one. */
export const R4_NEUTRAL_KEYS: Readonly<Record<string, string>> = {
  haramLandmark101Name: 'haramLandmark101NameNeutral',
  hajjDay11Title: 'hajjDay11TitleNeutral',
  hajjDay12Title: 'hajjDay12TitleNeutral',
  hajjDay10Step4Title: 'hajjDay10Step4TitleNeutral',
  tawafModeTawaf: 'tawafModeTawafNeutral',
};

/**
 * ISL fix r5 (C-R5-H1, C-R5-H2): the Marwa gate description (it places the exit in the Sa'i sequence) and the Safa /
 * Marwa sign glosses (the Sa'i start and end points, in parentheses). Moved word for word into the internal review fixtures; release shows no
 * description for gate 21 and the sign names cut before their parenthetical (`sign_safaNeutral`, `sign_marwaNeutral`).
 */
export const R5_RITUAL_NOTE_KEYS: Readonly<Record<string, readonly string[]>> = {
  'landmark-21': ['haramLandmark21Desc'],
  'sign-sai-ends': ['sign_safa', 'sign_marwa'],
};

/** ISL fix r5: the release (neutral) locale key of each moved sign label. */
export const R5_NEUTRAL_KEYS: Readonly<Record<string, string>> = {
  sign_safa: 'sign_safaNeutral',
  sign_marwa: 'sign_marwaNeutral',
};

/**
 * ISL fix r6 (review r6 D-R6-C1 and observations; owner decision 2026-12-08 "Keep ritual-specific Mina and Tan'eem
 * guidance gated until reviewed"): the Mina tent-zone description (it fixes the Mina nights), the landmark 112 name's
 * parenthetical (it calls the place a miqat), and the roadmap titles of days 8, 9 and 13 (Mina stay, Muzdalifah night, final stoning with
 * Tawaf al-Wada). Moved word for word from the 26 locales into the internal review fixtures. Release shows no Mina
 * description, the name "Masjid Aisha" (the moved name cut before its parenthetical), the day 9 title cut before its
 * arrow ("Wuquf at Arafah"), and no title for days 8 and 13 (the Hijri date and the place stay).
 */
export const R6_RITUAL_NOTE_KEYS: Readonly<Record<string, readonly string[]>> = {
  'landmark-401': ['haramLandmark401Desc'],
  'landmark-112-name': ['haramLandmark112Name'],
  'hajj-title:8': ['hajjDay8Title'],
  'hajj-title:9': ['hajjDay9Title'],
  'hajj-title:13': ['hajjDay13Title'],
};

/** ISL fix r6: the release (neutral) locale key of each moved title / name that has one (exact prefixes). */
export const R6_NEUTRAL_KEYS: Readonly<Record<string, string>> = {
  haramLandmark112Name: 'haramLandmark112NameNeutral',
  hajjDay9Title: 'hajjDay9TitleNeutral',
};

/**
 * ISL fix r8 (review r7 C-R7-D2 and the open triage row landmark 338; owner decision 2026-12-08 "gate all unreviewed
 * religious instructions, including legacy content"): the Day 10 roadmap title and the Day 10 order-of-rites heading and
 * step 1-3 titles (a fixed ritual sequence that presents Hady as a step for every pilgrim, without the gated madhhab
 * qualifier), and the landmark 338 description (it names the Salam upon the Prophet as the purpose of the route).
 * Moved word for word from the 26 locales into the internal review fixtures. Release shows no Day 10 title, no
 * order-of-rites card and no landmark 338 description; the Hijri date, the places and the counters stay.
 */
export const R8_RITUAL_NOTE_KEYS: Readonly<Record<string, readonly string[]>> = {
  'hajj-title:10': ['hajjDay10Title'],
  'hajj-day10-order-titles': ['hajjDay10OrderTitle', 'hajjDay10Step1Title', 'hajjDay10Step2Title', 'hajjDay10Step3Title'],
  'landmark-338': ['haramLandmark338Desc'],
};

function R3_RITUAL_NOTE_IDS(): string[] {
  return Object.keys(R3_RITUAL_NOTE_KEYS);
}

/**
 * Ritual instruction notes (fix r1, owner policy (a)): the Umrah step tips, the Raml and Sa'i green-light notes, the
 * Sa'i leg wording (Safa → Marwa, "ends at Marwa") and the counter notes that tell the pilgrim when a circuit ends
 * or what to do when unsure. The counter's purely technical notes (manual only, sensor advisory) are not religious
 * text and are always shown.
 */
export const RITUAL_NOTE_IDS: readonly string[] = [
  ...UMRAH_STEP_PHASES.map((p) => `umrah-step-tip:${p}`),
  'tawaf-raml',
  'sai-green-lights',
  'sai-legs',
  'counter-tap-when-tawaf',
  'counter-tap-when-sai',
  'counter-unsure',
  // ISL fix r2 (R2-2): instructional text that was shown with no gate. Release shows only the neutral titles.
  'landmark-102',
  'landmark-121',
  ...HAJJ_ROADMAP_DAYS.map((d) => `hajj-roadmap:${d}`),
  'hajj-day10-order',
  // ISL fix r3 (C1-C7): published religious and ruling text that release still showed with no gate. Release shows only
  // the neutral titles (and the awaiting-review notice) until a reviewer approves the item.
  ...R3_RITUAL_NOTE_IDS(),
  // ISL fix r4 (D1-D3)
  ...Object.keys(R4_RITUAL_NOTE_KEYS),
  // ISL fix r5 (C-R5-H1, H2)
  ...Object.keys(R5_RITUAL_NOTE_KEYS),
  // ISL fix r6 (D-R6-C1, landmark 112 name, day titles 8 / 9 / 13)
  ...Object.keys(R6_RITUAL_NOTE_KEYS),
  // ISL fix r8 (C-R7-D2 Day 10 order of rites, landmark 338)
  ...Object.keys(R8_RITUAL_NOTE_KEYS),
];
