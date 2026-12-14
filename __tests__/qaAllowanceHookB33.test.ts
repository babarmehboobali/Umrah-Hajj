/**
 * B3.3 item 16: in QA bridge builds only (EXPO_PUBLIC_SMARTPATH_BRIDGE=device-qa with a QA URL), the metered allowance
 * can be set as low as 1 MB so allowance exhaustion can be tested on emulators. Release builds keep the normal minimum.
 */
import * as fs from 'fs';
import * as path from 'path';
import { METERED_CHOICES_MB, meteredChoicesMb, meteredChoicesForBuild } from '@/features/connectivity/volunteerDisplay';

const minNonZero = (xs: readonly number[]) => Math.min(...xs.filter((x) => x > 0));

describe('B3.3 item 16: QA-only low metered allowance', () => {
  const saved = { b: process.env.EXPO_PUBLIC_SMARTPATH_BRIDGE, u: process.env.EXPO_PUBLIC_SMARTPATH_BRIDGE_URL };
  afterEach(() => {
    if (saved.b === undefined) delete process.env.EXPO_PUBLIC_SMARTPATH_BRIDGE; else process.env.EXPO_PUBLIC_SMARTPATH_BRIDGE = saved.b;
    if (saved.u === undefined) delete process.env.EXPO_PUBLIC_SMARTPATH_BRIDGE_URL; else process.env.EXPO_PUBLIC_SMARTPATH_BRIDGE_URL = saved.u;
  });

  it('release: the normal choices, minimum 25 MB (0 = off)', () => {
    expect(meteredChoicesMb(false)).toEqual(METERED_CHOICES_MB);
    expect(minNonZero(meteredChoicesMb(false))).toBe(25);
    expect(meteredChoicesMb(false)).not.toContain(1);
  });

  it('QA bridge build: 1 MB and 5 MB are offered in addition, the defaults stay', () => {
    const qa = meteredChoicesMb(true);
    expect(minNonZero(qa)).toBe(1);
    expect(qa).toEqual(expect.arrayContaining([...METERED_CHOICES_MB]));
    expect(qa).toContain(100);
  });

  it('decided by the build: a release build (no QA variables) keeps the normal minimum', () => {
    delete process.env.EXPO_PUBLIC_SMARTPATH_BRIDGE;
    delete process.env.EXPO_PUBLIC_SMARTPATH_BRIDGE_URL;
    expect(minNonZero(meteredChoicesForBuild())).toBe(25);
    process.env.EXPO_PUBLIC_SMARTPATH_BRIDGE = 'device-qa';
    delete process.env.EXPO_PUBLIC_SMARTPATH_BRIDGE_URL;
    expect(minNonZero(meteredChoicesForBuild())).toBe(25); // QA flag without a valid QA URL is not a QA bridge build
    process.env.EXPO_PUBLIC_SMARTPATH_BRIDGE_URL = 'http://10.0.2.2:8787';
    expect(minNonZero(meteredChoicesForBuild())).toBe(1);
  });

  it('the Settings card uses the build-dependent choices', () => {
    const src = fs.readFileSync(path.join(__dirname, '../src/components/mesh/VolunteerRelayCard.tsx'), 'utf8');
    expect(src).toMatch(/meteredChoicesForBuild\(\)/);
    expect(src).not.toMatch(/, METERED_CHOICES_MB, /);
  });
});
