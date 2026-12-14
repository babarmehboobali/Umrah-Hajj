jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(async () => null), setItemAsync: jest.fn(async () => undefined), AFTER_FIRST_UNLOCK: 0 }));
/**
 * LIVE Nostr round-trip (skipped unless LIVE_NOSTR=1): app A posts a public note with the app's own code; an
 * independent client B (different key, separate WebSocket) on each public relay must receive it via the hashtag filter.
 */
import { buildPublicNote, acceptNostrEvent } from '@/interop/internetLinks';
import { NostrRelayClient, getPublicKey, type NostrEvent, type WsLike } from '@/interop/nostr/nip01';
import { LINKS_CONFIG } from '@/config/links';
import { randomBytes } from 'crypto';

const live = process.env.LIVE_NOSTR === '1' ? describe : describe.skip;
const connect = (u: string) => new (globalThis as unknown as { WebSocket: new (u: string) => WsLike }).WebSocket(u);
const key = () => randomBytes(32).toString('hex');

live('LIVE Nostr public channel round-trip', () => {
  jest.setTimeout(60_000);
  for (const relay of LINKS_CONFIG.nostrRelays) {
    it(`round-trips via ${relay}`, async () => {
      const secA = key();
      const secB = key();
      const pubB = getPublicKey(secB);
      const text = `${process.env.LIVE_TEXT ?? 'SmartPath link test'} ${Date.now()}`;
      const got: NostrEvent[] = [];
      const b = new NostrRelayClient(relay, connect, (_s, e) => { if (acceptNostrEvent(e, pubB)) got.push(e); });
      const a = new NostrRelayClient(relay, connect, () => {});
      await b.open();
      b.subscribe('rt', { kinds: [1], '#t': [LINKS_CONFIG.nostrHashtag], since: Math.floor(Date.now() / 1000) - 60 });
      await a.open();
      const ev = buildPublicNote(text, secA, Date.now(), randomBytes(32));
      const res = await a.publish(ev);
      const t0 = Date.now();
      while (!got.some((e) => e.id === ev.id) && Date.now() - t0 < 20_000) await new Promise((r) => setTimeout(r, 250));
      a.close(); b.close();
      // eslint-disable-next-line no-console
      console.log(`${relay}: OK=${res.ok} msg="${res.message}" received_by_B=${got.some((e) => e.id === ev.id)} in ${Date.now() - t0} ms id=${ev.id}`);
      expect(res.ok).toBe(true);
      expect(got.some((e) => e.id === ev.id && e.content === text)).toBe(true);
    });
  }
});
