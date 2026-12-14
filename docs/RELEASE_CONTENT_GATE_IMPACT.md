# Release content gate: impact on the next public build

**OWNER DECISION POINT.** This is a visible product change, recorded here so that it is not a hidden one.

Branch `feature/pilgrim-tools-isolated-2026-12-08` (isolated, not integrated). Fix r1 after the independent review
of 2026-12-08.

## What changed

The owner decision of 2026-12-08 says: "Keep religious text and restricted media behind explicit release-content
acceptance gates", and (item 4) a qualified Hajj/Umrah religious reviewer must approve instructional rulings,
Arabic–translation matching and school-specific content before publication. Applied literally, a public (release)
build now shows a religious text item only when its manifest entry is **APPROVED** by a named reviewer on a stated
date.

No reviewer has been appointed (OWNER ACTION REQUIRED), so nothing is approved. **The next public build will
therefore hide the existing du'a and guide text that it showed before:**

| Hidden in a release build until approved | Where it was shown | What the screen shows instead |
|---|---|---|
| Du'a Arabic text and transliteration (27 du'as) | Du'as screen, Tawaf / Sa'i screen | "This content is awaiting religious review…" notice |
| Du'a meanings in every language, English and Urdu included | Same | Same (a meaning appears only when that meaning is approved; otherwise the approved English meaning; otherwise none) |
| Umrah step tips (7 steps) | Tawaf screen step card | Step title stays; the tip is replaced by the notice |
| Raml note (Tawaf) and green-light note (Sa'i) | Tawaf screen | Not shown |
| Sa'i leg wording ("Length 1: Safa → Marwa", "starts at Safa", "ends at Marwa") | Counter card | Not shown; the counter is numeric ("3 / 7", "4 left") |
| Counter notes on when a circuit ends and what to do when unsure | Counter card | Not shown; the technical notes (the counter only records taps; the sensor is advisory) stay |
| Fiqh rulings of the four schools (15) | Fiqh guide, Hajj guides, search, urgent pills | Existing "rulings are awaiting review" notice (unchanged since ISL-OD-1) |
| Common Mistakes notes (20) | Tawaf screen, Hajj guides Women tab | "Hidden until reviewed" notice |
| Landmark 102 (Maqam Ibrahim) prayer guidance and landmark 121 (Masjid Quba) reward claim (ISL fix r2) | Map landmark directory, ziyarah list | Landmark name only |
| Hajj companion task sentences, days 8–13 (ISL fix r2) | Hajj companion day card | Day title, Hijri label and place, with the "awaiting religious review" notice; no task ticks |
| Day-10 order note on madhhab differences (ISL fix r2) | Hajj companion, day 10 | Not shown; the step titles of the order of rites stay |
| Keepsake card du'a line "تَقَبَّلَ اللَّهُ مِنَّا وَمِنْكُمْ" (ISL fix r2) | Keepsake card and its shared image | No du'a line on the card or in the image |
| Hajj al-Badal points 1–4 (school-specific rulings, niyyah formula; du'a Arabic in fa/ps/sd) (ISL fix r3, C1/C2, `ritual-note:hajj-badal`) | Hajj companion, Hajj al-Badal card | Card title and the notice |
| Day-10 order-of-rites step details (ISL fix r3, C3, `ritual-note:hajj-day10-steps`) | Hajj companion, day 10 | Step numbers and titles, and the notice |
| Jamarat rule lines (day 10, days 11–13), the takbir hint, the day-13 Nafr notice (ISL fix r3, C4, `ritual-note:jamarat-*`) | Hajj companion, pebble counter | Counter title, "Day N", the numbers and buttons, and the notice |
| Sa'i reminder (counting, women and the green lights) (ISL fix r3, C4, `ritual-note:hajj-sai-reminder`) | Hajj companion, Sa'i card | Card title, "n / 7", the direction label and the notice |
| "Where you should be" timing line of each Hajj day (Wuquf, Zawal, Nafr) (ISL fix r3, C5, `ritual-note:hajj-where:<day>`) | Hajj companion day card | The place line of the day (already shown) and the notice |
| Landmark 101, 112, 403, 404 descriptions (ISL fix r3, C6, `ritual-note:landmark-<id>`) | Map landmark directory, ziyarah list | Landmark name only |
| Umrah timer completion title with the Taqabbal du'a (ISL fix r3, C7, `ritual-note:umrah-timer-summary-title`) | Umrah timer card after Finish | The existing neutral title "Umrah timer" (`umrahTimerTitle`) |

The safe tools keep working in release: the Tawaf / Sa'i counters (neutral numeric UI, restart safety, duplicate-tap
guard), the personal worship checklist, Qibla with sensor states, prayer times and the Hijri date.

The internal review build (`HAJJ_CONTENT_CHANNEL=internal-review`) keeps everything, each item labelled AWAITING
RELIGIOUS REVIEW, so the reviewer can see exactly what would be published.

ISL fix r3 moved the C1–C7 strings word for word from the 26 locales (and the equal English literals of
`HajjEngine.ts` / `haramGates.ts`) into `src/content/internalReview/noteStrings`; nothing was written, rephrased or
translated. The splash Basmala (`splashTagline`) is unchanged: whether to gate it is owner decision item 4 of review r3.

Not covered by this gate (unchanged, for the owner to decide): the Hajj guides wheelchair tab, the other map landmark
and ziyarah descriptions, the Sa'i direction label of the Hajj companion, the splash Basmala, and the generic step and
day titles.

## How an item is approved

1. The owner appoints a qualified religious reviewer (OWNER ACTION REQUIRED).
2. The reviewer reads the item in the internal review build and approves it, for a du'a meaning also checking that
   the translation matches the Arabic.
3. Their decision is recorded in `src/content/contentApprovals.ts`, one entry per manifest item **per language and per
   reviewed version** (ISL fix r6, owner decision 2026-12-08: "Approve religious content separately by item, language
   and reviewed version"):

   ```ts
   export const CONTENT_APPROVALS: readonly ContentApproval[] = [
     { itemId: 'dua-arabic:talbiyah', locale: 'ar', textSha256: '<64 hex>', reviewer: 'Full Name of Reviewer', reviewedOn: '2027-01-15' },
     { itemId: 'ritual-note:tawaf-raml', locale: 'en', textSha256: '<64 hex>', reviewer: 'Full Name of Reviewer', reviewedOn: '2027-01-15' },
   ];
   ```

   `textSha256` is the SHA-256 of the exact text the reviewer read in that language: `reviewedTextSha256(itemId, locale)`
   in `src/content/reviewText.ts` (SHA-256 of the JSON of that language's `[key, text]` pairs, sorted by key; for a
   fiqh ruling the `ruling` / `keys` structure is included). `dua-arabic:*` takes `ar`; `dua-meaning:<id>:<locale>` takes
   its own locale; every other item takes one approval per language. The register stays empty until the owner appoints
   a reviewer.

   Manifest ids: `dua-arabic:<id>`, `dua-meaning:<id>:<locale>`, `ritual-note:<id>`, `fiqh:<id>`, `mistake:<id>`
   (see `src/content/reviewItemIds.ts` and `src/content/releaseContentManifest.ts`).
4. Regenerate the approved content module, which carries the approved text into release builds (ISL fix r2):

   ```sh
   UPDATE_APPROVED_CONTENT=1 node node_modules/jest/bin/jest.js --no-watchman __tests__/islFixR2ApprovedContent
   ```

   A release bundle does not contain `src/content/internalReview` (empty stub), so the text of an approved item
   reaches it only through `src/content/approvedContent.ts`, which this command writes from the register: per item, the
   approvals whose language text still matches its SHA-256 (locale, hash, reviewer, date) and the unchanged text of
   exactly those languages. The same test, run normally, fails while the module and the register differ, so an approval
   cannot be added (or removed) without the module following it.
5. A release build shows an item's text in a language only while that language's current text hashes to an approved
   `textSha256`. Approving English never publishes another language's translation. Where a language has no approval but
   English has, the screens show the approved English text marked with the plain label `[English]` (never presented as
   a translation). A text edited after its review publishes nothing until it is reviewed and approved anew
   (`staleApprovals`). This works for du'a Arabic and meanings, ritual notes and Common Mistakes. **Fiqh rulings
   (ISL fix r8 part B, ISL-R7-5):** every screen and engine (`app/(modals)/hajj-guides.tsx`, `app/(tabs)/guide.tsx`,
   `src/engines/FiqhEngine.ts`, the tool-card copy) now uses one per-language reviewed projection,
   `reviewedFiqhViews(language)` in `src/content/reviewedFiqh.ts`: the language's own approved text, else the approved
   English with every field marked `[English]`, else nothing. The shared English `ruling` / `keys` JSON is covered only
   by an English approval (`localeSlice`, the same rule as the verifier) and is never displayed. This runtime fix is
   tested on the host only (`__tests__/islFixR8ContentScreens.test.ts`); it is not an independent qualification, so the
   release verifier still refuses every `fiqh:*` approval (lock `quarantinedApprovalPrefixes`). Lifting that quarantine
   is a reviewed lock change after an independent review of this runtime.
   An entry without a reviewer name, with a date that is not a real past `YYYY-MM-DD`, with a placeholder reviewer name
   (TBD, AI, Claude, test, n/a and similar), with a language the item cannot take, with a malformed hash, approved twice
   for the same language, or for an unknown id is ignored and fails `__tests__/islFixR1ReligiousTextGate.test.ts` /
   `__tests__/islFixR2ApprovalsRegister.test.ts` / `__tests__/islFixR6ContentDecisions.test.ts`.

Only the reviewer's decision is recorded. A developer or an AI agent never adds an approval on its own judgement.
Licences still apply on top of approval: the Husary recordings and the QuranEnc / Tanzil translations stay excluded
until their licence status allows release.

## The release gate (ISL fix r6): independent verifier, trusted release process

Owner decision 2026-12-08, "Hajj release-content security gate / final scope", points 1-8. The release gate is the
**independent release verifier** in `release-verifier/` (see `release-verifier/README.md`). It replaces the post-bundle
check of fix r5 as the deciding check. Everything that runs inside the app's own build is an early warning only (see
"Early warnings" below).

### Threat model (bounded)

In scope: accidental inclusion, and deliberate bypasses made by changing the repository's release configuration:
- the Expo app config (`app.config.ts`) and config plugins (`./plugins`, `withPlugins`, `withStaticPlugin`,
  `withAppBuildGradle` code that packages files through Gradle);
- EAS configuration (`eas.json`, including a profile `env` with `NODE_OPTIONS` or `PATH`);
- npm configuration (`package.json` scripts and hooks, `.npmrc` `script-shell` / `node-options`, nested `.npmrc`);
- Babel and Metro configuration, `.env*` files, build scripts, local native module build files
  (`modules/**/build.gradle`, podspecs, CMake files), `.gitattributes`;
- renamed, hard-linked, gzip-packed or nested copies of the excluded recordings, unapproved audio, and review-only
  religious text in the bundle.

Out of scope (this automated check gives NO guarantee against them; owner decision point 8):
- **a compromised trusted build machine** (it can change the release source tree or the build after verification of
  the inputs, or run a modified toolchain);
- **a compromised release checker** (the trusted verifier checkout, its Node binary, or the machine it runs on);
- **a malicious party holding full release credentials** (they can sign and upload any file, verified or not).

### What is guaranteed (when every step of the procedure below is followed)

ISL fix r8 corrected points 1, 2, 6 and 7 after review r7 (defects ISL-R7-1, -2, -3 and -8; see
`__tests__/islFixR8ReleaseVerifier.test.ts`). This section describes the code at the fix r8 commit.

1. **Source provenance.** The build input is made by `release-verifier/rv make-source` from an exact, full commit SHA,
   read straight from the git object database (no checkout, no `git archive`, so no `.gitattributes`, filters or
   hooks). `src/content/internalReview/**` is not written to the release source tree. Neither is any audio file whose
   SHA-256 is not an approved audio asset: a file counts as audio by its extension, by being under `assets/audio/`, or
   by its first bytes (ID3/MPEG, WAVE, Ogg, FLAC, MP4/M4A, AIFF, AMR, CAF). Since fix r8 the content check covers
   **every committed file**, whatever its folder or extension (`docs/`, `vendor/`, `store/`, the repository root),
   so a renamed copy of an excluded recording is excluded too. Audio hidden by re-encoding (for example prefixed,
   compressed or encrypted bytes) is not recognised (see the non-guarantees). Symbolic links and submodules in the
   commit are refused. `rv verify` checks that the tree that was built equals the commit minus the exclusions, file by
   file (git blob ids), and that its `node_modules`, when present, holds exactly the `package-lock.json` versions.
2. **Trusted configuration.** `release-verifier/trusted-config.lock.json` pins the SHA-256 of every build-influencing
   file (59 files at this commit: app config, `eas.json`, `.npmrc`, `.gitignore`, `package.json`, `package-lock.json`,
   Babel and Metro config, every plugin, every script, the content stubs, native module build files). A file that
   differs, or any unlisted file matching the lock's patterns, fails `rv make-source` and `rv verify`. The patterns
   cover a new plugin, `.env*`, nested `.npmrc`, `.babelrc`, `.gitattributes`, Gradle or CMake files, and (since fix
   r8) the package-manager files that Expo's own resolver reads (`bun.lock`, `bun.lockb`, `nub.lock`, `bunfig.toml`,
   yarn / pnpm lock and workspace files, at any depth), nested `package.json` files, `.gitignore` at any depth (the EAS
   upload filter when there is no `.easignore`), `.eas/**` (EAS workflow files), `jsconfig.json` / `tsconfig*.json`,
   `.config/**`, a committed `.expo/**`, and toolchain version files (`.nvmrc`, `.node-version`, `.tool-versions`,
   `.ruby-version`, `Gemfile*`). `expo-updates` or an `updates` / `runtimeVersion` config also fails (there is no OTA
   channel). So a change to these repository files cannot make the gate pass: it makes the gate fail until the lock
   is changed in a reviewed change to the checker. Configuration that lives outside the repository (EAS project
   environment variables on expo.dev, EAS-hosted secrets) is **not** pinned; that is why EAS cloud builds are not an
   allowed release path (point 7 and the procedure).
