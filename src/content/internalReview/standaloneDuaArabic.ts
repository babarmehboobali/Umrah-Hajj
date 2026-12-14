/**
 * ISL fix r2 (R2-3): INTERNAL REVIEW FIXTURE. Du'a Arabic shown outside the du'a list, moved unchanged from
 * src/components/PilgrimageKeepsakeCard.tsx. AWAITING RELIGIOUS REVIEW. Release builds never contain this file; the card
 * shows the line only when `dua-arabic:keepsake-taqabbal` is approved (then from src/content/approvedContent.ts).
 */
export const REVIEW_STANDALONE_DUA_ARABIC: Record<string, string> = {
  'keepsake-taqabbal': 'تَقَبَّلَ اللَّهُ مِنَّا وَمِنْكُمْ',
};
