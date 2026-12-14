/**
 * Stage 1 round 4 (review, hajj low x2):
 * 1. planOpenThread canonicalised a legacy 'group' thread below the modals with the REQUESTED groupId, so a 'group'
 *    thread (which thread.tsx always renders as the ACTIVE group) matched any 'g:<G2>': tapping common group G2 in a
 *    person profile above [tabs, thread{id:'group'}] just went back to G1's chat. A legacy 'group' id now means the
 *    active group, on both sides.
 * 2. openThread replaced or popped every modal for every opener, including global ones that fire over an unrelated
 *    modal (notification tap, warm message link, call "voice note"), so a half-typed group-create form or the SOS card
 *    was thrown away. Global openers now never remove a modal: a thread that is not in the stack is pushed (Back returns
 *    to the intact modal); a thread already in the stack under a modal is left there (no second instance of it); with
 *    nothing modal above it, the stack goes back to it.
 */
import { THREAD_ROUTE, openThreadWith, planOpenThread, type StackRouteLike } from '@/navigation/openThread';

const G1 = 'grpOne';
const G2 = 'grpTwo';
const tabs: StackRouteLike = { name: '(tabs)' };
const thread = (id: string, groupId?: string): StackRouteLike => ({ name: THREAD_ROUTE, params: groupId ? { id, groupId } : { id } });
const profile: StackRouteLike = { name: '(modals)/person-profile' };
const groupCreate: StackRouteLike = { name: '(modals)/group-create' };
const sosCard: StackRouteLike = { name: '(modals)/sos-lost-card' };
const roster: StackRouteLike = { name: '(modals)/group-roster' };

describe('R4: a legacy "group" thread is the active group, never the requested one', () => {
  it('[tabs, thread{group}] + profile -> common group G2 opens G2 (not back to G1)', () => {
    const plan = planOpenThread([tabs, thread('group'), profile], { id: `g:${G2}`, groupId: G2 }, { activeGroupId: G1 });
    expect(plan).toEqual({ dismiss: 0, then: 'replace' });
  });
  it('the same tap for the active group still goes back to the legacy thread below', () => {
    expect(planOpenThread([tabs, thread('group'), profile], { id: `g:${G1}`, groupId: G1 }, { activeGroupId: G1 })).toEqual({ dismiss: 1, then: 'none' });
    expect(planOpenThread([tabs, thread(`g:${G1}`, G1), roster], { id: 'group', groupId: G2 }, { activeGroupId: G1 })).toEqual({ dismiss: 1, then: 'none' });
  });
  it('with no active group a legacy "group" thread matches only another legacy "group" thread', () => {
    expect(planOpenThread([tabs, thread('group'), profile], { id: `g:${G2}`, groupId: G2 })).toEqual({ dismiss: 0, then: 'replace' });
    expect(planOpenThread([tabs, thread('group'), profile], { id: 'group' })).toEqual({ dismiss: 1, then: 'none' });
  });
});

