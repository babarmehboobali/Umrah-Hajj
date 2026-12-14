/**
 * ISL fix r1 (D3): INTERNAL REVIEW FIXTURE. The per-madhhab fiqh rulings, moved unchanged from src/data/fiqhDatabase.ts,
 * and the string keys of their translations (./rulingStrings). AWAITING RELIGIOUS REVIEW; never approved user
 * guidance (owner decision 2026-12-08, items 4 and 5). Release builds never contain this file: metro.config.js
 * resolves src/content/internalReview to an empty stub, so the text is excluded at build level, not only hidden.
 */
import type { FiqhRuling, Madhhab } from '@/types';

export const FIQH_RULINGS_DATA: FiqhRuling[] = [
  {
    id: 'wudu-tawaf',
    category: 'wudu',
    urgentPill: 'Broke Wudu in Tawaf',
    question: 'What if I break my Wudu in the middle of Tawaf (e.g., on Round 4)?',
    rulings: {
      hanafi:
        'Stop immediately, go renew Wudu, and resume from the start of the round you stopped on (or restart from Round 1 if preferred—restarting is recommended if fewer than 4 rounds were completed). No Dam is due once completed with Wudu.',
      shafii:
        'Your Tawaf is paused until you renew Wudu. Return to the exact point where Wudu broke (or restart that circuit from Hajar al-Aswad to be certain) and complete the remaining rounds.',
      maliki:
        'Breaking Wudu invalidates the ongoing Tawaf in the Maliki school. Renew Wudu and begin a fresh 7-round Tawaf from Hajar al-Aswad.',
      hanbali:
        'The stronger relied-upon Hanbali position requires restarting Tawaf after renewing Wudu; another recognized Hanbali narration permits resuming from the exact spot after a brief break.',
    },
    reference: 'Al-Mughni; Radd al-Muhtar; Al-Majmu’',
    keywords: ['wudu', 'ablution', 'broke', 'tawaf', 'round', 'bathroom', 'purity'],
  },
  {
    id: 'lost-count-tawaf',
    category: 'tawaf',
    urgentPill: 'Unsure of Round Count',
    question: 'I lost count during Tawaf or Sa’i—am I on Round 5 or Round 6?',
    rulings: {
      hanafi:
        'If this is a rare occurrence, build on your strongest conviction; if completely unsure, take the lower number (5) so you are certain all 7 circuits are fulfilled.',
      shafii:
        'Always build upon certainty, which is the lower number (5), and complete the remaining rounds until 7 are definitely done.',
      maliki:
        'Act on the lower number (certainty) and add what remains to reach 7. Ignoring doubts applies only to someone afflicted with chronic obsessive doubt (waswasah).',
      hanbali:
        'Build upon the lesser number (5) because the 6th round is unverified, and finish cleanly through Round 7.',
    },
    reference: 'Sahih Muslim (certainty over doubt principle)',
    keywords: ['count', 'lost', 'forgot', 'round', 'lap', '5 or 6', 'doubt', 'unsure'],
  },
  {
    id: 'wudu-sai',
    category: 'sai',
    urgentPill: 'Wudu During Sa’i',
    question: 'Do I need Wudu to continue Sa’i between Safa and Marwa?',
    rulings: {
      hanafi:
        'Wudu is Sunnah (recommended) during Sa’i, not a condition of validity. If Wudu breaks during Sa’i, you may continue without penalty.',
      shafii:
        'Ritual purity (Wudu) is recommended for Sa’i but not obligatory; breaking Wudu does not invalidate Sa’i.',
      maliki:
        'Sa’i remains valid without Wudu, though performing it in a state of Wudu is strongly preferred.',
      hanbali:
        'Sa’i is valid without Wudu; you may keep walking between Safa and Marwa without needing to leave the corridor.',
    },
    reference: 'Consensus of the Four Schools on Sa’i purity',
    keywords: ['sai', 'safa', 'marwa', 'wudu', 'purity', 'ablution'],
  },
  {
    id: 'ihram-perfume-soap',
    category: 'dam',
    urgentPill: 'Perfume / Stitched Clothes',
    question: 'I accidentally used scented soap, applied perfume, or wore stitched clothes in Ihram.',
    rulings: {
      hanafi:
        'Remove/wash off immediately. In the Hanafi school, forgetfulness still carries expiation: minor/brief violation (<12 hrs or small area) incurs Sadaqah (feeding one needy person); wearing stitched clothing, covering the head, or perfuming a full limb for a full day/night incurs Dam (a sheep in Haram).',
      shafii:
        'If done purely out of forgetfulness or ignorance, remove/wash immediately—there is NO sin and NO Dam/Fidyah due.',
      maliki:
        'Remove immediately. No sin for forgetfulness, though Fidyah (fast 3 days, feed 6 needy people, or sacrifice a sheep) applies for covering the head or wearing stitched garments.',
      hanbali:
        'If done out of genuine forgetfulness or ignorance, remove immediately and wash off perfume; the relied-upon view of many Hanbali scholars holds no Fidyah is required for accidental perfume or clothing.',
    },
    reference: 'Quran 2:196; Al-Mabsut; Al-Minhaj (ask your scholar)',
    keywords: ['ihram', 'dam', 'fidyah', 'perfume', 'soap', 'stitched', 'head', 'penalty', 'mistake'],
  },
  {
    id: 'passed-miqat-without-ihram',
    category: 'dam',
    urgentPill: 'Passed Miqat Without Ihram',
    question: 'What if I crossed the Miqat (by air or land) without entering Ihram?',
    rulings: {
      hanafi:
        'If you return to the Miqat before starting Tawaf and enter Ihram there, no Dam is due. If you enter Ihram from inside the Miqat without returning, Dam (a sacrificial animal in the Haram) is generally required.',
      shafii:
        'Return to the Miqat if possible before beginning rituals to avoid Dam. If you cannot return and assume Ihram past the Miqat, Dam applies.',
      maliki:
        'Returning to the Miqat before starting Tawaf waives Dam; otherwise Dam is required for crossing the Miqat without Ihram.',
      hanbali:
        'If you return to the Miqat before starting Tawaf, no Dam is required; if you enter Ihram past the Miqat without returning, Dam is due (whether crossed intentionally or forgetfully).',
    },
    reference: 'Al-Mughni; Bada’i al-Sana’i (ask your scholar)',
    keywords: ['miqat', 'plane', 'flight', 'ihram', 'crossed', 'passed', 'dam', 'boundary'],
  },
  {
    id: 'cut-hair-nails-ihram',
    category: 'dam',
    urgentPill: 'Cut Hair or Nails in Ihram',
    question: 'I cut hair or trimmed nails while still in Ihram before Halq/Taqsir.',
    rulings: {
      hanafi:
        'Cutting 3 or more hairs or trimming a full hand/foot of nails generally requires Dam; fewer than 3 hairs or a single nail incurs Sadaqah (feeding one needy person per hair/nail, capped at Dam).',
      shafii:
        'One hair or nail requires feeding 1 mudd of staple food; two requires 2 mudds; three or more hairs/nails incurs full Fidyah (fast 3 days, feed 6 needy people, or sacrifice a sheep).',
      maliki:
        'Removing hair or nails for comfort/grooming incurs Fidyah (fast 3 days, feed 6 needy people, or sacrifice a sheep); removing a broken nail that causes harm has no penalty.',
      hanbali:
        'One hair/nail requires feeding 1 needy person; two requires feeding 2; three or more incurs Fidyah (fast 3 days, feed 6 needy people, or sacrifice a sheep).',
    },
    reference: 'Quran 2:196; Al-Majmu’; Al-Kafi (ask your scholar)',
    keywords: ['hair', 'nail', 'nails', 'cut', 'trimmed', 'ihram', 'dam', 'fidyah'],
  },
  {
    id: 'missed-jamarat-or-mina',
    category: 'dam',
    urgentPill: 'Missed Jamarat / Mina',
    question: 'What if I missed stoning a Jamarat pillar, stoned out of order, or missed a night in Mina?',
    rulings: {
      hanafi:
        'Missed stoning on Days 10–12 can be made up before sunset of the 13th; if left unstoned past the days of Tashreeq, Dam is generally due for leaving a Wajib. Overnight stay in Mina is Sunnah Mu’akkadah (no Dam if missed, though disliked without excuse).',
      shafii:
        'Missed stoning from Day 10, 11, or 12 can be made up later during the days of Tashreeq in order (Sughra → Wusta → Aqabah). Leaving a pillar unstoned or missing Mina nights without valid excuse carries expiation—ask your scholar for exact counts.',
      maliki:
        'Stoning out of order or missing pebbles requires repeating in sequence during Tashreeq; if missed completely or if Mina overnight stay is skipped without excuse, Dam applies—consult a scholar.',
      hanbali:
        'Missed stoning can be made up before sunset on the 13th in proper pillar sequence. Leaving stoning completely or skipping most of the Mina nights without valid excuse requires Dam—ask your scholar.',
    },
    reference: 'Al-Mughni; Radd al-Muhtar (ask your scholar)',
    keywords: ['jamarat', 'pebble', 'stoning', 'mina', 'night', 'missed', 'order', 'dam', 'tashreeq'],
  },
  {
    id: 'women-menstruation-tawaf',
    category: 'women',
    urgentPill: 'Period During Hajj/Umrah',
    question: 'What if a woman gets her period before Tawaf al-Umrah or Tawaf al-Ifadah?',
    rulings: {
      hanafi:
        'Stay in Ihram and perform all other rites (Arafat, Muzdalifah, Jamarat, Sa’i in Hajj after Tawaf). Delay Tawaf until your period ends and you perform Ghusl. Never perform Tawaf while menstruating.',
      shafii:
        'Remain in Ihram and complete all standing and stoning rites; delay Tawaf al-Ifadah until purity and Ghusl. If your return flight cannot be changed, consult a qualified scholar immediately.',
      maliki:
        'Continue all non-Masjid rites of Hajj normally; postpone Tawaf until Ghusl after menstruation ends. Speak with your Mutawwif or scholar if departure is imminent.',
      hanbali:
        'Do everything the pilgrim does except Tawaf around the Kaaba until you become pure and perform Ghusl (Sahih al-Bukhari 1650). Tawaf al-Wada is waived for a menstruating woman.',
    },
    reference: 'Sahih al-Bukhari 1650; Sahih Muslim 1211',
    keywords: ['women', 'period', 'menstruation', 'hayd', 'tawaf', 'ifadah', 'wada', 'ghusl'],
  },
  {
    id: 'women-ihram-dress-mahram',
    category: 'women',
    urgentPill: 'Women’s Ihram & Mahram',
    question: 'What are the rules for women’s Ihram clothing and Mahram travel?',
    rulings: {
      hanafi:
        'Women wear ordinary modest, stitched clothing of any colour (white is not required). Do not wear a fitted face-veil (niqab) or gloves in Ihram; a head-cloth may be draped loosely over the face when passing men.',
      shafii:
        'Any modest, non-perfumed clothing is valid; avoid niqab and gloves while in Ihram. Travel/Mahram requirements follow classical journey rules alongside current official entry regulations.',
      maliki:
        'Modest everyday garments of any colour are permitted; keep face and hands uncovered by fitted niqab/gloves in Ihram, lowering a loose veil if needed.',
      hanbali:
        'Women wear their normal modest attire without niqab or gloves (Sahih al-Bukhari 1838). Official visa/Mahram travel rules vary by country and current Ministry regulations—verify with your operator.',
    },
    reference: 'Sahih al-Bukhari 1838; Official Pilgrim Guidance',
    keywords: ['women', 'woman', 'niqab', 'gloves', 'clothes', 'white', 'mahram', 'travel'],
  },
  {
    id: 'wheelchair-elderly',
    category: 'elderly',
    urgentPill: 'Wheelchair / Elderly',
    question: 'Can an elderly or fatigued pilgrim perform Tawaf and Sa’i by wheelchair or electric cart?',
    rulings: {
      hanafi:
        'Permissible with a valid excuse (age, illness, severe fatigue) with zero penalty. The person pushing also counts their own Tawaf if they intend it.',
      shafii:
        'Completely valid. The Prophet (PBUH) performed Tawaf riding his camel. Both the rider and pusher receive valid Tawaf if both intend it.',
      maliki:
        'Valid whenever walking causes hardship. Use the dedicated 1st-floor or mezzanine electric cart tracks to stay safe.',
      hanbali:
        'Fully valid with no Dam required. Electric scooters on the mezzanine Mas’a and upper Tawaf levels satisfy both pillars completely.',
    },
    reference: 'Sahih al-Bukhari 1612',
    keywords: ['wheelchair', 'elderly', 'scooter', 'cart', 'tired', 'old', 'mother', 'father', 'accessibility'],
  },
  {
    id: 'hijr-ismail',
    category: 'tawaf',
    urgentPill: 'Walked Inside Hateem',
    question: 'What if I accidentally walked inside Hijr Ismail (the semi-circular Hateem wall)?',
    rulings: {
      hanafi:
        'That specific round is incomplete because Hijr Ismail is part of the Kaaba. Repeat that single round outside the curved wall.',
      shafii:
        'Walking through Hijr Ismail invalidates that circuit. Repeat that circuit passing around the outside of the curved wall.',
      maliki:
        'That round does not count; add one extra complete circuit passing outside the Hijr Ismail wall.',
      hanbali:
        'That circuit is invalid because you passed through the Kaaba itself. Simply perform one additional full circuit outside the wall.',
    },
    reference: 'Unanimous across all four schools',
    keywords: ['hijr', 'ismail', 'hateem', 'wall', 'kaaba', 'inside', 'tawaf'],
  },
  {
    id: 'hair-trim-halq',
    category: 'ihram',
    urgentPill: 'Halq / Taqsir Rules',
    question: 'How much hair must men and women trim to exit Ihram after Sa’i?',
    rulings: {
      hanafi:
        'Men: shaving the entire head (Halq) is superior; trimming (Taqsir) must cut at least a fingertip length (~2 cm) from at least one-quarter of the head (all over is Sunnah). Women: gather hair and trim a fingertip length from the ends.',
      shafii:
        'Minimum validity is cutting at least 3 hairs, though trimming evenly across the entire head (or full shave for men) is strongly recommended Sunnah.',
      maliki:
        'Men must shave or trim evenly across the ENTIRE head (cutting only one spot is insufficient). Women trim a fingertip length from the ends.',
      hanbali:
        'Men must shave or shorten hair evenly across the whole head. Women trim roughly a fingertip length (~1–2 cm) from the tips of their hair.',
    },
    reference: 'Sahih al-Bukhari 1727; Al-Kafi',
    keywords: ['hair', 'halq', 'taqsir', 'shave', 'trim', 'cut', 'exit', 'ihram', 'barber'],
  },
  {
    id: 'arafat-boundary-time',
    category: 'hajj',
    urgentPill: 'Arafat Boundary & Time',
    question: 'What are the valid boundaries and time window for standing at Arafat (Wuquf)?',
    rulings: {
      hanafi:
        'Wuquf is the supreme pillar of Hajj: being anywhere inside the official Arafat boundaries (excluding Wadi Uranah) even briefly between Dhuhr on 9 Dhul Hijjah and Fajr on 10 Dhul Hijjah fulfills the pillar; staying until after sunset is Wajib (leaving before sunset without return incurs Dam).',
      shafii:
        'Any moment inside Arafat boundaries from Dhuhr on the 9th until Fajr of the 10th fulfills the Rukn; remaining until after sunset is Sunnah Mu’akkadah.',
      maliki:
        'Being present inside Arafat during the night of the 10th (after sunset of the 9th until Fajr) is essential for validity; standing during the afternoon of the 9th is obligatory and leaving before sunset requires Dam unless one returns.',
      hanbali:
        'Wuquf is valid from Fajr of the 9th (according to the Hanbali school) until Fajr of the 10th inside Arafat; anyone who stands during the day must remain until after sunset or incur Dam.',
    },
    reference: 'Sunan al-Tirmidhi 889; Al-Mughni; Bada’i al-Sana’i',
    keywords: ['arafat', 'arafah', 'wuquf', 'boundary', 'uranah', 'sunset', 'time', 'pillar', '9 dhul hijjah'],
  },
  {
    id: 'muzdalifah-weak-elderly',
    category: 'elderly',
    urgentPill: 'Muzdalifah for Elderly/Weak',
    question: 'Can elderly, sick, or women pilgrims leave Muzdalifah early before Fajr?',
    rulings: {
      hanafi:
        'The Wajib time of Muzdalifah is between Fajr and sunrise on 10 Dhul Hijjah; however, women, elderly, sick pilgrims, and their caregivers are excused from staying until Fajr due to crowding/hardship and incur NO Dam when leaving early.',
      shafii:
        'Staying in Muzdalifah past Islamic midnight (halfway between Maghrib and Fajr) fulfills the obligation; leaving after midnight is permitted for all pilgrims and especially recommended for the weak and elderly.',
      maliki:
        'Stopping in Muzdalifah at least for the duration needed to offload luggage, pray Maghrib/Isha, and eat is obligatory; remaining until Fajr is Sunnah, so elderly/weak pilgrims may proceed after a brief stop without penalty.',
      hanbali:
        'Passing midnight in Muzdalifah satisfies the requirement, and weak/elderly pilgrims and their companions are explicitly permitted to leave after midnight to stone Jamrat al-Aqabah early.',
    },
    reference: 'Sahih al-Bukhari 1676; Sahih Muslim 1293',
    keywords: ['muzdalifah', 'elderly', 'weak', 'women', 'midnight', 'fajr', 'leave early', 'crowds'],
  },
  {
    id: 'women-covering-face-feet-ihram',
    category: 'women',
    urgentPill: 'Covering Face & Feet (Women)',
    question: 'What are the rules for covering the face and feet for women during Ihram?',
    rulings: {
      hanafi:
        'A woman in Ihram must not wear a fitted face-veil (niqab) or gloves; if she wishes to screen her face near non-mahram men, she drapes a loose cloth from her head without tying it to the face. Covering the feet with socks/shoes is permitted and recommended in Hanafi fiqh.',
      shafii:
        'Do not wear a stitched/fitted niqab or gloves in Ihram; a woman may lower a loose outer veil over her face without pressing it onto her skin when needed. Covering the feet with socks/footwear is permissible.',
      maliki:
        'Keep the face and hands uncovered by fitted niqab/gloves in Ihram, using a loose drape only when passing non-mahram men. Wearing socks/shoes to cover the feet is valid in Ihram.',
      hanbali:
        'A woman in Ihram avoids niqab and gloves (Sahih al-Bukhari 1838) and lowers a loose cloth from her head over her face when non-mahram men are near (Sunan Abi Dawud 1833). Covering the feet with socks or shoes is completely permissible.',
    },
    reference: 'Sahih al-Bukhari 1838; Sunan Abi Dawud 1833',
    keywords: ['women', 'face', 'feet', 'socks', 'shoes', 'niqab', 'veil', 'gloves', 'ihram'],
  },
];

