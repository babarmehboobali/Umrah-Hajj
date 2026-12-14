/**
 * ISL fix r1 (D3): release builds resolve src/content/internalReview to this module (see
 * scripts/releaseContentResolver.js and metro.config.js), so no unreviewed fiqh ruling or Common Mistakes text is
 * compiled into a public bundle. Same export names as src/content/internalReview/index.ts, all empty.
 */
module.exports = {
  FIQH_RULINGS_DATA: [],
  FIQH_I18N_KEYS: {},
  REVIEW_RULING_STRINGS: {},
  // ISL fix r2 (R2-1)
  REVIEW_DUA_TEXT: {},
  REVIEW_DUA_MEANINGS: {},
  REVIEW_NOTE_STRINGS: {},
  REVIEW_STANDALONE_DUA_ARABIC: {},
  // ISL fix r4 (CR-1)
  REVIEW_RECITATION_CLAIM_STRINGS: {},
};
