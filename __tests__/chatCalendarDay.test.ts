import { dayLabel } from '@/mesh/ChatModel';

jest.mock('@/i18n/appLocale', () => ({ appLocale: () => 'en' }));

/** Run with TZ=America/New_York and TZ=Europe/Berlin to exercise 23/25-hour local days. */
describe('chat calendar-day labels', () => {
  it.each([
    ['US spring transition', '2026-03-09T00:30:00', '2026-03-08T12:00:00', '2026-03-07T12:00:00'],
    ['US autumn transition', '2026-11-01T23:30:00', '2026-10-31T12:00:00', '2026-10-30T12:00:00'],
    ['European spring transition', '2026-03-30T00:30:00', '2026-03-29T12:00:00', '2026-03-28T12:00:00'],
    ['European autumn transition', '2026-10-25T23:30:00', '2026-10-24T12:00:00', '2026-10-23T12:00:00'],
    ['year boundary', '2026-01-01T00:30:00', '2025-12-31T12:00:00', '2025-12-30T12:00:00'],
  ])('%s uses the previous calendar date', (_name, nowText, yesterdayText, olderText) => {
    const now = new Date(nowText).getTime();
    expect(dayLabel(now, now)).toBe('Today');
    expect(dayLabel(new Date(yesterdayText).getTime(), now)).toBe('Yesterday');
    expect(dayLabel(new Date(olderText).getTime(), now)).not.toBe('Yesterday');
  });
});