export type FiqhKeyMap = {
  urgentPill: string;
  question: string;
  rulings: Record<Madhhab, string>;
  reference: string;
};

export const FIQH_I18N_KEYS: Record<string, FiqhKeyMap> = {
  'wudu-tawaf': {
    urgentPill: 'fiqh_wudu_tawaf_pill',
    question: 'fiqh_wudu_tawaf_q',
    rulings: {
      hanafi: 'fiqh_wudu_tawaf_hanafi',
      shafii: 'fiqh_wudu_tawaf_shafii',
      maliki: 'fiqh_wudu_tawaf_maliki',
      hanbali: 'fiqh_wudu_tawaf_hanbali',
    },
    reference: 'fiqh_wudu_tawaf_ref',
  },
  'lost-count-tawaf': {
    urgentPill: 'fiqh_lost_count_tawaf_pill',
    question: 'fiqh_lost_count_tawaf_q',
    rulings: {
      hanafi: 'fiqh_lost_count_tawaf_hanafi',
      shafii: 'fiqh_lost_count_tawaf_shafii',
      maliki: 'fiqh_lost_count_tawaf_maliki',
      hanbali: 'fiqh_lost_count_tawaf_hanbali',
    },
    reference: 'fiqh_lost_count_tawaf_ref',
  },
  'wudu-sai': {
    urgentPill: 'fiqh_wudu_sai_pill',
    question: 'fiqh_wudu_sai_q',
    rulings: {
      hanafi: 'fiqh_wudu_sai_hanafi',
      shafii: 'fiqh_wudu_sai_shafii',
      maliki: 'fiqh_wudu_sai_maliki',
      hanbali: 'fiqh_wudu_sai_hanbali',
    },
    reference: 'fiqh_wudu_sai_ref',
  },
  'ihram-perfume-soap': {
    urgentPill: 'fiqh_ihram_perfume_soap_pill',
    question: 'fiqh_ihram_perfume_soap_q',
    rulings: {
      hanafi: 'fiqh_ihram_perfume_soap_hanafi',
      shafii: 'fiqh_ihram_perfume_soap_shafii',
      maliki: 'fiqh_ihram_perfume_soap_maliki',
      hanbali: 'fiqh_ihram_perfume_soap_hanbali',
    },
    reference: 'fiqh_ihram_perfume_soap_ref',
  },
  'passed-miqat-without-ihram': {
    urgentPill: 'fiqh_passed_miqat_without_ihram_pill',
    question: 'fiqh_passed_miqat_without_ihram_q',
    rulings: {
      hanafi: 'fiqh_passed_miqat_without_ihram_hanafi',
      shafii: 'fiqh_passed_miqat_without_ihram_shafii',
      maliki: 'fiqh_passed_miqat_without_ihram_maliki',
      hanbali: 'fiqh_passed_miqat_without_ihram_hanbali',
    },
    reference: 'fiqh_passed_miqat_without_ihram_ref',
  },
  'cut-hair-nails-ihram': {
    urgentPill: 'fiqh_cut_hair_nails_ihram_pill',
    question: 'fiqh_cut_hair_nails_ihram_q',
    rulings: {
      hanafi: 'fiqh_cut_hair_nails_ihram_hanafi',
      shafii: 'fiqh_cut_hair_nails_ihram_shafii',
      maliki: 'fiqh_cut_hair_nails_ihram_maliki',
      hanbali: 'fiqh_cut_hair_nails_ihram_hanbali',
    },
    reference: 'fiqh_cut_hair_nails_ihram_ref',
  },
  'missed-jamarat-or-mina': {
    urgentPill: 'fiqh_missed_jamarat_or_mina_pill',
    question: 'fiqh_missed_jamarat_or_mina_q',
    rulings: {
      hanafi: 'fiqh_missed_jamarat_or_mina_hanafi',
      shafii: 'fiqh_missed_jamarat_or_mina_shafii',
      maliki: 'fiqh_missed_jamarat_or_mina_maliki',
      hanbali: 'fiqh_missed_jamarat_or_mina_hanbali',
    },
    reference: 'fiqh_missed_jamarat_or_mina_ref',
  },
  'women-menstruation-tawaf': {
    urgentPill: 'fiqh_women_menstruation_tawaf_pill',
    question: 'fiqh_women_menstruation_tawaf_q',
    rulings: {
      hanafi: 'fiqh_women_menstruation_tawaf_hanafi',
      shafii: 'fiqh_women_menstruation_tawaf_shafii',
      maliki: 'fiqh_women_menstruation_tawaf_maliki',
      hanbali: 'fiqh_women_menstruation_tawaf_hanbali',
    },
    reference: 'fiqh_women_menstruation_tawaf_ref',
  },
  'women-ihram-dress-mahram': {
    urgentPill: 'fiqh_women_ihram_dress_mahram_pill',
    question: 'fiqh_women_ihram_dress_mahram_q',
    rulings: {
      hanafi: 'fiqh_women_ihram_dress_mahram_hanafi',
      shafii: 'fiqh_women_ihram_dress_mahram_shafii',
      maliki: 'fiqh_women_ihram_dress_mahram_maliki',
      hanbali: 'fiqh_women_ihram_dress_mahram_hanbali',
    },
    reference: 'fiqh_women_ihram_dress_mahram_ref',
  },
  'wheelchair-elderly': {
    urgentPill: 'fiqh_wheelchair_elderly_pill',
    question: 'fiqh_wheelchair_elderly_q',
    rulings: {
      hanafi: 'fiqh_wheelchair_elderly_hanafi',
      shafii: 'fiqh_wheelchair_elderly_shafii',
      maliki: 'fiqh_wheelchair_elderly_maliki',
      hanbali: 'fiqh_wheelchair_elderly_hanbali',
    },
    reference: 'fiqh_wheelchair_elderly_ref',
  },
  'hijr-ismail': {
    urgentPill: 'fiqh_hijr_ismail_pill',
    question: 'fiqh_hijr_ismail_q',
    rulings: {
      hanafi: 'fiqh_hijr_ismail_hanafi',
      shafii: 'fiqh_hijr_ismail_shafii',
      maliki: 'fiqh_hijr_ismail_maliki',
      hanbali: 'fiqh_hijr_ismail_hanbali',
    },
    reference: 'fiqh_hijr_ismail_ref',
  },
  'hair-trim-halq': {
    urgentPill: 'fiqh_hair_trim_halq_pill',
    question: 'fiqh_hair_trim_halq_q',
    rulings: {
      hanafi: 'fiqh_hair_trim_halq_hanafi',
      shafii: 'fiqh_hair_trim_halq_shafii',
      maliki: 'fiqh_hair_trim_halq_maliki',
      hanbali: 'fiqh_hair_trim_halq_hanbali',
    },
    reference: 'fiqh_hair_trim_halq_ref',
  },
  'arafat-boundary-time': {
    urgentPill: 'fiqh_arafat_boundary_time_pill',
    question: 'fiqh_arafat_boundary_time_q',
    rulings: {
      hanafi: 'fiqh_arafat_boundary_time_hanafi',
      shafii: 'fiqh_arafat_boundary_time_shafii',
      maliki: 'fiqh_arafat_boundary_time_maliki',
      hanbali: 'fiqh_arafat_boundary_time_hanbali',
    },
    reference: 'fiqh_arafat_boundary_time_ref',
  },
  'muzdalifah-weak-elderly': {
    urgentPill: 'fiqh_muzdalifah_weak_elderly_pill',
    question: 'fiqh_muzdalifah_weak_elderly_q',
    rulings: {
      hanafi: 'fiqh_muzdalifah_weak_elderly_hanafi',
      shafii: 'fiqh_muzdalifah_weak_elderly_shafii',
      maliki: 'fiqh_muzdalifah_weak_elderly_maliki',
      hanbali: 'fiqh_muzdalifah_weak_elderly_hanbali',
    },
    reference: 'fiqh_muzdalifah_weak_elderly_ref',
  },
  'women-covering-face-feet-ihram': {
    urgentPill: 'fiqh_women_covering_face_feet_ihram_pill',
    question: 'fiqh_women_covering_face_feet_ihram_q',
    rulings: {
      hanafi: 'fiqh_women_covering_face_feet_ihram_hanafi',
      shafii: 'fiqh_women_covering_face_feet_ihram_shafii',
      maliki: 'fiqh_women_covering_face_feet_ihram_maliki',
      hanbali: 'fiqh_women_covering_face_feet_ihram_hanbali',
    },
    reference: 'fiqh_women_covering_face_feet_ihram_ref',
  },
};
