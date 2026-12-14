import {
  NEARBY_RETRY_STEADY_MS,
  NEARBY_RETRY_TIP_AFTER,
  encodeNearbyRetryError,
  formatNearbyDiagnosticDetail,
  formatNearbyProblemDetail,
  isTransientNearbyError,
  nearbyRetryDelayMs,
  parseNearbyRetryError,
  shouldRetryNearbyRadio,
} from '@/mesh/nearbyRadioRetry';

const copy = {
  nearbyBusyRetrying: 'Nearby is busy, retrying…',
  nearbyRetryBluetoothTip: 'Try turning Bluetooth off and on.',
};

describe('nearbyRadioRetry', () => {
  it('treats 8007 / STATUS_RADIO_ERROR and other transient codes as retryable', () => {
    expect(isTransientNearbyError(8007)).toBe(true);
    expect(isTransientNearbyError('8007: STATUS_RADIO_ERROR')).toBe(true);
    expect(isTransientNearbyError('Nearby advertising failed: 8007: STATUS_RADIO_ERROR')).toBe(true);
    expect(isTransientNearbyError('STATUS_OUT_OF_ORDER_API_CALL')).toBe(true);
    expect(isTransientNearbyError(13)).toBe(true);
    expect(isTransientNearbyError('nearby_busy_retry:2:8007:STATUS_RADIO_ERROR')).toBe(true);
  });

  it('does not retry permission or permanent failures', () => {
    expect(isTransientNearbyError(8001)).toBe(false); // ALREADY_ADVERTISING
    expect(isTransientNearbyError('Nearby devices (Bluetooth advertise) permission missing')).toBe(false);
    expect(isTransientNearbyError('Nearby unavailable: ApiNotAvailable')).toBe(false);
    expect(isTransientNearbyError('This phone has no Bluetooth')).toBe(false);
    expect(isTransientNearbyError(null)).toBe(false);
  });

  it('uses the 2s, 5s, 15s, 30s, then 60s backoff schedule', () => {
    expect(nearbyRetryDelayMs(1)).toBe(2_000);
    expect(nearbyRetryDelayMs(2)).toBe(5_000);
    expect(nearbyRetryDelayMs(3)).toBe(15_000);
    expect(nearbyRetryDelayMs(4)).toBe(30_000);
    expect(nearbyRetryDelayMs(5)).toBe(NEARBY_RETRY_STEADY_MS);
    expect(nearbyRetryDelayMs(12)).toBe(NEARBY_RETRY_STEADY_MS);
  });

  it('retries only while the mesh is running in the foreground on a transient error', () => {
    expect(shouldRetryNearbyRadio({ running: true, foreground: true, transient: true })).toBe(true);
    expect(shouldRetryNearbyRadio({ running: true, foreground: false, transient: true })).toBe(false);
    expect(shouldRetryNearbyRadio({ running: false, foreground: true, transient: true })).toBe(false);
    expect(shouldRetryNearbyRadio({ running: true, foreground: true, transient: false })).toBe(false);
  });

  it('shows a localized Problems line and keeps the raw code for diagnostics', () => {
    const token = encodeNearbyRetryError(1, 8007, 'STATUS_RADIO_ERROR');
    expect(parseNearbyRetryError(token)).toEqual({ failures: 1, code: '8007', name: 'STATUS_RADIO_ERROR' });
    expect(formatNearbyProblemDetail(token, copy)).toBe('Nearby is busy, retrying…');
    expect(formatNearbyProblemDetail(token, copy)).not.toContain('8007');
    const afterTip = encodeNearbyRetryError(NEARBY_RETRY_TIP_AFTER, 8007, 'STATUS_RADIO_ERROR');
    expect(formatNearbyProblemDetail(afterTip, copy)).toBe(
      'Nearby is busy, retrying… Try turning Bluetooth off and on.',
    );
    expect(formatNearbyProblemDetail(afterTip, copy)).not.toContain('8007');
    expect(formatNearbyDiagnosticDetail(afterTip)).toContain('8007');
    expect(formatNearbyDiagnosticDetail(afterTip)).toContain('STATUS_RADIO_ERROR');
    expect(formatNearbyDiagnosticDetail(afterTip)).toContain('retry 3');
  });

  it('still friendly-maps a legacy raw advertising error string', () => {
    const legacy = 'Nearby advertising failed: 8007: STATUS_RADIO_ERROR';
    expect(formatNearbyProblemDetail(legacy, copy)).toBe('Nearby is busy, retrying…');
    expect(formatNearbyDiagnosticDetail(legacy)).toContain('8007');
  });
});
