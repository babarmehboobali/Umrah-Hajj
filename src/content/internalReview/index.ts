/**
 * ISL fix r1 (D3): INTERNAL REVIEW FIXTURES, the single entry point. Unreviewed fiqh rulings and the fiqh_* /
 * mistake_* ruling strings of all 26 locales. ISL fix r2 (R2-1): also the du'a Arabic, transliteration and meanings
 * (hand-entered en/ur drafts and the machine-translated duaMeaning_* of every locale) and the ritual instruction notes
 * (Umrah step tips, Raml / green-light notes, Sa'i leg wording, counter notes; en hand-written, ar/ur AI drafts). Owner decision 2026-12-08, item 5: unreviewed rulings "may remain in
 * clearly identified internal review fixtures, never as approved user guidance".
 *
 * Release builds: metro.config.js (scripts/releaseContentResolver.js) resolves every request for this directory to
 * src/content/stubs/internalReviewContent.js, which has the same export names with empty values. Only a build made
 * with HAJJ_CONTENT_CHANNEL=internal-review contains this text. Import only this index, never the files below it.
 */
export { FIQH_RULINGS_DATA, FIQH_I18N_KEYS, type FiqhKeyMap } from './fiqhRulings';
export { REVIEW_RULING_STRINGS } from './rulingStrings';
// ISL fix r2 (R2-1): du'a text and meanings of every locale, and the ritual instruction notes.
export { REVIEW_DUA_TEXT, type ReviewDuaText } from './duaText';
export { REVIEW_DUA_MEANINGS } from './duaMeanings';
export { REVIEW_NOTE_STRINGS } from './noteStrings';
// ISL fix r2 (R2-3): the keepsake card's du'a line.
export { REVIEW_STANDALONE_DUA_ARABIC } from './standaloneDuaArabic';
// ISL fix r4 (CR-1): the recitation / du'a audio claims and the everyayah credit (true only with the recordings).
export { REVIEW_RECITATION_CLAIM_STRINGS } from './recitationClaims';
