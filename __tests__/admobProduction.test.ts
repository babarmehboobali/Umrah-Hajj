/** 11.4.1: real Android production AdMob IDs are present; iOS stays a placeholder (Android-only build). */
import prod from '../admob.production.json';

const APP = /^ca-app-pub-\d{16}~\d{10}$/;
const UNIT = /^ca-app-pub-\d{16}\/\d{10}$/;
const UNITS = ['banner', 'interstitial', 'appOpen', 'rewarded'] as const;

describe('admob.production.json (Android filled, iOS placeholder)', () => {
  it('android appId + all units are real, well-formed, and not Google test IDs', () => {
    expect(APP.test(prod.android.appId)).toBe(true);
    expect(prod.android.appId).not.toContain('3940256099942544');
    for (const u of UNITS) {
      expect(UNIT.test(prod.android[u])).toBe(true);
      expect(prod.android[u]).not.toContain('3940256099942544');
    }
  });
  it('android uses the delivered publisher id', () => {
    expect(prod.android.appId).toBe('ca-app-pub-1235513372019694~7909630120');
    expect(prod.android.rewarded).toBe('ca-app-pub-1235513372019694/5527009363');
  });
  it('iOS is intentionally still REPLACE_ME (no iOS build yet)', () => {
    expect(prod.ios.appId).toBe('REPLACE_ME');
    for (const u of UNITS) expect(prod.ios[u]).toBe('REPLACE_ME');
  });
});
