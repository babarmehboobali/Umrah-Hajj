# Two-phone real-device checklist (about 15 min)

This is for Hajj & Umrah Offline Chat 11.5.0 and RoamMesh 1.1.0. You need two Android phones (A and B) with the new
release installed from Play internal testing, plus a laptop with `adb` for steps 5 and 6. Tick each line and note the
phone models and Android versions.

## 1. BLE / Wi-Fi Direct handshake
- [ ] Turn on **mobile data OFF and Wi-Fi OFF** on both phones (Bluetooth and Location ON).
- [ ] A creates a group, B joins by QR code. Within 30 s each sees the other on the Radar with a distance.
- [ ] Send a text A → B and B → A. Both arrive in under 10 s.
- [ ] Send a voice note and a photo A → B. Both arrive (the photo may come in as a preview first, then in HD).
- [ ] Hold-to-talk walkie A → B: B hears it live.
- [ ] Walk B about 30 m away and back: the distance changes, and the link comes back by itself.

## 2. Radar presence and tap to open
- [ ] Turn B's Bluetooth off. On A, within about 60 s, B's dot fades and shows "Seen 1 min ago", and the "in range"
  count drops to 0.
- [ ] After about 3 min, B is gone from A's radar but still appears in Friends and in chat history.
- [ ] Turn B back on: B reappears on the radar.
- [ ] Tap B's dot: B's profile opens with name, last seen, distance, signal, Message, Call, Walkie and Locate.
- [ ] Stand together so the dots overlap (with a third phone if you have one): tapping shows a "Who do you want to open?"
  picker.
- [ ] Stop the radar on A: the radar is empty straight away.

## 3. Kid-mode allowlist filtering
- [ ] On B, set the age answer to under 13 behind the parent gate, and approve only member A.
- [ ] A sends a group message: B shows it.
- [ ] A third member C (or A after leaving and rejoining under a new member ID) sends a message: B does NOT show it.
- [ ] On B, the Nearby public room, linked networks and internet bridge are unavailable. SOS still works.

## 4. SOS vibration with Vibration OFF
- [ ] On B, go to Settings → Alerts and turn **Vibration OFF**, Sound OFF, and Quiet hours ON covering now.
- [ ] A sends a normal message: B does not vibrate or play a sound.
- [ ] A raises **SOS**: B vibrates and sounds, and the SOS overlay shows. B buzzes once when the SOS starts, not on
  every beacon, and the vibration stops after the alert pattern ends.
- [ ] A cancels SOS: B's overlay clears.

## 5. dumpsys notification (laptop, `adb -s <B>`)
- [ ] `adb shell dumpsys notification --noredact | grep -A3 -E "com.smartpathapps.(mesh|umrahoffline)"`
  - The foreground "is on" notification is present while the mesh runs.
  - The channels `messages`, `messages_novib`, `messages_nosound`, `messages_silent` and `sos` exist, and `sos` has
    vibration and sound enabled.
- [ ] With B's Message notifications OFF, a new message posts no notification, but an SOS still posts on `sos`.

## 6. Peer-name rotation (optional, about 25 min)
- [ ] `adb shell dumpsys bluetooth_manager | grep -i -A2 advertis` on A, and note the name/ID.
- [ ] Leave both phones idle (no calls, no SOS, no sends) for 21 min and check again: the advertised name has changed
  and the link to B recovered by itself.

Record the results with phone models in `TEST_NOTES.md` in the version's Drive folder.
