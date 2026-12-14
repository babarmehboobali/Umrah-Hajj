/**
 * Stage 1 round 3 (R3-HJ1): round 2 fixed only the roster's own "Message" buttons. Every other way to open a thread
 * from a modal still pushed the thread above it, and expo-router renders a screen without its own presentation that
 * is pushed above a modal as a modal too (getModalRouteKeys: once a modal is in the stack, every later route without
 * a presentation is modal). That is the state in which Send did nothing on device. Paths:
 *   roster -> Search quick action -> chat-search (shown as a modal) -> result (chat-search.tsx)
 *   roster -> member row -> member profile sheet -> "Message" (MemberProfileSheet.tsx)
 *   connection-status, files, agency-dashboard, person-profile (modals) -> thread
 *   notification tap, message link, call "voice note", Chats row, "reply privately" (may run while a modal is open)
 * One helper (openThread) now opens every thread: it removes the modal-presented routes first and never leaves a
 * thread above a modal; when the same thread is right below the modals, it goes back to it instead of stacking a copy.
 */
import * as fs from 'fs';
import * as path from 'path';
import { MODAL_ROUTES, THREAD_ROUTE, appStackRoutes, openThreadWith, planOpenThread, registerRootStateReader, type StackRouteLike } from '@/navigation/openThread';

const G = 'grp123';
const tabs: StackRouteLike = { name: '(tabs)' };
const groupThread: StackRouteLike = { name: THREAD_ROUTE, params: { id: `g:${G}`, groupId: G } };
const roster: StackRouteLike = { name: '(modals)/group-roster', params: { fromThread: `g:${G}` } };
const search: StackRouteLike = { name: '(modals)/chat-search' };
const href = (params: { id: string; groupId?: string; focus?: string; replyId?: string }) => ({ pathname: '/(modals)/thread' as const, params });

/** Simulates expo-router's stack: which routes would be shown as modals (getModalRouteKeys). */
function modalPresented(routes: StackRouteLike[]): boolean[] {
  let seen = false;
  return routes.map((r) => {
    if (MODAL_ROUTES.has(r.name)) seen = true;
    return seen;
  });
}
/** Applies a plan to a stack the way the stack router does (POP n, then REPLACE top / PUSH). */
function apply(routes: StackRouteLike[], h: ReturnType<typeof href>): StackRouteLike[] {
  const plan = planOpenThread(routes, h.params);
  const next = routes.slice(0, routes.length - plan.dismiss);
  const thread = { name: THREAD_ROUTE, params: h.params };
  if (plan.then === 'push') next.push(thread);
  if (plan.then === 'replace') next[next.length - 1] = thread;
  return next;
}
function expectThreadOnTopNotModal(next: StackRouteLike[], id: string) {
  const top = next[next.length - 1]!;
  expect(top.name).toBe(THREAD_ROUTE);
  expect(top.params?.id).toBe(id);
  expect(modalPresented(next)[next.length - 1]).toBe(false);
  expect(next.filter((r) => r.name === THREAD_ROUTE && r.params?.id === id)).toHaveLength(1);
}

