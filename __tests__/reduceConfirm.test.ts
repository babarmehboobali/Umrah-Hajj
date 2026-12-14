import fs from 'node:fs';
import path from 'node:path';
import { buildReduceConfirmCopy } from '@/engines/ritualCounter';
import { t } from '@/i18n/translations';

describe('buildReduceConfirmCopy (Tawaf & Sa\'i reduce confirmation)', () => {
  it('returns null when current count is 0 or negative', () => {
    const en = t('en');
    expect(buildReduceConfirmCopy(0, en)).toBeNull();
    expect(buildReduceConfirmCopy(-2, en)).toBeNull();
  });

  it('builds English confirmation copy "Reduce the count from 5 to 4?" with Cancel and Reduce', () => {
    const en = t('en');
    const copy = buildReduceConfirmCopy(5, en);
    expect(copy).not.toBeNull();
    expect(copy?.nextCount).toBe(4);
    expect(copy?.title).toBe('Reduce the count from 5 to 4?');
    expect(copy?.body.length).toBeGreaterThan(0);
    expect(copy?.cancelLabel).toBe('Cancel');
    expect(copy?.reduceLabel).toBe('Reduce');
  });

  it('handles reducing from 1 down to 0 cleanly', () => {
    const en = t('en');
    const copy = buildReduceConfirmCopy(1, en);
    expect(copy).not.toBeNull();
    expect(copy?.nextCount).toBe(0);
    expect(copy?.title).toBe('Reduce the count from 1 to 0?');
  });

  it('localizes title, body, cancel, and reduce labels in Arabic and Urdu', () => {
    const ar = t('ar');
    const arCopy = buildReduceConfirmCopy(5, ar);
    expect(arCopy).not.toBeNull();
    expect(arCopy?.nextCount).toBe(4);
    expect(arCopy?.title).toContain('5');
    expect(arCopy?.title).toContain('4');
    expect(arCopy?.title).not.toContain('{from}');
    expect(arCopy?.title).not.toContain('{to}');
    expect(arCopy?.cancelLabel).toBe('إلغاء');
    expect(arCopy?.reduceLabel).not.toBe('Reduce');

    const ur = t('ur');
    const urCopy = buildReduceConfirmCopy(6, ur);
    expect(urCopy).not.toBeNull();
    expect(urCopy?.nextCount).toBe(5);
    expect(urCopy?.title).toContain('6');
    expect(urCopy?.title).toContain('5');
    expect(urCopy?.title).not.toContain('{from}');
    expect(urCopy?.title).not.toContain('{to}');
    expect(urCopy?.cancelLabel).toBe('منسوخ کریں');
  });

  it('is wired into both tawaf.tsx and ElderlyModeOverlay.tsx with Alert.alert', () => {
    const root = path.resolve(__dirname, '..');
    const tawafSrc = fs.readFileSync(path.join(root, 'app/(tabs)/tawaf.tsx'), 'utf8');
    const elderlySrc = fs.readFileSync(
      path.join(root, 'src/components/ElderlyModeOverlay.tsx'),
      'utf8'
    );

    expect(tawafSrc).toContain('buildReduceConfirmCopy');
    expect(tawafSrc).toContain('Alert.alert(confirmCopy.title, confirmCopy.body');
    expect(elderlySrc).toContain('buildReduceConfirmCopy');
    expect(elderlySrc).toContain('Alert.alert(confirmCopy.title, confirmCopy.body');
  });
});
