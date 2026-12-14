# Vendored: SmartPath volunteer relay accounting and policy

Source: `SmartPath-Unified-Communication-SDK` at commit `87cde5e` (re-vendored in B3.3; previously `5bd47f5`). Spec:
`relay/accounting/README.md` there. Do not edit the vendored file here; change the SDK, copy it again byte for byte,
and update this table and the hash pinned in `__tests__/relayAccountingVendor.test.ts`.

| SDK file | Copy in this repo | SHA-256 |
|---|---|---|
| `relay/accounting/relayAccounting.ts` | `src/mesh/relayAccounting/relayAccounting.ts` | `826e9307e53a5469db011fbf49393ac1faf2152d3e260c2a715b6cf67bea0131` |

What 87cde5e changed for this app: the 5 MB/day emergency reserve is used only after the 100 MB allowance (SOS carried
under the allowance no longer eats the reserve); the 40 % battery minimum applies also while charging
(`allowBelowMinBatteryWhileCharging` is ignored); `reserve()` / `settle()` / `release()` (one serialized volunteer
operation with a byte bound); blob version 2 (version 1 blobs migrate in place).

App glue (not vendored): `src/mesh/relayAccounting/volunteerLedger.ts` (storage mirror that passes write errors to the
ledger, environment from the native metered read and the battery timer, the classification of personal versus
volunteer traffic, the reserve / settle / release wrappers, the short flush timer), `ledgerKv.ts` (the encrypted store
without error swallowing), `src/features/connectivity/systemBattery.ts` (battery level on a 10 s timer).

App defaults: none. The SDK `DEFAULT_LIMITS` are the owner's values since 87cde5e (metered 100 MB/day, unmetered
unlimited, battery minimum 40 %, emergency reserve 5 MB/day), so `APP_RELAY_LIMITS` is empty. All adjustable in
Settings.

Internet bridge use (B3.3): an upload batch and each page of a foreign-tag poll reserve their byte bound first (consent,
Stop All, battery and the allowance are re-checked for every batch and page, so the 100 MB cap is hard and Stop All or
a withdrawal stops a running poll), then settle with the bytes that actually moved: an upload that left the phone is
counted even when it was not acknowledged.

## Interpretation: personal versus volunteer traffic (as implemented in this app)

B3.4: superseded where it differs by the owner decision of 2026-12-03 (relay consent policy, CORRECTED), section "Relay
controls (B3.4)" below. Forwarding other members' own-group frames over the radio now needs consent.

Orchestrator decision, confirmed by the owner on 2026-12-02 (SDK `documentation/directives/RELAY_CONSENT_CLARIFICATION.md`,
"Owner decision"):

- **Personal** (never asked, never counted, always first): this phone's own messages, calls, receipts and SOS, over
  any transport, including this phone's own frames through the internet bridge and its own-tag polling.
- **Volunteer** (needs the B3.2 consent, counts against the allowance when it uses data): carrying ANY other phone's
  frames: other members of the user's own group through the internet gateway (uplink of relayed frames, and the
  re-broadcast of downloaded own-group frames to other members), foreign groups (community relay, foreign-tag
  polling), Smart Courier / friend carriage, DTN carriage of foreign frames, group mailbox, and the BitChat tunnel.
- **Other people's SOS** is volunteer (`volunteer_sos`): it needs consent and respects Stop All, the battery minimum
  and the system radio state, but it may use the separate emergency reserve (5 MB/day by default) after the 100 MB
  allowance is used up.

App-level choices that the owner may want to review:

1. Carriage over the local radio (DTN, courier, mailbox, BitChat tunnel, own-group downlink re-broadcast) uses no
   data, so it is gated by consent, Stop All and the battery minimum (`volunteerRadioAllowed`) but not counted against
   the data allowance. Only bytes moved over the internet are counted.
2. WITHDRAWN (B3.4, owner decision 2026-12-03): the B3.2/B3.3 note that multi-hop flooding of own-group frames over
   Bluetooth / Nearby was not gated by the volunteer consent is no longer true. It is volunteer forwarding under the
   Offline group relay control (see "Relay controls (B3.4)"); it uses no data and is never counted against the 100 MB.
3. Before the ledger has loaded, with an unknown battery reading, with unreadable ledger storage (after three read
   attempts) or after a failed ledger write, every volunteer path is closed.

## Relay controls (B3.4, owner decision 2026-12-03, CORRECTED)

