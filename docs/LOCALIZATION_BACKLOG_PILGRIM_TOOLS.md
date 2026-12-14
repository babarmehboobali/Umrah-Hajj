# Localization backlog — pilgrim worship tools (ISL isolated stage, 2026-12-08)

Branch `feature/pilgrim-tools-isolated-2026-12-08`. Isolated, not integrated. CONTENT REVIEW PENDING.

Directive §7: a machine-generated or AI-drafted translation is never presented as verified. This file tracks every
string added by this stage and the religious-text strings whose localization is known to be incomplete or wrong.
`__tests__/islLocalizationBacklog.test.ts` keeps section 1 in step with `src/i18n/pilgrimToolsStrings.ts`.

## 1. New UI strings (`src/i18n/pilgrimToolsStrings.ts`)

Convention: small table (en complete; ar and ur drafted; every other language falls back to English), as in
`bridgeChipStatus.ts` / `qaPolish1201.ts`. The ar and ur drafts were written by the developer agent (an AI). They are
**not reviewed by a native speaker** and need review before release.

English fallback (no translation yet) for: `fa`, `ps`, `sd`, `id`, `ms`, `bn`, `tr`, `fr`, `de`, `es`, `ru`, `uz`, `ha`, `sw`, `zh`, `hi`, `ta`, `ml`, `az`, `kk`, `sq`, `bs`, `so`.

