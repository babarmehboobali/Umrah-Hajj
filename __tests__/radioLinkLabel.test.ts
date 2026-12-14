import * as fs from 'fs';
import * as path from 'path';
import { radioLinkLabel } from '@/i18n/radioLinks';

describe('people and transport counts are independent', () => {
  it.each(['src/components/NearbyPeopleList.tsx', 'app/(modals)/people-nearby.tsx'])('%s never infers people from connections', (screen) => {
    const source = fs.readFileSync(path.join(__dirname, '..', screen), 'utf8');
    expect(/unnamedCount\(radioLinks|\.morePhones\b|\.nbRadioLinks\b/.test(source)).toBe(false);
    expect(source.includes('radioLinkLabel(language, radioLinks)')).toBe(true);
  });
  it('two transports to one contact are still only two links', () => {
    expect(radioLinkLabel('en', 2)).toBe('Radio links · 2');
    expect(radioLinkLabel('ar', 2)).toBe('روابط الراديو · 2');
    expect(radioLinkLabel('ur', 2)).toBe('ریڈیو لنکس · 2');
    expect(radioLinkLabel('id', 2)).toBe('Koneksi radio · 2');
    expect(radioLinkLabel('en', NaN)).toBe('Radio links · 0');
  });
});