3. **Independence.** The verifier is Node built-ins only (no npm dependency; it does not load the app, its config,
   `node_modules` or `typescript`). It is run only through `release-verifier/rv`, from a trusted checkout of a reviewed
   commit, never through npm, npx, an EAS hook or a build script (it refuses to start when it sees `npm_*` or
   `EAS_BUILD*` variables). `rv` runs under `bash -p` (ignores `BASH_ENV`, `ENV`, exported functions), re-executes with
   `env -i` (no `NODE_OPTIONS`, `NODE_PATH`, `PATH` shims or EAS profile env reach it), `PATH=/usr/bin:/bin`, and node
   by absolute path (not inside the repository, the release source tree or a `node_modules` directory); git runs by
   absolute path without user or system config. `rv verify` also requires the commit's `release-verifier/` to equal
   the running trusted verifier, so a commit cannot bring its own lock, allowlist or verifier code.
4. **The final artifact is checked, not only the source.** `rv verify` opens the APK, AAB, IPA, iOS `.app` or `expo
   export` directory and classifies **every file**: the JS / Hermes bundle; an approved asset by SHA-256
   (`release-verifier/approved-assets.json`: the app's fonts, maps and images, the `@expo/vector-icons` fonts, ML Kit
   models and Play Billing metadata found in the real release APK); code (dex, ELF, Mach-O by magic bytes); compiled
   resources; structurally valid images in Android `res/`; and named platform metadata. Anything else is UNKNOWN and
   fails. In the strict locations (Android `assets/**` and every `res/` file that is not compiled XML or a valid
   image, iOS `.app` `assets/**` and fonts, every OTA asset) only approved hashes and a few named generated files
   (`assets/app.config` as JSON, ART baseline profiles) are accepted, so a gzip-packed, renamed or extra asset fails.
   On every file (and inside nested ZIP, gzip or zlib data): audio by magic bytes or extension that is not approved
   fails (there is no approved audio); a copy of an excluded recording fails (whole-file hash, or 4 KiB samples);
   every review-only string from `src/content/internalReview` of the commit that is not approved text fails (UTF-8
   with JS escapes decoded; UTF-16LE in Hermes bytecode and non-UTF-8 files). Real iOS and OTA artifacts do not pass
   today: their library UI images (maplibre, expo-router, react-navigation) are UNKNOWN, and none is approved without a
   licence and provenance review (review r7, ISL-R7-4; fails closed).
