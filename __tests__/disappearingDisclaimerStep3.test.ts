/**
 * §99 step 3, A17 (U043): under the Disappearing messages picker the user is told that disappearing is best effort:
 * people in the chat can still keep copies, and phones that are switched off or out of range delete only when they
 * reconnect, so deletion everywhere is not guaranteed.
 */
import * as fs from 'fs';
import * as path from 'path';
import { step3Strings } from '@/i18n/step3Strings';

describe('A17: disappearing-messages disclaimer', () => {
  it('is shown under the timer pills in the thread menu', () => {
    const src = fs.readFileSync(path.join(__dirname, '../src/components/chat/ThreadModals.tsx'), 'utf8');
    const box = src.slice(src.indexOf('<View style={styles.timerBox}>'));
    const pills = box.indexOf('{timers.map(');
    const note = box.indexOf('step3Strings(language).disappearingDisclaimer');
    expect(pills).toBeGreaterThan(0);
    expect(note).toBeGreaterThan(pills);
    expect(box).toMatch(/testID="disappearing-disclaimer"/);
  });

  it('has en/ar/ur text that mentions copies', () => {
    expect(step3Strings('en').disappearingDisclaimer).toMatch(/copies/);
    expect(step3Strings('fr').disappearingDisclaimer).toBe(step3Strings('en').disappearingDisclaimer);
    const all = ['en', 'ar', 'ur'].map((l) => step3Strings(l).disappearingDisclaimer);
    expect(new Set(all).size).toBe(3);
  });
});