describe('R3-HJ1: a thread is never opened above a modal', () => {
  it('roster -> Search -> result in the same group thread goes back to that thread (focus delivered, no copy)', () => {
    const stack = [tabs, groupThread, roster, search];
    expect(planOpenThread(stack, { id: `g:${G}`, focus: 'm1' })).toEqual({ dismiss: 2, then: 'replace' });
    const next = apply(stack, href({ id: `g:${G}`, focus: 'm1' }));
    expect(next).toHaveLength(2);
    expectThreadOnTopNotModal(next, `g:${G}`);
    expect(next[1]!.params?.focus).toBe('m1');
  });

  it('roster -> Search -> result in another thread replaces the modals with that thread', () => {
    const stack = [tabs, groupThread, roster, search];
    const next = apply(stack, href({ id: `g:${G}:dm:7`, focus: 'm2' }));
    expect(next.map((r) => r.name)).toEqual(['(tabs)', THREAD_ROUTE, THREAD_ROUTE]);
    expectThreadOnTopNotModal(next, `g:${G}:dm:7`);
  });

  it('roster -> member profile sheet -> Message (DM) never stacks above the roster', () => {
    const stack = [tabs, groupThread, roster];
    expect(planOpenThread(stack, { id: `g:${G}:dm:7`, groupId: G })).toEqual({ dismiss: 0, then: 'replace' });
    expectThreadOnTopNotModal(apply(stack, href({ id: `g:${G}:dm:7`, groupId: G })), `g:${G}:dm:7`);
  });

  it('same thread right below the modals and nothing new to show: just go back to it', () => {
    expect(planOpenThread([tabs, groupThread, roster], { id: `g:${G}`, groupId: G })).toEqual({ dismiss: 1, then: 'none' });
    // legacy id: it shows the ACTIVE group (round 4: the requested groupId is not borrowed for it)
    expect(planOpenThread([tabs, groupThread, roster], { id: 'group', groupId: G }, { activeGroupId: G })).toEqual({ dismiss: 1, then: 'none' });
  });

  it('connection-status / files / agency-dashboard / person-profile and stacked modals: thread replaces the lowest modal', () => {
    for (const m of ['(modals)/connection-status', '(modals)/files', '(modals)/agency-dashboard', '(modals)/person-profile']) {
      const next = apply([tabs, { name: m }], href({ id: 'dm:5' }));
      expect(next.map((r) => r.name)).toEqual(['(tabs)', THREAD_ROUTE]);
      expectThreadOnTopNotModal(next, 'dm:5');
    }
    // settings (modal) -> backup (modal) -> files (modal) -> thread
    const deep = [tabs, { name: '(modals)/settings' }, { name: '(modals)/backup' }, { name: '(modals)/files' }];
    expect(planOpenThread(deep, { id: 'dm:5' })).toEqual({ dismiss: 2, then: 'replace' });
    expectThreadOnTopNotModal(apply(deep, href({ id: 'dm:5' })), 'dm:5');
    // a modal that is the first route of the stack (cold-start deep link): still never under the thread
    expectThreadOnTopNotModal(apply([{ name: '(modals)/files' }, search], href({ id: 'dm:5' })), 'dm:5');
  });

  it('no modal open (Chats row, reply privately, notification on the Chats tab): plain push, as before', () => {
    expect(planOpenThread([tabs], { id: `g:${G}` })).toEqual({ dismiss: 0, then: 'push' });
    expect(planOpenThread([tabs, groupThread], { id: `g:${G}:dm:7`, replyId: 'm3' })).toEqual({ dismiss: 0, then: 'push' });
    expect(planOpenThread(undefined, { id: `g:${G}` })).toEqual({ dismiss: 0, then: 'push' });
  });

  it('reads the app stack under expo-router’s internal __root slot', () => {
    const root = { routes: [{ name: '__root', state: { routes: [tabs, groupThread, roster] } }] };
    expect(appStackRoutes(root)?.map((r) => r.name)).toEqual(['(tabs)', THREAD_ROUTE, '(modals)/group-roster']);
    expect(appStackRoutes(undefined)).toBeUndefined();
    expect(appStackRoutes({ routes: [{ name: '__root' }] })).toBeUndefined();
  });

  it('openThread dismisses the modals then replaces/pushes; never push() while a modal is open; a fast double tap opens once', () => {
    const r = { push: jest.fn(), replace: jest.fn(), dismiss: jest.fn() };
    const root = { routes: [{ name: '__root', state: { routes: [tabs, groupThread, roster, search] } }] };
    openThreadWith(r, () => root, href({ id: `g:${G}:dm:7`, groupId: G }), 10_000);
    expect(r.dismiss).toHaveBeenCalledWith(1);
    expect(r.replace).toHaveBeenCalledWith(href({ id: `g:${G}:dm:7`, groupId: G }));
    expect(r.push).not.toHaveBeenCalled();
    openThreadWith(r, () => root, href({ id: `g:${G}:dm:7`, groupId: G }), 10_300); // stale state, second tap
    expect(r.dismiss).toHaveBeenCalledTimes(1);
    expect(r.replace).toHaveBeenCalledTimes(1);
    openThreadWith(r, () => ({ routes: [{ name: '__root', state: { routes: [tabs] } }] }), href({ id: 'dm:9' }), 20_000);
    expect(r.push).toHaveBeenCalledWith(href({ id: 'dm:9' }));
    openThreadWith(r, () => {
      throw new Error('not ready');
    }, href({ id: 'dm:8' }), 30_000);
    expect(r.push).toHaveBeenLastCalledWith(href({ id: 'dm:8' }));
  });

  it('the global entry point uses the registered root-state reader', () => {
    const { router } = jest.requireMock('expo-router') as { router: { push: jest.Mock; replace: jest.Mock; dismiss?: jest.Mock } };
    router.dismiss = jest.fn();
    registerRootStateReader(() => ({ routes: [{ name: '__root', state: { routes: [tabs, { name: '(modals)/connection-status' }] } }] }));
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { openThread } = require('@/navigation/openThread') as typeof import('@/navigation/openThread');
    openThread(href({ id: 'dm:5' }));
    expect(router.replace).toHaveBeenCalledWith(href({ id: 'dm:5' }));
    registerRootStateReader(undefined);
  });

  it('MODAL_ROUTES matches every modal presentation declared in the root layout', () => {
    const layout = fs.readFileSync(path.join(__dirname, '..', 'app/_layout.tsx'), 'utf8');
    const declared = [...layout.matchAll(/<Stack\.Screen name="([^"]+)" options=\{\{[^}]*presentation: '([^']+)'/g)].map((m) => m[1]);
    expect(declared.length).toBeGreaterThan(40);
    expect([...MODAL_ROUTES].sort()).toEqual([...new Set(declared)].sort());
    expect(MODAL_ROUTES.has(THREAD_ROUTE)).toBe(false);
  });

  it('no screen or engine pushes/replaces a thread directly any more; each path uses openThread', () => {
    const root = path.join(__dirname, '..');
    const files: string[] = [];
    const walk = (d: string) => {
      for (const e of fs.readdirSync(path.join(root, d), { withFileTypes: true })) {
        const rel = path.join(d, e.name);
        if (e.isDirectory()) walk(rel);
        else if (/\.tsx?$/.test(e.name)) files.push(rel);
      }
    };
    walk('app');
    walk('src');
    const offenders = files.filter((f) => {
      if (f === path.join('src', 'navigation', 'rosterThreadNav.ts') || f === path.join('src', 'navigation', 'openThread.ts')) return false;
      return /router\.(push|replace|navigate)\(\{\s*pathname: '\/\(modals\)\/thread'/.test(fs.readFileSync(path.join(root, f), 'utf8'));
    });
    expect(offenders).toEqual([]);
    for (const f of [
      'app/(modals)/chat-search.tsx',
      'src/features/profile/MemberProfileSheet.tsx',
      'app/(modals)/connection-status.tsx',
      'app/(modals)/files.tsx',
      'app/(modals)/agency-dashboard.tsx',
      'app/(modals)/person-profile.tsx',
      'src/features/call/callActions.ts',
      'src/engines/NotificationEngine.ts',
      'app/(tabs)/chat.tsx',
      'app/_layout.tsx',
      'app/(modals)/thread.tsx',
    ]) {
      expect([f, fs.readFileSync(path.join(root, f), 'utf8').includes('openThread(')]).toEqual([f, true]);
    }
    const guard = fs.readFileSync(path.join(root, 'src/navigation/ImperativeRouterGuard.tsx'), 'utf8');
    expect(guard).toContain('registerRootStateReader(');
  });
});