Policy (SDK `documentation/directives/RELAY_CONSENT_CLARIFICATION.md`, "relay consent policy (CORRECTED;
authoritative)"; acceptance tests AT-RC1..AT-RC8 in `documentation/STEP3_OPEN_ITEMS.md`):

| Traffic | Control | Gate | Counted against the 100 MB |
|---|---|---|---|
| This phone's own messages, receipts and SOS (sent, or addressed to this phone), own group messages sent or received | none (personal) | never asked; never stopped by Stop All or the battery minimum | never |
| Re-broadcast, multi-hop flood, DTN carry, mailbox, history serving of OTHER members' own-group frames (BLE, Nearby, LAN) | Offline group relay (`groupRelay`, new) | consent, Stop All, 40 % battery also while charging, storage | no (radio only) |
| The same for other groups and strangers (community relay, Smart Courier, carrier, RoamMesh public Nearby) | Offline community relay (`community`) | same | no (radio only) |
| Uploading or downloading other people's frames over the internet (own-group members included), BitChat relaying | Internet gateway (`helpGroups`, the B3.2 Help my groups switch; BitChat keeps its own linked-network consent) | same plus the allowance, fairness | yes (unmetered Wi-Fi unlimited) |
| Forwarding other people's SOS, SOS cancel and emergency location (SOS / stillness beacons) | Emergency relay (`emergency`, new) | same (no bypass of consent, Stop All or the battery minimum) | over the internet: yes, then the 5 MB/day emergency reserve after the 100 MB |

- One gate: `src/mesh/relayControls.ts` `relayControlAllowed(control)` = the user's saved, agreed switch AND the
  vendored ledger's gate (`volunteerRadioAllowed`: consent to the current disclosure, no Stop All, battery at or above
  the minimum also while charging, readable and writable storage). `controlsFor()` names the controls a carriage needs
  (all must allow it); `carryAllowed()` asks them. The vendored `relayAccounting.ts` is unchanged (SHA-256 above).
- Emergency relay with the other three OFF forwards only others' SOS: a member's SOS (radio flood, DTN, internet upload,
  re-broadcast of a downloaded SOS) and another group's SOS label within the foreign SOS limiter (radio and upload).
  Beyond the limiter a foreign SOS label also needs the ordinary control (community relay; for the internet, community
  relay and Internet gateway). Foreign-tag polling (downloads for other groups) needs community relay and Internet
  gateway, so with Emergency relay alone no other group's tag is polled (the poll cannot select SOS frames).
- A control switched off, a withdrawal or Stop All drops what is carried for others under that control (DTN buffer,
  delayed relays, queued uploads); the battery minimum only pauses it (80 % resumes without a restart).
- Migration (consent version `hajj-connectivity-2026-12-03-rc`): Help my groups -> Internet gateway (same key, saved
  choice kept); community relay -> Offline community relay (same key; Smart Courier and the charging station stay its
  sub-options with their saved choices); Offline group relay and Emergency relay are new: proposed ON on the screen,
  not assumed agreed. Existing agreements see the screen once, pre-filled with their saved choices; refusals stay
  refusals. The group mailbox is a sub-option of Offline group relay; BitChat for others needs Internet gateway.
  Hajj has no family policy, so no row is policy-disabled.

### Inventory: every path that carries someone else's frame (file:line at this commit)

Engine `src/engines/P2PMeshBridge.ts`:

