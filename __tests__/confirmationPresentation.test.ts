import { confirmationPresentation } from '../src/features/status/confirmationPresentation';
import { communicationUi, COMMUNICATION_UI_LANGUAGES } from '../src/i18n/communicationUi';
import type { DeliveryRecord } from '../src/mesh/MeshProtocol';

const record = (changes: Partial<DeliveryRecord> = {}): DeliveryRecord => ({ msgId: 'proof', recipients: [1, 2, 3], ackedBy: [], attempts: 1, lastLinks: 1, expired: false, ...changes });
describe('evidence-based confirmation presentation', () => {
  test('keeps partial group acknowledgements partial', () => {
    expect(confirmationPresentation(record({ ackedBy: [1] }))).toMatchObject({ phase: 'partial', confirmed: 1, total: 3 });
  });
  test('does not inflate counts from duplicates or foreign recipients', () => {
    expect(confirmationPresentation(record({ recipients: [1, 1, 2], ackedBy: [1, 1, 99] }), [99])).toMatchObject({ phase: 'partial', confirmed: 1, total: 2 });
  });
  test('an unknown recipient set can never be fully confirmed', () => {
    expect(confirmationPresentation(record({ recipients: [], ackedBy: [1, 2] }), [1, 2]).phase).toBe('waiting');
  });
  test('all explicit confirmations are required for confirmed', () => {
    expect(confirmationPresentation(record({ ackedBy: [1, 2, 3] })).phase).toBe('confirmed');
  });
  test('read proof counts even when a separate delivery receipt is lost', () => {
    expect(confirmationPresentation(record({ ackedBy: [1] }), [2, 3]).phase).toBe('confirmed');
    expect(confirmationPresentation(record(), [1, 2, 3]).phase).toBe('read');
  });
  test('expired partial confirmation retains the exact count', () => {
    expect(confirmationPresentation(record({ ackedBy: [2], expired: true }))).toMatchObject({ phase: 'partial', confirmed: 1, total: 3, expired: true });
  });
  test('expired zero-proof send is unconfirmed', () => {
    expect(confirmationPresentation(record({ expired: true })).phase).toBe('expired');
  });
  test('queue admission is distinct from a sent attempt', () => {
    const unsent = record({ attempts: 0, lastLinks: 0 });
    expect(confirmationPresentation(unsent, [], true).phase).toBe('pending');
    expect(confirmationPresentation(unsent, [], false).phase).toBe('notSent');
    expect(confirmationPresentation(record()).phase).toBe('waiting');
  });
  test('invalid recipient ids cannot prove success', () => {
    expect(confirmationPresentation(record({ recipients: [0, 65536, NaN], ackedBy: [0, 65536, NaN] })).phase).toBe('waiting');
  });
  test('all provided language packs keep count placeholders', () => {
    expect(COMMUNICATION_UI_LANGUAGES).toHaveLength(26);
    for (const language of COMMUNICATION_UI_LANGUAGES) {
      const copy = communicationUi(language);
      expect(copy.confirmed).toContain('{count}');
      expect(copy.confirmed).toContain('{total}');
      for (const value of Object.values(copy)) expect(value.trim().length).toBeGreaterThan(0);
    }
    expect(communicationUi('ur-PK')).toEqual(communicationUi('ur'));
    expect(communicationUi('unsupported')).toEqual(communicationUi('en'));
    expect(communicationUi('constructor')).toEqual(communicationUi('en'));
    expect(communicationUi('toString')).toEqual(communicationUi('en'));
  });
});
