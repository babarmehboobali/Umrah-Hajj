/**
 * Stage 1 round 4 (open item from round 3; the RoamMesh review found the same as a medium): thread.tsx ran
 * markThreadRead, cleared the notification and sent read receipts on [msgs.length, thread] even while the thread was
 * covered (a DM opened by "reply privately" or a notification above it, a modal on top). New messages then got "Read"
 * receipts while the user was looking at another screen. The effect now runs only while the thread is focused; when it
 * regains focus it runs again, and leaving it still marks it read up to that moment (useFocusEffect cleanup).
 */
import * as fs from 'fs';
import * as path from 'path';

const src = fs.readFileSync(path.join(__dirname, '..', 'app', '(modals)', 'thread.tsx'), 'utf8');

describe('R4: a covered thread never marks read or sends read receipts', () => {
  it('the read/receipt effect is gated on focus and re-runs when focus returns', () => {
    expect(src).toMatch(/import \{[^}]*useIsFocused[^}]*\} from 'expo-router';/);
    expect(src).toContain('const isFocused = useIsFocused();');
    const at = src.indexOf('void p2pMeshController.sendReadReceipts(ids)');
    expect(at).toBeGreaterThan(0);
    // Round 2: the deps also carry the canonical read id and appActive (receipts once the app is active, device S2 R6).
    const end = src.indexOf('}, [msgs.length, readThread, isFocused, appActive]);', at);
    expect(end).toBeGreaterThan(at);
    const effect = src.slice(src.lastIndexOf('useEffect(() => {', at), end);
    expect(effect).toMatch(/useEffect\(\(\) => \{\s*if \(!isFocused\) return undefined;/);
  });
});
