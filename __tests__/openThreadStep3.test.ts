/**
 * §99 step 3, Stage 1 residuals for planOpenThread:
 * R1 (hajj medium): a legacy 'dm:<id>' id (chat notifications, CallEngine dmThread) was not canonicalised, so a tap on a
 *    DM notification while 'g:<G>:dm:<id>' sat under a modal pushed a second, modal-presented copy of that DM (the
 *    round-2 Send-failure condition). 'dm:<id>' now means the active group's DM with that member, on both sides.
 * R2 (hajj medium): a global opener did nothing when the requested thread was anywhere under a modal, even with other
 *    threads in between, so closing the modal showed a different chat. The no-op now applies only when the thread is
 *    directly below the first modal above it. Otherwise the stack goes back to the thread (no second copy), unless a
 *    modal above it holds typed input (INPUT_MODALS): then the user's input wins and nothing navigates (documented).
 * R4 (hajj low): a screen opener inside a thread that a notification pushed above a form modal (group-create, the SOS
 *    card) replaced that form modal. Screen openers now only remove the modals ABOVE the topmost thread.
 */
import { INPUT_MODALS, MODAL_ROUTES, THREAD_ROUTE, planOpenThread, type StackRouteLike } from '@/navigation/openThread';

const G1 = 'grpOne';
const tabs: StackRouteLike = { name: '(tabs)' };
const thread = (id: string, groupId?: string): StackRouteLike => ({ name: THREAD_ROUTE, params: groupId ? { id, groupId } : { id } });
const roster: StackRouteLike = { name: '(modals)/group-roster' };
const walkie: StackRouteLike = { name: '(modals)/walkie' };
const profile: StackRouteLike = { name: '(modals)/person-profile' };
const groupCreate: StackRouteLike = { name: '(modals)/group-create' };
const sosCard: StackRouteLike = { name: '(modals)/sos-lost-card' };
const global = { origin: 'global' as const, activeGroupId: G1 };

describe('R1: a legacy dm:<id> notification id is the active group DM', () => {
  it('DM 7 open under a modal + notification "dm:7": no second, modal-presented copy', () => {
    expect(planOpenThread([tabs, thread(`g:${G1}:dm:7`, G1), walkie], { id: 'dm:7' }, global)).toEqual({ dismiss: 0, then: 'none' });
  });
  it('DM 7 on top + notification "dm:7": stays', () => {
    expect(planOpenThread([tabs, thread(`g:${G1}:dm:7`, G1)], { id: 'dm:7' }, global)).toEqual({ dismiss: 0, then: 'none' });
  });
  it('a legacy dm:7 route below matches a group-scoped request too (screen opener goes back to it)', () => {
    expect(planOpenThread([tabs, thread('dm:7'), profile], { id: `g:${G1}:dm:7`, groupId: G1 }, { activeGroupId: G1 })).toEqual({ dismiss: 1, then: 'none' });
  });
  it('another group DM with the same member number is a different chat', () => {
    expect(planOpenThread([tabs, thread('g:grpTwo:dm:7', 'grpTwo'), walkie], { id: 'dm:7' }, global)).toEqual({ dismiss: 0, then: 'push' });
  });
  it('with no active group, dm:7 matches only dm:7', () => {
    expect(planOpenThread([tabs, thread(`g:${G1}:dm:7`, G1)], { id: 'dm:7' }, { origin: 'global' })).toEqual({ dismiss: 0, then: 'push' });
    expect(planOpenThread([tabs, thread('dm:7')], { id: 'dm:7' }, { origin: 'global' })).toEqual({ dismiss: 0, then: 'none' });
  });
});

describe('R2: the global no-op applies only when the thread is directly below the first modal', () => {
  it('[tabs, dm7, G1, Group info] + notification for DM 7: back to DM 7 (Group info has no typed input)', () => {
    expect(planOpenThread([tabs, thread(`g:${G1}:dm:7`, G1), thread(`g:${G1}`, G1), roster], { id: 'dm:7' }, global)).toEqual({ dismiss: 2, then: 'none' });
  });
  it('the same with a message to focus: back to it with a fresh instance', () => {
    expect(planOpenThread([tabs, thread(`g:${G1}:dm:7`, G1), thread(`g:${G1}`, G1), walkie], { id: `g:${G1}:dm:7`, focus: 'm1' }, global)).toEqual({ dismiss: 2, then: 'replace' });
  });
  it('directly below the first modal: still the documented no-op (closing the modal shows the chat)', () => {
    expect(planOpenThread([tabs, thread(`g:${G1}`, G1), roster], { id: `g:${G1}` }, global)).toEqual({ dismiss: 0, then: 'none' });
  });
  it('a modal with typed input above (group-create, SOS card, contact nickname): nothing navigates, the input is kept', () => {
    expect(planOpenThread([tabs, thread(`g:${G1}:dm:7`, G1), thread(`g:${G1}`, G1), profile], { id: 'dm:7' }, global)).toEqual({ dismiss: 0, then: 'none' });
    expect(planOpenThread([tabs, thread(`g:${G1}:dm:7`, G1), thread(`g:${G1}`, G1), groupCreate], { id: 'dm:7' }, global)).toEqual({ dismiss: 0, then: 'none' });
    expect(planOpenThread([tabs, thread(`g:${G1}:dm:7`, G1), thread(`g:${G1}`, G1), roster, sosCard], { id: 'dm:7' }, global)).toEqual({ dismiss: 0, then: 'none' });
  });
});

describe('R4: screen openers inside a notification-pushed thread keep the form modal below it', () => {
  it('[tabs, group-create, G] + Reply privately: the DM is pushed; group-create stays', () => {
    expect(planOpenThread([tabs, groupCreate, thread(`g:${G1}`, G1)], { id: `g:${G1}:dm:7`, groupId: G1, replyId: 'm3' }, { activeGroupId: G1 })).toEqual({ dismiss: 0, then: 'push' });
  });
  it('[tabs, SOS card, G, profile] + Message: only the profile above the thread is replaced', () => {
    expect(planOpenThread([tabs, sosCard, thread(`g:${G1}`, G1), profile], { id: `g:${G1}:dm:7`, groupId: G1 }, { activeGroupId: G1 })).toEqual({ dismiss: 0, then: 'replace' });
  });
  it('no thread above the modals: the lowest modal is replaced, as before', () => {
    expect(planOpenThread([tabs, roster, profile], { id: `g:${G1}:dm:7`, groupId: G1 }, { activeGroupId: G1 })).toEqual({ dismiss: 1, then: 'replace' });
  });
});

describe('INPUT_MODALS lists every modal route whose screen has a text field', () => {
  it('kept in sync with app/(modals)', () => {
    const fs = jest.requireActual('fs') as typeof import('fs');
    const path = jest.requireActual('path') as typeof import('path');
    const dir = path.join(__dirname, '..', 'app', '(modals)');
    const missing: string[] = [];
    for (const route of MODAL_ROUTES) {
      const file = path.join(dir, `${route.replace('(modals)/', '')}.tsx`);
      if (!fs.existsSync(file)) continue;
      if (/TextInput/.test(fs.readFileSync(file, 'utf8')) && !INPUT_MODALS.has(route)) missing.push(route);
    }
    expect(missing).toEqual([]);
    for (const r of INPUT_MODALS) expect(MODAL_ROUTES.has(r)).toBe(true);
  });
});