| Key | English | ar | ur | other 23 languages |
|---|---|---|---|---|
| `reviewAwaitingBanner` | AWAITING RELIGIOUS REVIEW — for orientation only. Follow your scholar or group guide. | AI draft | AI draft | English fallback |
| `fiqhHiddenInRelease` | Rulings of the schools are awaiting review by a qualified scholar and are not shown in this version. Ask your scholar or group guide about your own case. | AI draft | AI draft | English fallback |
| `duaMeaningFallbackNote` | Meaning shown in English: the translation into your language is awaiting review. | AI draft | AI draft | English fallback |
| `contentHiddenUntilReviewed` | This content is awaiting religious review. It is hidden until a qualified scholar has reviewed it. Please ask your scholar or group guide. | AI draft | AI draft | English fallback |
| `recitationEmptyTitle` | No recitation installed | AI draft | AI draft | English fallback |
| `recitationEmptyBody` | This version includes no recitation audio. A recitation pack will be offered here only after a licence for the recording is confirmed. Please read the Arabic text. | AI draft | AI draft | English fallback |
| `recitationPackSlot` | Recitation pack (not available yet) | AI draft | AI draft | English fallback |
| `recitationPackSlotA11y` | Recitation pack, not available yet | AI draft | AI draft | English fallback |
| `recitationFooterNone` | Du’as are shown as text. No recitation audio is included in this version. | AI draft | AI draft | English fallback |
| `counterLimitManual` | This counter only records the taps you make. It does not know where you are and cannot check your Tawaf or Sa’i. | AI draft | AI draft | English fallback |
| `counterLimitSensor` | The sensor estimate is advisory only. Compass and step detection are unreliable in crowds, in a wheelchair, on upper floors and with the phone in a pocket. | AI draft | AI draft | English fallback |
| `counterA11yTawaf` | Tawaf, circuit {done} of 7 recorded | AI draft | AI draft | English fallback |
| `counterA11ySai` | Sa’i, length {done} of 7 recorded | AI draft | AI draft | English fallback |
| `counterRemaining` | {left} left | AI draft | AI draft | English fallback |
| `counterLastTap` | Last tap at {time} | AI draft | AI draft | English fallback |
| `counterResumeTitle` | Saved count found | AI draft | AI draft | English fallback |
| `counterResumeBody` | The app was closed during {ritual}. Saved count: {count} of 7. Is this still correct? | AI draft | AI draft | English fallback |
| `counterResumeKeep` | Yes, continue | AI draft | AI draft | English fallback |
| `counterResumeReset` | Start again from 0 | AI draft | AI draft | English fallback |
| `counterDuplicateIgnored` | Already counted. Wait a moment before the next tap. | AI draft | AI draft | English fallback |
| `sensorEstimateLine` | Sensor estimate: about {laps} (advisory) | AI draft | AI draft | English fallback |
| `sensorEstimateUse` | Use estimate | AI draft | AI draft | English fallback |
| `sensorEstimateUseA11y` | Add one round from the sensor estimate. You confirm it. | AI draft | AI draft | English fallback |
| `qiblaStateUncalibrated` | Compass not calibrated. Move the phone in a figure-of-eight. | AI draft | AI draft | English fallback |
| `qiblaStateCalibrating` | Calibrating… keep moving the phone in a figure-of-eight. | AI draft | AI draft | English fallback |
| `qiblaStateLowAccuracy` | Low compass accuracy. | AI draft | AI draft | English fallback |
| `qiblaStateAccuracyUnknown` | Compass accuracy unknown: this phone does not report it. Treat the direction as approximate and check it against a known direction. | AI draft | AI draft | English fallback |
| `qiblaStateInterference` | Magnetic interference nearby (metal, magnets, vehicles or other phones). Move away and try again. | AI draft | AI draft | English fallback |
| `qiblaStateOk` | Compass ready. | AI draft | AI draft | English fallback |
| `qiblaStateUnavailable` | No compass on this phone. Use the bearing in degrees with a known direction. | AI draft | AI draft | English fallback |
| `qiblaUncertainty` | Uncertainty about ±{deg}° | AI draft | AI draft | English fallback |
| `qiblaUncertaintyUnknown` | Uncertainty unknown | AI draft | AI draft | English fallback |
| `qiblaCalibrateBtn` | Calibrate compass | AI draft | AI draft | English fallback |
| `qiblaLimitMagnetic` | Direction is calculated from your location; the compass shows magnetic north and can be wrong near metal, magnets, vehicles or other phones. Hold the phone flat. | AI draft | AI draft | English fallback |
| `qiblaLimitTrueNorth` | Direction is calculated from your location; this phone reports a true-north heading, which can still be wrong near metal, magnets, vehicles or other phones. Hold the phone flat. | AI draft | AI draft | English fallback |
| `qiblaFaceKaaba` | You are at Masjid al-Haram: face the Kaaba. | AI draft | AI draft | English fallback |
| `qiblaNoLocation` | No location yet. The direction below is from Masjid an-Nabawi, not from where you are. | AI draft | AI draft | English fallback |
| `prayerMethodUmmAlQura` | Umm al-Qura (Makkah) | AI draft | AI draft | English fallback |
| `prayerAsrStandard` | Asr: Shafi’i, Maliki, Hanbali | AI draft | AI draft | English fallback |
| `prayerAsrHanafi` | Asr: Hanafi | AI draft | AI draft | English fallback |
| `prayerRamadanIsha` | Ramadan: Isha 120 minutes after Maghrib (Umm al-Qura) | AI draft | AI draft | English fallback |
| `prayerCalculatedNote` | Calculated times — follow the adhan of the Haram or your local mosque. | AI draft | AI draft | English fallback |
| `prayerRamadanAuto` | Auto (Hijri calendar) | AI draft | AI draft | English fallback |
| `prayerRamadanOn` | Always on | AI draft | AI draft | English fallback |
| `prayerRamadanOff` | Off | AI draft | AI draft | English fallback |
| `hijriUmmAlQuraLabel` | Hijri (Umm al-Qura): {date} | AI draft | AI draft | English fallback |
| `hijriApproxLabel` | Hijri (approximate): {date} | AI draft | AI draft | English fallback |
| `hijriAdjust` | Adjust Hijri date: {offset} day | AI draft | AI draft | English fallback |
| `hijriAdjustMinus` | Hijri date minus 1 day | AI draft | AI draft | English fallback |
| `hijriAdjustPlus` | Hijri date plus 1 day | AI draft | AI draft | English fallback |
| `hijriLimitation` | Calculated date. Official dates, including the Hajj days, are announced by the Saudi authorities after moon sighting and can differ by a day. | AI draft | AI draft | English fallback |
| `checklistTitle` | My worship checklist | AI draft | AI draft | English fallback |
| `checklistSubtitle` | Your own private list. Stored only on this phone. | AI draft | AI draft | English fallback |
| `checklistAddPlaceholder` | Add an item | AI draft | AI draft | English fallback |
| `checklistAddBtn` | Add | AI draft | AI draft | English fallback |
| `checklistRemove` | Remove {item} | AI draft | AI draft | English fallback |
| `checklistDoneA11y` | {item}, done | AI draft | AI draft | English fallback |
| `checklistNotDoneA11y` | {item}, not done | AI draft | AI draft | English fallback |
| `checklistEmpty` | No items yet. Add your own reminders, for example intentions, du’as to read or people to pray for. | AI draft | AI draft | English fallback |
| `checklistProgress` | {done} of {total} done | AI draft | AI draft | English fallback |
| `checklistClearDone` | Remove completed items | AI draft | AI draft | English fallback |
| `checklistRemovedOne` | Removed: {item} | AI draft | AI draft | English fallback |
| `checklistRemovedMany` | Removed {count} completed items | AI draft | AI draft | English fallback |
| `checklistUndo` | Undo | AI draft | AI draft | English fallback |
| `checklistUndoA11y` | Undo the removal and put the items back | AI draft | AI draft | English fallback |
| `checklistUndoFull` | Undo is not available: the list already has the most items it can hold ({max}). Remove an item first. | AI draft | AI draft | English fallback |
| `schoolSelectorTitle` | School of fiqh | AI draft | AI draft | English fallback |
| `schoolSunniFour` | Sunni (Hanafi, Shafi’i, Maliki, Hanbali) | AI draft | AI draft | English fallback |
| `schoolJafari` | Ja’fari (Shia) | AI draft | AI draft | English fallback |
| `schoolJafariPending` | Ja’fari guidance will be added only from properly sourced material after review by a qualified Ja’fari scholar. Not available yet. | AI draft | AI draft | English fallback |

