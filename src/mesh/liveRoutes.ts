/**
 * Review t386u: LinkRouter wired into the live send path.
 * Every sealed frame for the user's own group goes through LinkRouter.sendSos-style fan-out over every healthy route
 * (radio mesh + our own E2EE internet bridge). Fan-out instead of first-success failover on purpose: a member out of
 * radio range must still get the message over the internet even when another member is nearby.
 * The radio route never "fails" (0 links just means nobody is connected yet; store-and-forward retries), so its breaker
 * never opens; the internet route is skipped while offline/off, and policy refusals are not counted as failures.
 * Delivery indicators are honest: "handed to N phones", "queued for internet upload", or "nobody yet".
 */
import { LinkRouter, type RouteId, type RouteTransport } from '@/interop/router/LinkRouter';
import type { WireFrame } from '@/mesh/MeshProtocol';

export interface LiveRouteDeps {
  broadcast(frame: WireFrame): Promise<number>;
  radioAvailable(): boolean;
  internetUsable(): boolean;
  offerInternet(frame: WireFrame): boolean;
}

export interface RouteOutcome {
  meshLinks: number;
  routes: RouteId[];
}

export function createLiveRouter(deps: LiveRouteDeps) {
  // Review H01: no shared lastLinks/lastInternet. Every route() call gets its own result slot keyed by the (unique)
  // frame id, so a chat send, an SOS repeat and an outbox retry running at the same time cannot overwrite each other.
  const results = new Map<string, { links: number; internet: boolean }>();
  const slot = (msgId: string) => {
    let r = results.get(msgId);
    if (!r) {
      r = { links: 0, internet: false };
      results.set(msgId, r);
    }
    return r;
  };
  const mesh: RouteTransport = {
    id: 'mesh',
    isAvailable: () => deps.radioAvailable(),
    send: async (m) => {
      const links = await deps.broadcast(m.body as WireFrame);
      slot(m.msgId).links += Math.max(0, links || 0);
    },
  };
  const internet: RouteTransport = {
    id: 'internet',
    isAvailable: () => deps.internetUsable(),
    send: async (m) => {
      // A policy refusal (channel not bridged, battery, duplicate) is not a link failure: never trip the breaker for it.
      if (deps.offerInternet(m.body as WireFrame)) slot(m.msgId).internet = true;
    },
  };
  const router = new LinkRouter([mesh, internet], { timeoutMs: 8000 });
  return {
    router,
    async route(frame: WireFrame, sos: boolean): Promise<RouteOutcome> {
      const mine = { links: 0, internet: false };
      results.set(frame.id, mine);
      try {
        const r = await router.sendSos({ msgId: frame.id, kind: sos ? 'sos' : 'text', body: frame });
        const routes = r.delivered.filter((id) => (id === 'mesh' ? mine.links > 0 : id === 'internet' ? mine.internet : true));
        return { meshLinks: mine.links, routes };
      } finally {
        if (results.get(frame.id) === mine) results.delete(frame.id);
      }
    },
    /** In-flight result slots (bounded by concurrent sends; exposed for tests). */
    get inFlight(): number {
      return results.size;
    },
  };
}

export type LiveRouter = ReturnType<typeof createLiveRouter>;