| Path | Where | Control asked |
|---|---|---|
| Radio gate used by every relay path | `radioCarryAllowed` :545 | own: Offline group relay (SOS: Emergency relay; downloaded from the internet: Internet gateway + Offline group relay); foreign: Offline community relay (SOS label: Emergency relay) |
| Own-group re-flood of a member's frame (processOwnFrame -> DTN add + scheduleRelay isForeign=false) | :2871, gate :2902 | Offline group relay / Emergency relay |
| scheduleRelay (all relays, delayed or not) | :1385, gate :1392 | as `radioCarryAllowed` |
| relay (fires a scheduled relay; asked again at fire time) | :1456, gate :1461 | as `radioCarryAllowed` |
| DTN carry flush (own and foreign items, targeted or broadcast) | flushDtnRelay :1559, gate :1578 | as `radioCarryAllowed` |
| Group mailbox (longer DTN carry) | refreshMailboxMode :569 | Offline group relay |
| History catch-up offer of other members' frames | offerGroupHistory :1706 (filter `mayServeOwnGroupFrame` :563) | Offline group relay (SOS: Emergency relay); this phone's own frames always |
| History serving (reply to a want) | respondHistWant :1720 (same filter) | same |
| Own-group beacon relay (presence; SOS / stillness = emergency location) | maybeRelayBeacon :2460, gate :2463 | Offline group relay / Emergency relay |
| Downlink re-broadcast of own-group frames fetched by the gateway | processOwnFrame (transport internet) :2902; bridge `relayDownlink` (below) | Internet gateway + Offline group relay (SOS: Emergency relay) |
| Upload of a member's frame (open group and the user's other groups) | offerRelayedToInternet :1626, gate :1633; carryOtherOwnGroupFrame :2794 | Internet gateway (SOS: Emergency relay) |
| Radio relay / DTN of a frame of the user's OTHER groups (passed on as an opaque frame) | `isOtherOwnGroupTag` :558 inside `radioCarryAllowed` | Offline community relay AND Offline group relay (SOS: Emergency relay) |
| Another group's frame: admission, upload, radio relay, DTN | processFrame foreign path :2763 (admission), :2780 (radio relay / DTN :2781) | Offline community relay (+ Internet gateway to upload); SOS label: Emergency relay |
| RoamMesh public Nearby frames | :2734 + scheduleRelay gate | Offline community relay |
| Smart Courier (friend_carry; carries no own-group frame) | processFriendCarry :1102 (DTN add :1121), courierCanForward :398 | Offline community relay + the courier switch |
| BitChat tunnel frames on the mesh (`interop`) | thirdPartyRadioCarriageAllowed :200 | Internet gateway |
| Purge on a control or consent change (B3.4 DF-2: Stop All and battery, Power Saver or allowance pauses keep what is held until its normal expiry) | applyRelayControls (from MeshSession.applyVolunteerSettingsToEngine), carryKept | drops what is no longer consented |
| Native links to other groups' phones | foreignRadioWanted :595 | Offline community relay or Emergency relay |

Internet bridge `src/mesh/InternetBridge.ts` (gate `relayControls.relayBridgeGate`, wired at P2PMeshBridge :846):

| Path | Where | Control asked |
|---|---|---|
| offer() of a relayed member frame or a foreign frame | :667 | Internet gateway (foreign: + Offline community relay); SOS: Emergency relay |
| A queued upload re-checked before it leaves (B3.4 DF-1: a pause keeps it queued; control off or consent withdrawn drops it) | dropWithdrawnVolunteer, reserveBatch | same |
| Own-group downlink re-broadcast (TTL kept or set to 0) | handleDownloaded :1182 | Internet gateway + Offline group relay; SOS: Emergency relay |
| Foreign-tag polling | poll :930, :939 (setting set by P2PMeshBridge.setCommunityRelay :642) | Offline community relay + Internet gateway |

BitChat `src/interop/bitchatService.ts` carryAllowed :121 (wired in `app/_layout.tsx` to `relayControls.bitchatRelayAllowed`):
Internet gateway and the ledger gate, plus the BitChat switches' own linked-network consent. Nostr in this app posts
only the user's own public posts (personal); it relays nothing for others.

B3.4 review fixes (the file:line references above are those of the inventory commit):
- A member's SOS or stillness beacon wrapped in a `beacon_relay` frame is emergency location on every hop: the
  decrypted body decides (`beaconRelayIsEmergency`), and `radioCarryAllowed` gates it as an SOS (Emergency relay) for
  scheduleRelay, relay, the DTN carry and flush, the purge, the internet re-broadcast and the internet offer, also for
  the user's other groups. The verdict is kept on the DTN entry (`emergency`, persisted).
