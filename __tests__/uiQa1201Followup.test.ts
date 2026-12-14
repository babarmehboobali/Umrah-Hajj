/**
 * QA 2026-12-01 follow-up (low): Arabic last-seen order, "1 members", Back with the in-chat search open, requests
 * subtitle at font 2.0.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { isolateLtrRun } from '@/features/status/ltrIsolate';
import { threadNearbyMembersLine } from '@/features/status/nearbyChatStatus';

const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');
const LRI = '\u2066';
const PDI = '\u2069';

describe('Last-seen time in RTL (low regression)', () => {
  it('Arabic "6:13 م": only the number is isolated, so م stays after the time in RTL order', () => {
    expect(isolateLtrRun('6:13 م', true)).toBe(`${LRI}6:13${PDI} م`);
    expect(isolateLtrRun('06:13 م', true)).toBe(`${LRI}06:13${PDI} م`);
    expect(isolateLtrRun('‏٦:١٣ م', true)).toBe(`${LRI}٦:١٣${PDI} م`);
    expect(isolateLtrRun('6:13 م', false)).toBe('6:13 م');
  });
  it('Urdu with a Latin "PM" keeps the whole run together', () => {
    expect(isolateLtrRun('6:13 PM', true)).toBe(`${LRI}6:13 PM${PDI}`);
  });
});

describe('Member count plural (low)', () => {
  it('en/ur say one member; ar uses its one/two/many forms; others keep the template', () => {
    expect(threadNearbyMembersLine('{nearby} nearby · {members} members', 0, 1, 'en')).toBe('0 nearby · 1 member');
    expect(threadNearbyMembersLine('{nearby} nearby · {members} members', 0, 3, 'en')).toBe('0 nearby · 3 members');
    expect(threadNearbyMembersLine('{nearby} قریب · {members} ارکان', 0, 1, 'ur')).toBe('0 قریب · 1 رکن');
    expect(threadNearbyMembersLine('{nearby} بالجوار · {members} أعضاء', 0, 1, 'ar')).toBe('0 بالجوار · عضو واحد');
    expect(threadNearbyMembersLine('{nearby} بالجوار · {members} أعضاء', 1, 2, 'ar')).toBe('1 بالجوار · عضوان');
    expect(threadNearbyMembersLine('{nearby} بالجوار · {members} أعضاء', 1, 5, 'ar')).toBe('1 بالجوار · 5 أعضاء');
    expect(threadNearbyMembersLine('{nearby} بالجوار · {members} أعضاء', 1, 12, 'ar')).toBe('1 بالجوار · 12 عضوًا');
    expect(threadNearbyMembersLine('{nearby} cerca · {members} miembros', 0, 1, 'es')).toBe('0 cerca · 1 miembros');
    expect(read('app/(modals)/thread.tsx')).toContain('Object.keys(members).length, language)');
  });
});

describe('Thread search and Back (low)', () => {
  it('Back closes the search bar first while it is open', () => {
    const src = read('app/(modals)/thread.tsx');
    expect(src).toMatch(/if \(!searchOpen\) return undefined;\s*const sub = BackHandler\.addEventListener\('hardwareBackPress', \(\) => \{\s*closeSearch\(\);\s*return true;/);
    expect(src).toContain('onPress={closeSearch}');
  });
});

describe('Requests row subtitle at font 2.0 (low)', () => {
  it('caps the subtitle growth and allows a third line', () => {
    expect(read('app/(tabs)/chat.tsx')).toContain(
      '<Text style={[styles.requestsSub, textAlignStyle]} numberOfLines={3} allowFontScaling maxFontSizeMultiplier={1.5}>',
    );
  });
});
