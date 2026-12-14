# Gemini review items — v11.2.0

## Done
- **Pocket attenuation offset** (`src/engines/kalmanRadar.ts`): `rssiToMeters(rssi, txPower, n, pocketOffsetDb)`;
  offset 0 = off (default, unchanged behaviour), otherwise clamped to +6..+9 dB. Settings → "Phones carried in pockets"
  sets 7.5 dB. Persisted in `useAppStore.pocketOffsetDb`, pushed to the engine from `app/_layout.tsx`.
  Default is OFF on purpose: the offset shortens estimates, which makes separation alerts fire later.
- **DTN priority SOS > location > text > voice/photo** (`dtnPriority` in `src/mesh/MeshProtocol.ts`):
  relay carry cache flush order + eviction (voice/photo first, SOS never), and the own outbox `dueItems` order.
- Tests: `__tests__/geminiItems.test.ts` (unmocked).

## Already present (no change needed)
- **GATT write backpressure**: client writes use `WRITE_TYPE_DEFAULT` and a per-link semaphore released in
  `onCharacteristicWrite` (2 s timeout); server notifications use `notifySem` (400 ms). Changing the native queue
  without a device test was judged unsafe.

## Skipped (needs native work + real-device testing)
- BLE Coded PHY as the default (only the existing best-effort `requestPreferredCodedPhy` remains).
- Group key wrapping / per-member key rotation.
- Hybrid logical clocks for message ordering (wall-clock + msgId ordering stays).
- GATT ring buffer replacement of the semaphore queue.
