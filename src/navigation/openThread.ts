/**
 * Stage 1 round 3 (R3-HJ1): the one way to open a chat thread. expo-router renders a screen without its own
 * presentation that is pushed above a modal as a modal too (getModalRouteKeys), and a thread shown that way, often a
 * second instance of a thread still mounted below, is where Send did nothing on device.
 *
 * Round 4: two kinds of opener.
 *  - 'screen' (default): the user picked a chat on the screen in front (a modal included). The modal-presented routes
 *    are removed (the lowest one is replaced by the thread), so a thread is never left above the modal it came from.
 *  - 'global' (notification tap, warm message link, call "voice note"): it can fire over an unrelated modal the user is
 *    working in (a half-typed group-create form, the SOS card). It never removes a modal: a thread that is not open is
 *    pushed, and Back returns to the intact modal.
 * For both, a thread that is already in the stack is never stacked a second time: the stack goes back to it, except a
 * global opener leaves it where it is when it sits directly under a modal (the user's modal is kept; closing it shows
 * the chat) or when a modal above it holds typed input (INPUT_MODALS).
 * A legacy 'group' id is the ACTIVE group and a legacy 'dm:<id>' the active group's DM (thread.tsx renders them that way).
 * Step 3 (R4): a screen opener only removes the modals above the topmost thread.
 */
import { router } from 'expo-router';
import { canonicalThreadId } from '@/mesh/ChatModel';
import { useMeshStore } from '@/store/useMeshStore';

export const THREAD_ROUTE = '(modals)/thread';

/** Root-stack screens declared with a modal presentation in app/_layout.tsx (a test keeps the two in sync). */
export const MODAL_ROUTES: ReadonlySet<string> = new Set([
  '(modals)/qr-pairing', '(modals)/sos-lost-card', '(modals)/permit-vault', '(modals)/sign-ocr', '(modals)/pack-manager',
  '(modals)/profile-setup', '(modals)/image-credits', '(modals)/walkie', '(modals)/group-roster', '(modals)/trip-pass',
  '(modals)/settings', '(modals)/permissions-guide', '(modals)/hajj-companion', '(modals)/radio-diagnostics',
  '(modals)/connection-status', '(modals)/new-chat', '(modals)/person-profile', '(modals)/linked-networks',
  '(modals)/report-problem', '(modals)/requests', '(modals)/group-wifi', '(modals)/status', '(modals)/group-create', '(modals)/group-edit',
  '(modals)/friends', '(modals)/friend-chat', '(modals)/people-nearby', '(modals)/profile-qr-scan', '(modals)/take-me-back',
  '(modals)/heat-medical', '(modals)/heat-first-aid', '(modals)/medical-card', '(modals)/phrase-cards',
  '(modals)/show-to-police', '(modals)/hajj-guides', '(modals)/lost-and-found', '(modals)/safety-taxis',
  '(modals)/money-tools', '(modals)/timings', '(modals)/backup', '(modals)/files', '(modals)/family-live', '(modals)/journal',
  '(modals)/agency-dashboard', '(modals)/hotel-template', '(modals)/phrasebook', '(modals)/wayfinder', '(modals)/fiqh-guide',
  '(modals)/toolkit', '(modals)/smartpath-selftest',
]);

/**
 * Step 3 (R2): modal routes whose screen has a text field the user may be typing in. A global opener never removes one of
 * these to reach a chat further down (a test keeps the set in sync with app/(modals)).
 */
export const INPUT_MODALS: ReadonlySet<string> = new Set([
  '(modals)/agency-dashboard', '(modals)/backup', '(modals)/friend-chat', '(modals)/group-create', '(modals)/group-edit',
  '(modals)/group-wifi', '(modals)/hajj-guides', '(modals)/heat-medical', '(modals)/hotel-template', '(modals)/journal',
  '(modals)/linked-networks', '(modals)/money-tools', '(modals)/permit-vault', '(modals)/phrase-cards', '(modals)/phrasebook',
  '(modals)/person-profile', '(modals)/profile-qr-scan', '(modals)/profile-setup', '(modals)/qr-pairing', '(modals)/sign-ocr', '(modals)/sos-lost-card',
  '(modals)/status', '(modals)/timings',
]);

export interface ThreadParams {
  id: string;
  groupId?: string;
  focus?: string;
  replyId?: string;
}
export interface ThreadHref {
  pathname: '/(modals)/thread';
  params: ThreadParams;
}
export interface StackRouteLike {
  name: string;
  params?: Record<string, unknown>;
}
interface StateLike {
  routes?: Array<{ name: string; params?: object; state?: unknown }>;
}

/** POP `dismiss` routes, then push the thread, replace the route on top with it, or stop (it is already on top). */
export interface OpenThreadPlan {
  dismiss: number;
  then: 'push' | 'replace' | 'none';
}

