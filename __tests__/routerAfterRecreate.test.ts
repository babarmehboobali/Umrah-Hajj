/**
 * QA 2026-12-01 follow-up (high): taps that use the global router did nothing (or crashed) after Android recreated the
 * activity for a font scale change.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { healImperativeRouter } from '@/navigation/imperativeRouterHeal';

const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');

/**
 * Same shape as expo-router 58's global state: one shared container ref and one shared router object that each
 * navigation container binds on mount and resets to throwing stubs on unmount (global-state/routingQueueContext.js).
 */
function makeExpoRouterGlobals() {
  const unbound = {
    push: () => {
      throw new Error('The imperative router is unavailable before the first render has finished.');
    },
  };
  const sharedRef: { current: object | null } = { current: null };
  const sharedRouter: { push: (href: string) => void } = { ...unbound };
  const mountContainer = (container: object, enqueue: (href: string) => void) => {
    sharedRef.current = container;
    Object.assign(sharedRouter, { push: (href: string) => enqueue(href) });
    return () => {
      sharedRef.current = null;
      Object.assign(sharedRouter, unbound);
    };
  };
  return { sharedRef, sharedRouter, mountContainer };
}

describe('Router after activity recreation (high)', () => {
  it('re-binds the shared router when the old root unmounts after the new one mounted', () => {
    const g = makeExpoRouterGlobals();
    const oldQueue: string[] = [];
    const newQueue: string[] = [];
    const unmountOld = g.mountContainer({ id: 'old' }, (h) => oldQueue.push(h));
    const newContainer = { id: 'new' };
    // Order seen on the device: new root binds first, the old root's cleanup runs ~30 ms later.
    g.mountContainer(newContainer, (h) => newQueue.push(h));
    unmountOld();
    expect(() => g.sharedRouter.push('/(modals)/thread')).toThrow(/unavailable/);

    const liveRouter = { push: (h: string) => newQueue.push(h) };
    expect(healImperativeRouter(g.sharedRef, g.sharedRouter, liveRouter, newContainer)).toBe(true);
    g.sharedRouter.push('/(modals)/thread');
    expect(newQueue).toEqual(['/(modals)/thread']);
    expect(oldQueue).toEqual([]);
    expect(g.sharedRef.current).toBe(newContainer);
  });

  it('never takes the ref from a container that is bound (an old tree cannot steal it back)', () => {
    const g = makeExpoRouterGlobals();
    const q: string[] = [];
    const current = { id: 'current' };
    g.mountContainer(current, (h) => q.push(h));
    const stale = { push: () => undefined };
    expect(healImperativeRouter(g.sharedRef, g.sharedRouter, stale, { id: 'old' })).toBe(false);
    expect(g.sharedRef.current).toBe(current);
    g.sharedRouter.push('/x');
    expect(q).toEqual(['/x']);
    expect(healImperativeRouter(g.sharedRef, g.sharedRouter, stale, undefined)).toBe(false);
  });

  it('the root layout renders the guard, built on useRouter() and the live container context', () => {
    expect(read('app/_layout.tsx')).toMatch(/<ErrorBoundary>\s*\{\/\*[^]*?\*\/\}\s*<ImperativeRouterGuard \/>/);
    const guard = read('src/navigation/ImperativeRouterGuard.tsx');
    expect(guard).toContain('useRouter()');
    expect(guard).toContain('useContext(NavigationContainerRefContext)');
    expect(guard).toContain('healImperativeRouter(sharedRef, router, liveRouter, liveContainer)');
  });
});