- A foreign SOS label counts as admitted (Emergency relay alone) only with the foreign SOS limiter's verdict stored at
  receipt (DTN entry `sosAdmitted`, persisted, absent = not admitted; a pending relay's `isSos`). Beyond the limiter it
  also needs Offline community relay in the flush and in both purges.
- Settings card: a data-only pause (allowance, Wi-Fi cap, rate limits; not in the wrapper's radio pause reasons,
  `reasonPausesRadio`) no longer says that radio relaying stopped while a radio control is on.

Tests: `__tests__/relayControlsB34.test.ts` (store, migration, gate), `__tests__/relayConsentEngineB34.test.ts` (AT-RC1..6
through the real engine), `__tests__/bridgeRelayControlsB34.test.ts` (the real bridge), `__tests__/relayConsentCopyB34.test.ts`
(AT-RC8, screen and card).

## Consent version and saved choices (B3.3)

- `CONNECTIVITY_CONSENT_VERSION` was `hajj-connectivity-2026-12-03` in B3.3 (B3.4: `hajj-connectivity-2026-12-03-rc`, `src/features/connectivity/consentVersion.ts`).
  Agreements to the step-3 relay sheet and to the 2026-12-02 screen are asked again once; nothing volunteer runs
  meanwhile.
- The consent screen and the Settings Review sheet seed each switch from the user's saved explicit choice and propose
  ON only where the user never chose; a switch the user tapped to turn on is proposed ON. Agree and the Settings
  switches record choices; decline and withdraw do not overwrite them.
- Withdraw rule (to be the same in both apps): the group mailbox keeps other members' frames for them, so it is
  volunteer carriage. Withdraw switches it OFF together with every other helping switch, without recording that as the
  user's choice; the next consent screen proposes the saved choice again.
- Hajj has no family or age policy, so no consent row is policy-disabled; the BitChat tunnel row, disabled while
  BitChat is off, records false.

## Other groups' SOS: what can and cannot be authenticated (B3.3 item 11)

- A relay cannot authenticate another group's SOS. Its payload is sealed with a group key this phone does not have;
  the outer channel name (`sos`) and the origin id are plaintext that anyone can write. Own-group SOS is authenticated
  (the group key and the member's signature) and is not limited here.
- So a foreign frame labelled SOS gets SOS treatment (first in the upload and radio relay queues, not refused at low
  battery, and over the internet `volunteer_sos`, which may use the emergency reserve after the 100 MB allowance) only
  within `src/mesh/foreignSosLimiter.ts`: at most 4096 wire bytes, a per-origin burst of 6 then one every 20 s, and a
  global burst of 20 then one every 6 s over all origins (origins can be forged and rotated).
- Over a limit the frame is not dropped; it is ordinary volunteer traffic (no priority, counted against the 100 MB
  allowance and the fairness budgets, refused at low battery).
- How abuse is bounded: at most about 10 forged SOS frames a minute can jump the queue, and the emergency reserve they
  can draw on is itself capped (5 MB/day by default), used only after the 100 MB allowance. Consent, Stop All, the 40 %
  battery minimum and the radio state apply to every SOS carried for someone else.

## Third-party carriage (B3.3 item 12)

- BitChat interop: tunnelling strangers' packets onto our mesh, relaying them on the BitChat radio and writing a far
  gateway's tunnel onto the radio each ask the ledger's radio gate per packet (`BitchatService.carryAllowed` =
  `volunteerRadioAllowed`), so Stop All, a withdrawal or the battery minimum stop it at once. The mesh does not pass on
  `interop` frames (relay, DTN flush) without the same gate. Radio carriage is gated, not counted against data.
- The Linked networks switches open the consent screen while consent is withdrawn or not given.

## Metered network class (B3.3 item 10)

- Each network event applies a conservative class (cellular or unknown, both metered) before the native read returns;
  a slower read from an earlier network is dropped; a reading from another transport is never unmetered. The native
  module re-reads on a default-network capability change. 'Treat Wi-Fi as metered' (Settings, per user) makes every
  Wi-Fi metered for hotspots and pocket routers that Android reports as unmetered.

## B3.4 policy fixes (app layer only; the vendored file is unchanged)

- DF-6 (owner decision 1, "40% is a hard floor"): `volunteerLedger.setVolunteerLimits` clamps a minimum below 40 % to
  40 %, `initVolunteerLedger` migrates a persisted lower minimum to 40 % (other limits and consent kept), and
  `appVolunteerPause()` refuses every volunteer decision below 40 % (charging or not) whatever the ledger's own minimum.
  `RelayPolicy` relaying helpers return false below 40 % too, so the legacy < 30 % / < 15 % tiers can never apply.
- PS (owner decision OD-3): Power Saver / Low Power Mode pauses all volunteer forwarding through the same
  `appVolunteerPause()` (systemBattery.startPowerSaverWatch feeds it).
- DF-1 / DF-2 (owner decision 2, "Stop All keeps, battery keeps"): custody of frames already held for others follows
  the relay switch and valid consent only (`volunteerConsentValid`, `relayControlKept`, `carryKept`,
  `VolunteerGate.keep`); Stop All and the battery, Power Saver and allowance pauses stop forwarding and new admissions
  but keep what is held until its normal expiry. Withdrawn consent or a control switched off deletes it.