/** The app's root Stack (app/_layout.tsx) sits under expo-router's internal "__root" slot. */
export function appStackRoutes(rootState: unknown): StackRouteLike[] | undefined {
  let s = rootState as StateLike | undefined;
  while (s?.routes?.length === 1) {
    const only = s.routes[0];
    if (only?.name !== '__root') break;
    s = only.state as StateLike | undefined;
  }
  if (!s?.routes?.length) return undefined;
  return s.routes.map((r) => ({ name: r.name, params: r.params as Record<string, unknown> | undefined }));
}

/**
 * What a thread route shows: its id, with a legacy 'group' id resolved to the active group and (step 3, R1) a legacy
 * 'dm:<id>' id resolved to the active group's DM with that member, as thread.tsx (messageBelongsToThread) shows them.
 */
function canonicalThread(id: unknown, activeGroupId: string | undefined): string | undefined {
  if (typeof id !== 'string' || !id) return undefined;
  return canonicalThreadId(id, activeGroupId);
}

export type OpenThreadOrigin = 'screen' | 'global';
export interface OpenThreadOptions {
  origin?: OpenThreadOrigin;
  /** The active group (useMeshStore group), which a legacy 'group' thread shows. */
  activeGroupId?: string;
}

export function planOpenThread(routes: StackRouteLike[] | undefined, params: ThreadParams, opts: OpenThreadOptions = {}): OpenThreadPlan {
  if (!routes?.length) return { dismiss: 0, then: 'push' };
  const fresh = Boolean(params.focus || params.replyId); // a message to focus or reply to needs a fresh instance
  const target = canonicalThread(params.id, opts.activeGroupId);
  const isModal = (r: StackRouteLike) => MODAL_ROUTES.has(r.name);
  let open = -1;
  if (target !== undefined) {
    for (let i = routes.length - 1; i >= 0; i--) {
      const r = routes[i]!;
      if (r.name === THREAD_ROUTE && canonicalThread(r.params?.id, opts.activeGroupId) === target) {
        open = i;
        break;
      }
    }
  }
  if (open >= 0) {
    const above = routes.length - 1 - open;
    if (opts.origin === 'global') {
      const coverIdx = routes.findIndex((r, i) => i > open && isModal(r));
      // Directly under the first modal above it: the chat stays where it is and closing the modal shows it (no copy).
      if (coverIdx === open + 1) return { dismiss: 0, then: 'none' };
      // Other chats sit in between (R2): go back to it, unless a modal above holds typed input, which is kept.
      if (coverIdx > open && routes.slice(open + 1).some((r) => INPUT_MODALS.has(r.name))) return { dismiss: 0, then: 'none' };
    }
    return { dismiss: above, then: fresh ? 'replace' : 'none' };
  }
  if (opts.origin === 'global') return { dismiss: 0, then: 'push' };
  // R4: a screen opener acts from the screen in front; modals below the topmost thread (one a notification pushed
  // above a form) are not that screen's and stay.
  let topThread = -1;
  for (let i = routes.length - 1; i >= 0; i--) {
    if (routes[i]!.name === THREAD_ROUTE) {
      topThread = i;
      break;
    }
  }
  const firstModal = routes.findIndex((r, i) => i > topThread && isModal(r));
  if (firstModal < 0) return { dismiss: 0, then: 'push' };
  // Every route from the first modal up is shown as a modal (a route without a presentation above a modal is one too).
  return { dismiss: routes.length - firstModal - 1, then: 'replace' };
}

type RootStateReader = () => unknown;
let readRootState: RootStateReader | undefined;
/** ImperativeRouterGuard registers the live navigation container's getRootState here. */
export function registerRootStateReader(reader: RootStateReader | undefined): void {
  readRootState = reader;
}

/** A second tap before the first navigation lands would plan from the old stack and pop the wrong routes. */
const REPEAT_GUARD_MS = 700;
let lastOpenAt = -Infinity;

export interface ThreadRouter {
  push: (href: ThreadHref) => void;
  replace: (href: ThreadHref) => void;
  dismiss: (count?: number) => void;
}

export function openThreadWith(r: ThreadRouter, getRootState: RootStateReader | undefined, href: ThreadHref, now = Date.now(), opts: OpenThreadOptions = {}): void {
  if (now - lastOpenAt < REPEAT_GUARD_MS) return;
  lastOpenAt = now;
  let routes: StackRouteLike[] | undefined;
  try {
    routes = appStackRoutes(getRootState?.());
  } catch {
    routes = undefined;
  }
  const plan = planOpenThread(routes, href.params, opts);
  if (plan.dismiss > 0) r.dismiss(plan.dismiss);
  if (plan.then === 'push') r.push(href);
  else if (plan.then === 'replace') r.replace(href);
}

export function openThread(href: ThreadHref, opts: { origin?: OpenThreadOrigin } = {}): void {
  let activeGroupId: string | undefined;
  try {
    activeGroupId = useMeshStore.getState().group?.groupId;
  } catch {
    activeGroupId = undefined;
  }
  openThreadWith(router as unknown as ThreadRouter, readRootState, href, Date.now(), { origin: opts.origin, activeGroupId });
}
