/**
 * Version of the connectivity consent disclosure. Consent to another version is not valid (the ledger reports
 * consent_outdated and the screen is shown again once).
 * B3.3: bumped from 'hajj-connectivity-2026-12-02'. The disclosure now says the 40 % battery minimum applies also while
 * charging and names the separate 5 MB/day emergency reserve; agreements to the step-3 relay sheet (which did not
 * disclose the metered limit, the reserve, the battery minimum or mobile data) and to the 2026-12-02 screen are asked
 * again instead of carried over.
 * B3.4 (owner decision 2026-12-03, relay consent CORRECTED): bumped from 'hajj-connectivity-2026-12-03'. The screen now
 * has four independent controls (Offline group relay and Emergency relay are new; forwarding other members' own-group
 * messages over the radio now needs agreement). Existing agreements see the screen once, pre-filled with their saved
 * choices; refusals stay refusals.
 */
export const CONNECTIVITY_CONSENT_VERSION = 'hajj-connectivity-2026-12-03-rc';

/**
 * B3.4 review finding (useInteropStore choice record): disclosure versions whose 'Agree' recorded every linked-network
 * switch as the user's choice (B3.3 and later). The vendored ledger keeps the version the user last agreed to, also
 * after a withdrawal, so an interop blob written without the choice-record marker is B3.3's when that version is here
 * (B3.2's 'hajj-connectivity-2026-12-02' recorded no explicit OFF).
 */
export const CONSENT_VERSIONS_RECORDING_INTEROP_CHOICES: readonly string[] = ['hajj-connectivity-2026-12-03', CONNECTIVITY_CONSENT_VERSION];