5. **Approved-content provenance.** `src/content/approvedContent.ts` must be the generated module (one JSON body),
   every entry's per-language approvals must be in the approvals register `src/content/contentApprovals.ts` with the
   same locale, SHA-256, reviewer and date; the verifier recomputes each language's SHA-256 from the module's text, refuses
   any text key that no matching approval covers (another language's text), and every approved text must be unchanged
   review fixture text. Only those approved strings may appear in the artifact; all other review-only strings must be
   absent. Approval is per item, language and reviewed version. Every `fiqh:*` approval is refused while the fiqh
   runtime is unqualified (above); lifting that is a reviewed lock change.
6. **Release quarantine of legacy locale text (fix r8).** Review r7 found legacy locale text that the release shows
   ungated: the Day 10 order of rites and its step titles (`hajjDay10OrderTitle`, `hajjDay10Title`,
   `hajjDay10Step1Title` to `hajjDay10Step3Title`) and a tool subtitle promising saved du'as (`toolJournalSub`). The
   lock's `quarantinedLocaleText` holds the SHA-256 of the exact current value of each of these keys in all 26 locales
   (hashes only). The `source-quarantined-legacy-text` check fails while any distributable `src/i18n` source still
   holds one of these values, under any key name. This is a quarantine, not a religious review. ISL fix r8 part B
   moved the Day 10 values word for word to `src/content/internalReview/noteStrings` (gated ritual notes
   `ritual-note:hajj-title:10` and `ritual-note:hajj-day10-order-titles`; release has no Day 10 title and no
   order-of-rites card) and the old `toolJournalSub` values to `src/content/internalReview/retiredUiCopy.ts`; the
   journal card shows a neutral English subtitle (other languages: none). No `src/i18n` source holds a quarantined value
   at the part B commit (checked by `__tests__/islFixR8ContentScreens.test.ts` with the verifier's own string reader).
7. **Eligibility: the record is a report, never an authorization (fix r8).** `rv verify` writes
   `<artifact>.verification.json`: result, artifact SHA-256 (for a directory: a digest over every file's path and
   SHA-256), source commit, the release source tree path and **its content digest** (`sourceTreeSha256`: every file's
   path and SHA-256, generated paths such as `node_modules/`, `android/` and `ios/` included, the record file itself
   skipped), verifier digest, lock SHA-256, approved-assets SHA-256, Node version and every check. The record always
   says `eligibleForDistribution: false`. `rv eligible` is the only "eligible for distribution" decision, and it trusts
   no field of the record:
   - the operator supplies `--expect-commit <full sha>` and `--source-tree <dir>` independently; without both it is
     NOT eligible;
   - it recomputes the artifact SHA-256 and the tree content digest, and refuses a record for another commit, another
     tree, a tree changed after verification (even in a generated path), or another artifact;
   - it re-runs **every** check, `release-source-provenance` included, from those inputs, and requires the record's
     checks to equal that re-check exactly (a hand-edited, trimmed or copied record is refused);
   - it accepts only a PASS record made by this same trusted verifier, lock and approved-assets list;
   - an `expo export` (OTA) directory is never eligible (OTA is BLOCKED);
   - an external signed build attestation (`--attestation`, schema `smartpath-trusted-build-attestation/1`, Ed25519)
     is checked when given, against keys pinned in `release-verifier/trusted-build-authorities.json`, and it must
     describe a `hermetic-ci` build. That file ships with **no key and `requireAttestation: false`**: making an
     attestation mandatory would block every release until a trusted CI exists, which is an owner decision (D-ATTEST).
     With no key pinned, any attestation supplied is refused.
   The tree digest needs the tree's files to be physically inside it: a symbolic link that leaves the tree (for example
   a `node_modules` linked from elsewhere) makes the tree unbindable, and the artifact is NOT eligible. A signed QA APK
   is treated as distributable: signing changes the SHA-256, so the signed file needs its own PASS record.
8. **OTA.** `expo-updates` is not installed, so there is no OTA channel today, and the lock fails if one is added.
   `rv verify` still inventories an `expo export` directory (`metadata.json`, `_expo/static/js/**`, `assets/<hash>`)
   with the same checks, but `rv eligible` refuses every export: OTA stays BLOCKED until a reviewed OTA channel with
   its own signing exists (owner decision), and a real export does not pass the inventory today anyway (point 4).

### What is NOT guaranteed (exact non-guarantees)

- **No detection of arbitrarily encoded content** (owner decision point 7). The artifact checks find verbatim, renamed,
  hard-linked, gzip / zlib / ZIP-packed copies and literal strings. They do not find, for example, text split into
  pieces (`'abcd' + 'efgh'`, demonstrated in `__tests__/islFixR6BypassE2E.test.ts`), XOR, custom compression, hex or
  base64 in code, content inside dex, native libraries or images, or content re-encoded by the build. Such content
  is kept out by source provenance (it would have to be in the reviewed commit), the trusted configuration lock (the
  repository's build configuration cannot be changed to produce it without failing the gate) and pinned
  dependencies. This holds only for the local release path: on an EAS cloud worker, project environment variables
  that no repository file pins can change the build, which is why EAS cloud builds are not allowed (procedure step 7).
- **The tree digest does not prove that the artifact was built from that tree.** It proves that the tree `rv eligible`
  sees is byte for byte the tree `rv verify` saw. That the build ran inside it rests on the trusted release machine and
  operator (out of scope, point 8), or, once the owner decides D-ATTEST, on a signed attestation from a trusted builder
  (which proves only what the key holder asserted).
- Text that was never moved into `src/content/internalReview` is not a review-only string (it is reviewed as normal
  source). Apart from the six quarantined keys (point 6), the 356 English locale values that match religious keywords
  (review r6 observation) ship as before, pending the content triage.
- The artifact class lists come from this app's real release APK. A new dependency that adds a new kind of file makes
  the gate fail (UNKNOWN), and widening a class is a reviewed change to the checker.
- Dependency code is trusted through `package-lock.json` (reviewed, pinned in the lock) and npm's integrity checks;
  the verifier checks installed versions, not every file inside `node_modules`.

### Release procedure

1. On the trusted release machine, keep a **trusted checkout** of a reviewed commit of `release-verifier/` (for
   example a separate clone at a reviewed tag). Use it for every step below; never use a copy from the tree being
   built.
2. `release-verifier/rv make-source --repo <repo> --commit <full sha> --out <new dir>`. It refuses when the lock
   does not match.
3. Build only inside that directory, locally: `npm ci` (a real install inside the directory, not a link), then
   `npx expo prebuild --platform android` and `./gradlew bundleRelease assembleRelease` (or `scripts/build-release.sh`
   for signing), or the iOS archive. Nothing here is trusted; it only produces the artifact.
4. `release-verifier/rv verify --repo <repo> --commit <sha> --source-tree <dir> --artifact <file|dir>`. FAIL: do not
   distribute; keep the artifact and record as evidence. Do not change the directory after this step.
5. If the artifact is signed afterwards (QA or store), run step 4 again on the signed file.
6. Immediately before any upload or hand-out: `release-verifier/rv eligible --repo <repo> --artifact <file|dir>
   --source-tree <dir> --expect-commit <full sha>` (the commit and directory written down at step 2, not read from the
   record; add `--attestation <file>` when a trusted builder's attestation exists). Only `ELIGIBLE_FOR_DISTRIBUTION`
   allows distribution.
7. **EAS cloud builds and OTA updates are not allowed release paths (BLOCKED).** EAS project environment variables and
   EAS-hosted configuration are not pinned by any repository file (review r7, ISL-R7-8), and there is no reviewed OTA
   channel. Opening either path needs an owner decision and a reviewed change to the checker.

Changing `release-verifier/` (code, lock, approved assets, trusted build authorities) is a change to the release
checker: it needs its own review (CODEOWNERS-style rule in `release-verifier/README.md`), and the trusted checkout is
updated only after that review.

### Early warnings (not the gate)

`scripts/checkContentChannel.js` (static scan and pre-bundle check), the Metro release stub in `metro.config.js` /
`scripts/releaseContentResolver.js`, `scripts/postBundleContentGate.js` and the `eas-build-pre-install` /
`eas-build-on-success` hooks still run, to stop mistakes early. Review r6 showed that the app's own configuration can
switch them off (B-R6-D1, C-R6-D1, B-R6-D2). They are **not** the gate: an artifact is eligible only with a PASS record
from `rv verify` and `rv eligible`.

### Not verified (open)

- A real EAS worker build (EAS cloud builds are BLOCKED; procedure step 7).
- Real store signing (production keystore use is not allowed here); only unsigned / debug-signed local builds.
- A real iOS artifact passing: review r7 showed the real iOS embed `.app` fails with 23 UNKNOWN library images, and a
  real `expo export` fails the same way (ISL-R7-4). They stay BLOCKED until each image's package origin, licence and
  exact SHA-256 are reviewed and pinned; no image is allowed by extension. No xcodebuild / IPA was built (CocoaPods
  are not cached on this machine).
- The fix r8 eligibility rules are tested with synthetic artifacts and throwaway repositories
  (`__tests__/islFixR8ReleaseVerifier.test.ts`); no real APK was rebuilt and re-verified in fix r8.
- The external signed attestation is tested with an ephemeral test key only; no trusted builder exists (D-ATTEST).
- Physical-device testing (not authorised).

## Early-warning build check: the internal review channel never reaches a distributable build

`scripts/checkContentChannel.js` (run by `__tests__/islFixR1ChannelGuard.test.ts` and
`__tests__/islFixR2ChannelGuard.test.ts`, and on its own with `node scripts/checkContentChannel.js`) fails when:

- an EAS profile sets `HAJJ_CONTENT_CHANNEL=internal-review` (directly or through `extends`) and is not a profile
  named `development` or `internal-review…` with an explicit `distribution: "internal"`. A profile with no
  `distribution` field counts as `"store"` (EAS's default), so it is refused too;
- `app.config.ts` / `app.config.js` / `app.json` mentions the variable anywhere except the guarded read, writes
  `process.env` in any syntax (`process.env.X =`, `process.env['X'] =`, a computed key, `Object.assign`,
  `Object.defineProperty`, `Reflect.set`), or gives `extra.contentChannel` any form other than exactly
  `process.env.HAJJ_CONTENT_CHANNEL === 'internal-review' ? 'internal-review' : 'release'`;
- a `.env*` file in the project root (`.env`, `.env.production`, `.env.local`, `.env.production.local`, …) sets the
  variable to anything other than `release`.

**`.env` files.** Expo CLI loads `.env`, `.env.<mode>` and their `.local` variants into both `app.config` and Metro.
`.env` and `.env.production` are not gitignored, so EAS uploads them with the project; `.env*.local` files are
gitignored but still apply to a local build. Never put `HAJJ_CONTENT_CHANNEL` in any of them; set it only in the
`env` of an internal EAS profile or in the shell of a local internal review build.

**Bundle-time refusal (covers EAS-hosted environment variables).** `metro.config.js` calls
`assertInternalReviewBuildAllowed` whenever the channel resolves to `internal-review`, and stops the bundle when:
`EAS_BUILD_PROFILE` names a profile that may not use the channel (production, preview, any unlisted or unknown
profile, or one without `distribution: "internal"`); `EAS_BUILD` is set but `EAS_BUILD_PROFILE` is not; or the build is
the signed store build of `scripts/build-release.sh` (`UMRAH_ADS=production`). This catches a value set in the EAS
dashboard, which no file check can see. A local Metro bundle with no EAS profile (a developer's internal review
build) is still allowed.

**ISL fix r3 (B-R2-5): app.config cannot rewrite the environment.** `app.config.ts` and the config plugins run in the
same process as Metro, before `metro.config.js`, so review r3 could set the channel and rewrite `EAS_BUILD_PROFILE`
from inside `app.config.ts`. Now:

- the static scan allows `process` in the app config only as a plain `process.env.NAME` read followed by a
  comparison, `||`, `??`, `&&`, `?.` or a method call. An alias (`const e = process.env`), a destructuring
  (`const { env } = process`), a bracket key, `Object.assign`, a dot write, `delete`, `++`/`--`, a compound or
  destructuring assignment is refused. So are `globalThis`, `global`, `eval`, `Function`, `require`, `module`,
  `Reflect`, `Proxy`, `constructor`, `__proto__`, `prototype`, `defineProperty`, `setPrototypeOf` and dynamic
  `import()`, and every import except type imports and local `.json` files (a local module could rewrite the
  environment). Local config plugins named in the app config (`./plugins/…`) get the same `process` rule;
- the bundle-time check (`assertPreBundle` in `metro.config.js`, run for an internal review bundle, any EAS build and
  the store build) runs the static scan first, then checks the channel against both `process.env` and the
  environment the process was **started** with (`/proc/self/environ` on Linux, `ps -E` on macOS), which code inside
  the process cannot change. Any EAS worker marker (`EAS_BUILD`, `EAS_BUILD_ID`, `EAS_BUILD_RUNNER`,
  `EAS_BUILD_PLATFORM`, `EAS_BUILD_WORKINGDIR`, `EAS_BUILD_PROFILE`) without an internal profile is refused, and so is
  any change of `HAJJ_CONTENT_CHANNEL`, `EAS_BUILD`, `EAS_BUILD_PROFILE` or `UMRAH_ADS` made inside the process;
- the same check runs as a blocking step before anything is bundled: the EAS pre-install hook
  (`"eas-build-pre-install": "node scripts/checkContentChannel.js --pre-bundle"` in `package.json`; EAS runs it before
  installing dependencies, in the worker's own environment) and `scripts/build-release.sh` (before `expo prebuild`).
  `eas.json` is unchanged; no profile changed meaning and no dependency was added.

**Correction (ISL fix r4, CR-2).** The fix r3 text claimed that the launch-environment comparison stopped an in-process
rewrite "however it is written". Review r4 disproved this: a config plugin outside `./plugins`, a template-literal plugin
name or `arguments[1]` in `app.config.ts` ran code in the Metro process that stubbed the in-process launch-environment
read (`child_process.execFileSync`, `fs.readFileSync`), and an EAS production export bundled the Husary MP3. The r3
design (a hand-written lexer, a deny-list, a check that ran inside the process it was checking) is replaced as follows.

**ISL fix r4 (B-R4-1): the decision is made in a fresh process.**

- `metro.config.js` requires no guard module. For an internal review bundle, any EAS build (any `EAS_BUILD*` variable)
  and the store build, it spawns `node scripts/checkContentChannel.js --bundle-decision` with `spawnSync`, an **empty
  environment** (so no `NODE_OPTIONS` preload reaches it) and the values `process.env` reports as arguments, and uses
  **only the exit code**: anything but 0 stops the bundle.
- The child process runs none of the app's config, plugin or Babel code. It reads the environment the bundling process
  was **started** with from outside that process (`/proc/<ppid>/environ` on Linux, `ps -E -p <ppid>` on macOS), so a
  rewrite of `process.env` or a stub of `fs` / `child_process` inside the bundling process does not change what it reads.
- For the internal review channel it refuses (fails closed) when: the launch environment cannot be read (Windows, a
  failed read, an empty result, or on macOS a deciding key that appears twice); the launch environment does not itself
  set the channel; any `EAS_BUILD*` variable is present in either environment without an internal-distribution
  `development` / `internal-review…` profile; `UMRAH_ADS=production`; any deciding variable (the channel, `UMRAH_ADS`,
  every `EAS_BUILD*` key) differs between the two environments; or any readable ancestor process was started as a store
  build or a distributable EAS build.
- It then runs the static scan (below). The EAS pre-install hook and `scripts/build-release.sh` run the same decision as
  their own fresh process (`--pre-bundle`), before dependencies are installed / before `expo prebuild`.

**Static scan (`scripts/contentChannelStaticScan.js`).** The app config and every local config plugin are parsed with
the TypeScript compiler API already in `node_modules` (no new dependency); a file that does not parse is refused. The
scan is an allowlist: every undeclared identifier must be on a short global list (`process` only as a plain
`process.env.NAME` read with an upper-case name, never written, deleted, updated or destructured; `Object`, `Array`,
`Number`, `Math`, `JSON` only through listed members; `String`, `Error`, `Set`, `Map`, `RegExp`, ... only called); a
file may not declare a global name; every property name must be on a property allowlist (so `constructor`,
`prototype`, `__proto__`, `call`, `apply`, `bind` and the reflection methods are refused); computed keys must be
literals; nothing may be assigned to a property of a global; a call must target a name or an allowlisted member.
`arguments`, `exports`, `module`, `require`, `this`, `__filename`, `__dirname`, `globalThis`, `global`, `eval`,
`Function`, `Reflect`, `Proxy`, classes, `with`, dynamic `import()`, `import.meta` and tagged templates are refused.
`plugins` must be an array literal of string / no-substitution template literals (or `[literal, options]`); every local
plugin is resolved with Node's algorithm (any directory, `.js` / `.json` / `.node`, `package.json` main, `index.js`, and
`app.plugin.js`) and scanned; a plugin may use CommonJS only as top-level `const ... = require('<literal>')`,
`require('<literal>');`, `module.exports = ...` and `module.exports.NAME = ...`, may require only
`@expo/config-plugins` / `expo/config-plugins` (destructured `with...` mod functions) and local files, which are
resolved and scanned recursively. A JSON import or require is accepted only when it resolves to a real regular `.json`
file (a directory, `x.json.js` or a symlink to a `.js` file is refused) that parses and has no `plugins` key. Any
`app.config.*` other than `app.config.ts` is refused; plugins listed in `app.json` are scanned the same way.

**What this guarantees, and what it does not.**

- Best effort since fix r5 (tested in `__tests__/islFixR4ChannelGuard.test.ts`; review r5 defeated it in process, so
  the independent release verifier above is the gate): on Linux and macOS, an internal review bundle is
  refused unless the bundling process was started with `HAJJ_CONTENT_CHANNEL=internal-review` and with no store or
  distributable EAS marker, whatever code inside that process does to `process.env`, `fs` or `child_process`, **as long
  as `child_process.spawnSync` itself still runs the decision**. On Windows, or wherever the launch environment cannot
  be read, the internal review channel is always refused (release bundles are not affected).
- Not guaranteed by `metro.config.js` alone: code that runs in the Metro process before `metro.config.js` can replace
  `child_process.spawnSync` (or `process.execPath`) and make the check report success. That is what the static scan
  forbids for the app config and every local plugin (no `require` of `child_process`, no `process` other than env reads,
  no prototype access); and the EAS pre-install hook and `scripts/build-release.sh` run the decision and the scan in a
  separate process before any app code runs. The scan covers only local files: npm packages (`node_modules`, pinned by
  `package-lock.json`) are trusted, and a package-name plugin is scanned only when it resolves outside `node_modules`.
- Not covered: code written into native build files (Gradle / Xcode scripts) by a config plugin runs outside Node and
  can set the environment of the process Gradle starts for the bundle; the ancestor check catches it only when an
  ancestor that the decision can read was started with the store or a distributable EAS marker. Since fix r6 such a plugin is a
  trusted-configuration lock change and fails `rv verify` until reviewed. On macOS, `ps -E` values are cut at the first space (only the deciding keys are read, and a
  duplicated key fails closed). Path-based MP3 exclusion is bypassed by a renamed or hard-linked copy; the independent
  release verifier catches such a copy (source provenance excludes it by content; the artifact check finds it by hash).
- The EAS pre-install hook is a `scripts` entry in `package.json` (`eas-build-pre-install`); it adds no dependency.
  Whether to keep it is an owner decision.

Earlier tests: `__tests__/islFixR3ChannelGuard.test.ts` (r3 probes, still refused).

`eas.json` cannot hold comments, so this is the record; it is unchanged and sets no channel. Signing and credentials
are not touched. An EAS Update published from a shell where the variable is set is not visible to the file check, and
`eas update` bundles with Metro, which now refuses it only when an EAS profile variable is present: publish updates only
from a clean environment.

## Build-level exclusion

Release builds leave out, at bundle level, the three Husary MP3s and everything in `src/content/internalReview`
(replaced by an empty stub in `metro.config.js`; requests and resolved files are compared as canonical real paths,
case-insensitively). Since ISL fix r2 that folder holds all unreleased religious text: fiqh rulings and Common
Mistakes (all locales), the du'a Arabic, transliteration and meanings (en/ur drafts and the machine-translated
`duaMeaning_*` of every locale), the Umrah step tips, the Raml / green-light notes, the Sa'i leg wording, the ritual
counter notes, and the ar/ur AI drafts of those notes. The du'a titles, categories and source references, and the step
titles, stay in the bundle (neutral names). An approved item comes back only through `src/content/approvedContent.ts`
(above).

Fix r5 moved four more items there, word for word from the 26 locales: the Marwa gate description
(`ritual-note:landmark-21`; release shows no description), the Safa / Marwa sign glosses "Sa’i Start" / "Sa’i End"
(`ritual-note:sign-sai-ends`; release shows `sign_safaNeutral` / `sign_marwaNeutral`, the same labels cut before the
parenthetical), the free-features line "…, du’as with recitation, …" (a recitation claim; release shows
`entitlementFreeFeatEssentialsNeutral`, the line cut before its second separator) and the Husary recitation pack card
(listed only when the recordings are bundled). The bundle-level exclusion above is checked after bundling by the
independent release verifier (`release-verifier/rv verify`) on the final artifact.
