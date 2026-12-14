// QA18 (port of RoamMesh d47b307): the picker hands over the original file (quality 1, no full-size
// re-encode) because every caller resizes afterwards, and the private composer shows a translated
// "Preparing photo…" indicator from the moment the picker returns.
import { readFileSync } from 'fs';
import { join } from 'path';
import { photoViewerStrings } from '@/i18n/photoViewerStrings';

const src = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');

test('photo pickers request quality 1 and callers still resize', () => {
  const tools = src('src/engines/ImageTools.ts');
  expect(tools).not.toMatch(/quality:\s*0\.8/);
  expect(tools.match(/quality:\s*1\b/g)?.length).toBe(2);
  expect(src('src/components/chat/NativeFriendMediaActions.tsx')).toMatch(/makeChatPhoto\(selected,100_000\)/);
});

test('the private composer shows a preparing indicator with progress', () => {
  const ui = src('src/components/chat/NativeFriendMediaActions.tsx');
  expect(ui).toContain('testID="friendPhotoPreparing"');
  expect(ui).toMatch(/setPreparing\(\{done:0,of:choices\.length\}\)/);
  expect(ui).toMatch(/setPreparing\(null\)/);
  expect(photoViewerStrings('en').preparing).toBe('Preparing photo…');
  for (const lang of ['ar', 'ur', 'fa', 'fr', 'es', 'de', 'id', 'ms', 'tr', 'ru', 'hi', 'bn', 'zh']) {
    const s = photoViewerStrings(lang).preparing;
    expect(s).toBeTruthy();
    expect(s).not.toBe('Preparing photo…');
  }
});
