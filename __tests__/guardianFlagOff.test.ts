import { GUARDIAN_MANUAL_EMERGENCY_ENABLED, GUARDIAN_STATUS_V1_ENABLED } from '@/mesh/featureFlags';
import { dueItems, makeOutboxItem } from '@/mesh/MeshProtocol';

it('defaults both Guardian features off and preserves normal SOS priority', () => {
  expect(GUARDIAN_STATUS_V1_ENABLED).toBe(false);
  expect(GUARDIAN_MANUAL_EMERGENCY_ENABLED).toBe(false);
  const now = 1796560000000;
  const emergency = makeOutboxItem('sos', 'sos', '{}', [3], now);
  const text = makeOutboxItem('text', 'chat', '{}', [3], now);
  expect(dueItems([text, emergency], now)).toEqual([emergency, text]);
});