## 1b. Ritual instruction notes moved to the internal review fixtures (ISL fix r2, R2-1)

These nine strings were in section 1. They are ritual instruction notes (manifest `ritual-note:*`), so they now live,
unchanged, in `src/content/internalReview/noteStrings/{en,ar,ur}.ts`, which a release bundle replaces with an empty
stub. The en text is hand-written; ar and ur are AI drafts, **not reviewed by a native speaker**; other languages use
the English text in the internal review build.

- `tawafRamlNote` — Raml: in the first three circuits of a Tawaf that is followed by Sa’i (such as the Umrah Tawaf), men walk briskly with short steps. Not for women. Schools differ on details.
- `saiGreenLightNote` — Green lights: between the green markers of the Mas’a, men walk briskly; women walk at a normal pace.
- `counterLimitTapWhenTawaf` — Tap once at the end of each circuit, when you reach the Black Stone line again.
- `counterLimitTapWhenSai` — Tap once at the end of each length, when you reach the far hill.
- `counterLimitUnsure` — If you are unsure of the count, follow your scholar’s guidance.
- `saiLegSafaToMarwa` — Length {n}: Safa → Marwa
- `saiLegMarwaToSafa` — Length {n}: Marwa → Safa
- `saiStartsAtSafa` — Sa’i starts at Safa. The 7th length ends at Marwa.
- `saiComplete` — 7 lengths recorded. The 7th length ends at Marwa.

## 2. Religious-text strings: not shown, partly localized or known wrong

| Item | Where | Status | Needed |
|---|---|---|---|
| `duaMeaning_*` (27 keys) in the 24 locales other than en/ur | `src/content/internalReview/duaMeanings/*.ts` (moved unchanged from `src/i18n/locales/*.ts` in ISL fix r2) | Machine translated (changelogs 11.6.0–11.9.0). Not in a release bundle (internal review fixture, empty stub in release); a meaning appears in release only once approved. Kept for the internal review build. | Translation from a reviewed source per language, or reviewer-checked translation. |
| `duaMeaning_sai_safa` in the 24 locales other than en/ur | `src/content/internalReview/duaMeanings/*.ts` | Known mismatch with the Arabic (most add "I begin with what Allah began with"; zh adds the rest of 2:158). Not shown in any build; corrected English shown instead (ISL-OD-6). en/ur corrected. | Re-translate the ayah fragment only, after review. |
| `fiqh_*` keys (15 rulings x 4 schools + question, pill, reference) in all 26 locales | `src/i18n/locales/*.ts` | Unreviewed rulings; non-English text machine translated. Excluded from release builds (ISL-OD-1); kept for the internal review build. | Qualified comparative-fiqh review (OWNER ACTION), then translation. |
| `tawafGreenLightNote` (26 locales) | `src/content/internalReview/noteStrings/*.ts` (moved in ISL fix r2) | Retired, no longer shown: it called the Sa'i brisk walk "Raml". Replaced by `saiGreenLightNote` and `tawafRamlNote` (section 1b). Kept, not deleted; not in a release bundle. | Remove in a later clean-up, or keep unused. |
| `tawafRoundsA11y` (26 locales) | `src/i18n/locales/*.ts` | No longer used by the Tawaf screen (replaced by `counterA11yTawaf` / `counterA11ySai`). Kept. | None. |
| `quranRecitationFooter` (26 locales) | `src/i18n/locales/*.ts` | Shown only when a recording is bundled (internal review build); release shows `recitationFooterNone`. | Replace the credit when a licensed recitation exists. |
| `plannedPackDuaTranslationsContent1` (26 locales) and `src/engines/packCatalog.ts` 'dua-translations-26' | planned pack list | Says Tanzil translations are an "open licence"; they are non-commercial only (PROVENANCE-REGISTER §3). The pack is a greyed-out plan; manifest marks it EXCLUDED. Text not changed in this stage. | Correct the wording in all locales before the pack is ever offered. |
| Ritual guide strings (`umrahStep*Tip`, `mistake_*`) | `src/content/internalReview/noteStrings/*.ts` and `rulingStrings/*.ts` (step titles stay in `src/i18n/locales/*.ts`) | Unsourced, unreviewed; machine translated outside en/ur. Text unchanged; moved out of the release bundle (ISL fix r1 D3, fix r2 R2-1). | Religious review (HAJJ-UMRAH-GUIDE-SOURCES.md). |
