/**
 * Stage 1 round 2 (device, Hajj): thread -> header -> Group info (roster) -> "Message" opened a SECOND thread screen for
 * the same group on top of the roster, and Send there did nothing (the composer kept its text after 3 taps; the message
 * never reached the group). The roster is presented as a modal, and expo-router renders a screen without its own
 * presentation that is pushed above a modal as a modal too (getModalRouteKeys: "has no presentation option, so it is
 * shown as a modal because a modal screen is below it"), so this thread was a second, modal-presented instance of a
 * thread that was still mounted below. No other path opens a thread like that.
 * The roster now never stacks a thread above itself: "Message" for the thread it was opened from goes back to that
 * thread; any other thread (another group, a member DM) replaces the roster.
 */
import * as fs from 'fs';
import * as path from 'path';
import { openThreadFromRoster, rosterThreadNav } from '@/navigation/rosterThreadNav';

const G = 'grp123';

describe('roster -> thread navigation', () => {
  it('Message for the thread the roster was opened from goes back to it (no second thread screen)', () => {
    expect(rosterThreadNav(`g:${G}`, G, `g:${G}`)).toEqual({ kind: 'back' });
    expect(rosterThreadNav(`g:${G}`, G, 'group')).toEqual({ kind: 'back' }); // legacy id of the same group thread
  });

  it('any other thread replaces the roster (never pushed above the modal)', () => {
    expect(rosterThreadNav(`g:${G}`, G, undefined)).toEqual({ kind: 'replace', href: { pathname: '/(modals)/thread', params: { id: `g:${G}`, groupId: G } } });
    expect(rosterThreadNav(`g:${G}:dm:7`, G, `g:${G}`)).toEqual({ kind: 'replace', href: { pathname: '/(modals)/thread', params: { id: `g:${G}:dm:7`, groupId: G } } });
    expect(rosterThreadNav(`g:${G}`, G, 'g:other')).toMatchObject({ kind: 'replace' });
  });

  it('openThreadFromRoster calls back() or replace(), never push()', () => {
    const r = { back: jest.fn(), replace: jest.fn(), push: jest.fn() };
    openThreadFromRoster(r, `g:${G}`, G, `g:${G}`);
    openThreadFromRoster(r, `g:${G}:dm:7`, G, `g:${G}`);
    expect(r.back).toHaveBeenCalledTimes(1);
    expect(r.replace).toHaveBeenCalledWith({ pathname: '/(modals)/thread', params: { id: `g:${G}:dm:7`, groupId: G } });
    expect(r.push).not.toHaveBeenCalled();
  });

  it('the roster uses it for its thread links, and the thread header says which thread opened the roster', () => {
    const roster = fs.readFileSync(path.join(__dirname, '..', 'app/(modals)/group-roster.tsx'), 'utf8');
    expect(roster).not.toMatch(/router\.push\(\{\s*pathname: '\/\(modals\)\/thread'/);
    expect(roster.match(/openThreadFromRoster\(/g)?.length).toBeGreaterThanOrEqual(2);
    const thread = fs.readFileSync(path.join(__dirname, '..', 'app/(modals)/thread.tsx'), 'utf8');
    expect(thread).not.toContain("router.push('/(modals)/group-roster')");
    expect(thread).toMatch(/pathname: '\/\(modals\)\/group-roster', params: \{ fromThread: thread \}/);
  });
});
