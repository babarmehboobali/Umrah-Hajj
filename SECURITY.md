# Security notes, Hajj & Umrah Offline Chat 11.5.0

## Security hardening: in this version and next (audit of 25 Nov 2026)

### Done in this version
- **Radio peer-name rotation.** The opaque radio name (`p<hex>#<memberId>`) now changes about every 20 minutes, but only
  while idle: never during a call, an SOS (mine or a member's), a media transfer, or within 60 s of this phone sending a
  frame. Received traffic is ignored, so rotation still happens in crowds. The `#memberId` suffix stays because the
  sister app uses it to decide which phone connects first. It is a small number inside one group, not a name.
  Code: `src/mesh/peerNameRotation.ts` and `P2PMeshBridge.maybeRotatePeerName`. Test: `__tests__/peerNameRotation.test.ts`.
- **Radar presence expiry.** A peer not heard for 60 s fades ("Seen n min ago"), and after 3 min it is off the radar and
  out of the "in range" count. The one exception is a lost member with a last-seen point, who stays listed so "Walk to
  last seen point" still works. The radar is cleared when the radio stops. Code: `src/mesh/radarPresence.ts`.
- **Release logs.** R8 now strips `Log.v/d/i`, and production JS turns off console log/info/debug/warn. Errors stay.
- **Store listing (RoamMesh).** It leads with private group chat, walkie-talkie and SOS. Nearby is a secondary 18+ extra.

### Next version (planned, not shipped)
1. **Play Integrity in place of the static bridge HMAC.** The app asks Play Integrity for a token bound to a
   server nonce, then calls `POST /v1/session`. The Worker decodes the token with Google's
   `playintegrity.googleapis.com/v1/<package>:decodeIntegrityToken`, using a service-account JWT stored as a Worker
   secret, and checks `appRecognitionVerdict=PLAY_RECOGNIZED`, the package name, the certificate digest and
   `MEETS_DEVICE_INTEGRITY`. It then issues a short-lived session (about 1 h) as `sid = install|exp` and
   `key = HMAC(SESSION_SECRET, sid)`. The secret is held only by the Worker, so the session is stateless. Frames are
   signed with that per-install key. The rollout runs through `INTEGRITY_MODE = off → prefer → require`, and the static
   key is rejected once the mode is `require`.
   Setup needed:
   - A Google Cloud project linked in Play Console under App integrity, with the Play Integrity API enabled.
   - A service account allowed to call it, with its JSON key stored as the Worker secret `PLAY_INTEGRITY_SA_JSON`.
   - The cloud project number added to the app build.
2. **Ed25519 per-member frame signatures, against kid-mode allowlist spoofing.** Each member already has an Ed25519
   roster key (the v11.2 signed roster log, and `ed25519PublicKeyHex` in hello). Next: sign every group chat, SOS and
   voice frame (`sig` over groupId, senderId, msgId, ts and the body hash), and advertise a `signs:1` capability inside
   the signed roster. A frame whose sender has `signs:1` and whose signature is missing or invalid is dropped, always in
   Kid mode and shown with a warning otherwise. Unsigned frames from older or sister apps keep working outside Kid mode.
