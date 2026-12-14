/**
 * §99 step 3, A2 (U019): the SOS card's "include close family" checkbox had no effect on delivery (the dispatch plan's
 * closeFamilyRecipientIds is never sent anywhere). Until close family is routed, the card shows no such switch: it says
 * plainly that close family are not messaged separately, that the SOS goes to the group(s) above, and that close
 * family are shown first on the family screen.
 */
import * as fs from 'fs';
import * as path from 'path';
import { step3Strings } from '@/i18n/step3Strings';

const src = fs.readFileSync(path.join(__dirname, '../app/(modals)/sos-lost-card.tsx'), 'utf8');

describe('A2: no close-family switch that does nothing', () => {
  it('no checkbox toggles close family, and the dispatch plan is built without it', () => {
    expect(src).not.toMatch(/setIncludeCloseFamily/);
    expect(src).not.toMatch(/accessibilityLabel=\{strings\.sosCloseFamilyLabel\}/);
    expect(src).toMatch(/includeCloseFamily: false/);
  });

  it('an honest, non-interactive note is shown when close family are set', () => {
    expect(src).toMatch(/s3\.sosCloseFamilyNote/);
    expect(src).toMatch(/testID="sos-close-family-note"/);
  });

  it('the note exists in en/ar/ur with the count placeholder', () => {
    for (const l of ['en', 'ar', 'ur']) expect(step3Strings(l).sosCloseFamilyNote).toContain('{count}');
  });
});