describe('R4: global openers (notification, message link, call voice note) never remove a modal', () => {
  const global = { origin: 'global' as const, activeGroupId: G1 };

  it('over group-create (typed form) or the SOS card: the thread is pushed, Back returns to the intact modal', () => {
    expect(planOpenThread([tabs, groupCreate], { id: 'dm:5' }, global)).toEqual({ dismiss: 0, then: 'push' });
    expect(planOpenThread([tabs, thread(`g:${G1}`, G1), sosCard], { id: 'dm:5' }, global)).toEqual({ dismiss: 0, then: 'push' });
    expect(planOpenThread([tabs, { name: '(modals)/settings' }, { name: '(modals)/group-edit' }], { id: `g:${G2}` }, global)).toEqual({ dismiss: 0, then: 'push' });
  });

  it('the requested thread is already under a modal: nothing is removed and no second copy is stacked', () => {
    expect(planOpenThread([tabs, thread(`g:${G1}`, G1), roster, { name: '(modals)/group-edit' }], { id: `g:${G1}` }, global)).toEqual({ dismiss: 0, then: 'none' });
    expect(planOpenThread([tabs, thread('group'), groupCreate], { id: `g:${G1}` }, global)).toEqual({ dismiss: 0, then: 'none' });
    // Step 3 (R2): with another chat in between and no typed input above, the stack goes back to the chat instead.
    expect(planOpenThread([tabs, thread('dm:5'), thread(`g:${G1}`, G1), { name: '(modals)/group-roster' }], { id: 'dm:5', focus: 'm1' }, global)).toEqual({ dismiss: 2, then: 'replace' });
    expect(planOpenThread([tabs, thread('dm:5'), thread(`g:${G1}`, G1), profile], { id: 'dm:5', focus: 'm1' }, global)).toEqual({ dismiss: 0, then: 'none' });
    expect(planOpenThread([tabs, thread('dm:5'), thread(`g:${G1}`, G1), groupCreate], { id: 'dm:5', focus: 'm1' }, global)).toEqual({ dismiss: 0, then: 'none' });
  });

  it('the requested thread is on top: stays (fresh instance only to focus a message)', () => {
    expect(planOpenThread([tabs, thread('dm:5')], { id: 'dm:5' }, global)).toEqual({ dismiss: 0, then: 'none' });
    expect(planOpenThread([tabs, thread('dm:5')], { id: 'dm:5', focus: 'm1' }, global)).toEqual({ dismiss: 0, then: 'replace' });
  });

  it('the requested thread is below other threads with no modal above it: back to it (no second copy)', () => {
    expect(planOpenThread([tabs, thread(`g:${G1}`, G1), thread(`g:${G1}:dm:7`, G1)], { id: `g:${G1}` }, global)).toEqual({ dismiss: 1, then: 'none' });
  });

  it('no modal and the thread not open: plain push, as before', () => {
    expect(planOpenThread([tabs], { id: `g:${G1}` }, global)).toEqual({ dismiss: 0, then: 'push' });
    expect(planOpenThread(undefined, { id: `g:${G1}` }, global)).toEqual({ dismiss: 0, then: 'push' });
  });

  it('openThreadWith with origin global never calls dismiss while a modal is open', () => {
    const r = { push: jest.fn(), replace: jest.fn(), dismiss: jest.fn() };
    const root = { routes: [{ name: '__root', state: { routes: [tabs, groupCreate] } }] };
    openThreadWith(r, () => root, { pathname: '/(modals)/thread', params: { id: 'dm:5' } }, 50_000, global);
    expect(r.dismiss).not.toHaveBeenCalled();
    expect(r.replace).not.toHaveBeenCalled();
    expect(r.push).toHaveBeenCalledWith({ pathname: '/(modals)/thread', params: { id: 'dm:5' } });
  });
});

describe('R4: screen openers never stack a second instance either', () => {
  it('the thread deeper in the stack under a modal: back to it instead of replacing the modal with a copy', () => {
    expect(planOpenThread([tabs, thread('dm:5'), thread(`g:${G1}`, G1), roster], { id: 'dm:5' }, { activeGroupId: G1 })).toEqual({ dismiss: 2, then: 'none' });
  });
  it('reply privately to a member whose DM is below the group thread: back to that DM with the reply', () => {
    expect(planOpenThread([tabs, thread(`g:${G1}:dm:7`, G1), thread(`g:${G1}`, G1)], { id: `g:${G1}:dm:7`, replyId: 'm3' }, { activeGroupId: G1 })).toEqual({ dismiss: 1, then: 'replace' });
  });
});

describe('R4: each global opener says so', () => {
  it('notification tap, message link and call voice note pass origin global', () => {
    const fs = jest.requireActual('fs') as typeof import('fs');
    const path = jest.requireActual('path') as typeof import('path');
    const root = path.join(__dirname, '..');
    for (const f of ['src/engines/NotificationEngine.ts', 'app/_layout.tsx', 'src/features/call/callActions.ts']) {
      expect([f, /openThread\(\{[^;]*\}, \{ origin: 'global' \}\)/.test(fs.readFileSync(path.join(root, f), 'utf8'))]).toEqual([f, true]);
    }
  });
});
