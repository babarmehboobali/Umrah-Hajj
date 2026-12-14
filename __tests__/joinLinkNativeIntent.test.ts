/**
 * Stage 1 H4: opening an umrahoffline://join link showed expo-router's "Unmatched Route" page under the "Join this
 * group?" dialog, printing the whole link including the group key k=. expo-router now hands such links to nobody
 * (the Linking listener in app/_layout.tsx handles them); other links are untouched.
 */
import * as fs from 'fs';
import * as path from 'path';
import { isListenerHandledLink, redirectSystemPath } from '@/navigation/nativeIntent';

const root = path.join(__dirname, '..');
const JOIN = 'umrahoffline://join?room=g123&k=c2VjcmV0LWdyb3VwLWtleS1ub3QtcmVhbA%3D%3D&name=Family';
const MSG = 'umrahoffline://msg?d=abc';

describe('Stage 1 H4: join and message links never reach expo-router', () => {
  it('a join link while the app is open: no navigation at all (the key is never in a route)', () => {
    expect(redirectSystemPath({ path: JOIN, initial: false })).toBeNull();
    expect(redirectSystemPath({ path: MSG, initial: false })).toBeNull();
  });

  it('a join link that cold-starts the app: the home route, not the link', () => {
    expect(redirectSystemPath({ path: JOIN, initial: true })).toBe('/');
    expect(redirectSystemPath({ path: MSG, initial: true })).toBe('/');
  });

  it('path forms expo-router may pass are recognised; other links pass through unchanged', () => {
    for (const p of [JOIN, 'umrahoffline:///join?k=x', '/join?room=a&k=b', 'join?k=b', 'UMRAHOFFLINE://JOIN?k=b', '/msg?d=1']) {
      expect(isListenerHandledLink(p)).toBe(true);
    }
    for (const p of ['/(tabs)/chat', 'umrahoffline://(modals)/thread?id=g:1', '/joined-groups', 'umrahoffline://joinx', '/']) {
      expect(isListenerHandledLink(p)).toBe(false);
      expect(redirectSystemPath({ path: p, initial: false })).toBe(p);
    }
  });

  it('app/+native-intent.tsx exports it (expo-router finds the file by this exact name)', () => {
    const src = fs.readFileSync(path.join(root, 'app/+native-intent.tsx'), 'utf8');
    expect(src).toMatch(/export \{ redirectSystemPath \} from '@\/navigation\/nativeIntent'/);
    // The listener that shows "Join this group?" stays in place and logs nothing.
    const layout = fs.readFileSync(path.join(root, 'app/_layout.tsx'), 'utf8');
    expect(layout).toContain('decodeDeepLinkInvite(url)');
    expect(layout).not.toMatch(/console\.\w+\([^)]*url/);
  });
});
