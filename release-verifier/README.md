# Independent release verifier (the release gate)

ISL fix r6, owner decision 2026-12-08 "Hajj release-content security gate / final scope". Full threat model,
guarantees, non-guarantees and the release procedure: `docs/RELEASE_CONTENT_GATE_IMPACT.md`.

An artifact (APK, AAB, IPA, iOS `.app`) is **eligible for distribution only** when `rv eligible` prints
`ELIGIBLE_FOR_DISTRIBUTION` for it. Since ISL fix r8 the record written by `rv verify` is a report, never an
authorization (it always says `eligibleForDistribution: false`): `rv eligible` takes the expected commit and the
release source tree from the operator, recomputes the artifact SHA-256 and the tree's content digest, re-runs every
check (release-source-provenance included) and requires the record to equal that re-check. An `expo export` (OTA)
directory is never eligible (OTA is BLOCKED). An external signed build attestation is optional (owner decision
D-ATTEST; `trusted-build-authorities.json` pins no key and does not require one).

```sh
rv=/path/to/trusted-checkout/release-verifier/rv    # a separate, reviewed checkout; never the tree being built
$rv make-source --repo <repo> --commit <full sha> --out <new dir>             # release input, exclusions removed
# ... build inside <new dir> (npm ci, expo prebuild, gradlew / xcodebuild / expo export) ...
$rv verify   --repo <repo> --commit <full sha> --source-tree <new dir> --artifact <file|dir>   # writes <artifact>.verification.json
$rv eligible --repo <repo> --artifact <file|dir> --source-tree <new dir> --expect-commit <full sha> [--attestation <file>]   # the distribution decision
$rv print-lock --repo <repo> --commit <full sha>                                # for a reviewed lock change (prints only)
```

Exit codes: 0 PASS / ELIGIBLE / done, 1 FAIL / NOT ELIGIBLE, 2 usage or environment refused.

## Rules for this directory (CODEOWNERS-style; part of the trusted release checker)

- Every file here (`rv`, `verify.js`, `lib/`, `trusted-config.lock.json`, `approved-assets.json`,
  `trusted-build-authorities.json`, this README) is the
  release checker. A change to any of them is a **reviewed change to the checker**, separate from app work: the owner
  (or a reviewer the owner names) approves it, and only then is the trusted checkout on the release machine updated.
  `rv verify` refuses a commit whose `release-verifier/` differs from the running trusted checkout.
- **Lock changes** (`trusted-config.lock.json`): run `rv print-lock` for the new commit, review every changed hash
  against the actual file diff (app config, `eas.json`, `.npmrc`, `package.json`, `package-lock.json`, Babel, Metro,
  plugins, scripts, native module build files), then commit the new lock. A version bump in `app.config.ts` or
  `package.json` is a lock change too.
- **Approved assets** (`approved-assets.json`): one entry per file, by SHA-256, with its kind and licence evidence.
  Audio is added only with a verified redistribution licence (none today: no recitation audio ships). Religious text is
  never approved here; it is approved per item, language and reviewed version in `src/content/contentApprovals.ts`.
- **Trusted build authorities** (`trusted-build-authorities.json`): pinning a builder's Ed25519 public key or setting
  `requireAttestation` to true is an owner decision (D-ATTEST) and a reviewed change. The private key never enters a
  repository, the app, a build or this checkout. EAS cloud builds are not an approved build authority.
- **Quarantines** (`quarantinedApprovalPrefixes`, `quarantinedLocaleText` in the lock): removing an entry is a
  reviewed lock change, made only after the app fix it waits for is reviewed.
- **Never** run the verifier through npm, npx, an EAS hook or a build script, and never add it as a `package.json`
  script. Never add an npm dependency to it (Node built-ins only).

## How the wrapper keeps the app's configuration out

`rv` starts under `bash -p` (ignores `BASH_ENV`, `ENV` and exported functions), refuses `npm_*` / `EAS_BUILD*`
environments, re-executes itself with `env -i`, and runs node by absolute path (`--node=/abs/node`, or the first of
`/opt/homebrew/bin/node`, `/usr/local/bin/node`, `/usr/bin/node`; never inside the repository, the release source tree
or a `node_modules` directory) with `PATH=/usr/bin:/bin` and nothing else. `verify.js` refuses to run when started any
other way. git runs by absolute path without user or system configuration and reads only raw objects.

## Out of scope (no guarantee)

A compromised trusted build machine, a compromised release checker (this checkout, its node, its machine), or a
malicious party with full release credentials. The verifier does not detect arbitrarily encoded content; source
provenance, the lock and pinned dependencies keep such content out.
