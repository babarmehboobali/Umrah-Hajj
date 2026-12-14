import * as fs from 'fs';
import * as path from 'path';
import { DM_CAPABLE_NETWORKS, LINKED_MAX, LINKED_RADIO_EXPIRE_MS, makeLinkedPerson, noteLinkedPerson, visibleLinkedPeople } from '@/features/nearby/linkedPeople';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

describe('People nearby: linked networks (t476u/t477u)', () => {
  it('labels, sanitises and never offers a request on public-only networks', () => {
    const p = makeLinkedPerson('bitchat', 'ab12cd34ef56', 'Al\u202Eice', 'radio', 1000)!;
    expect(p.key).toBe('bitchat:ab12cd34ef56');
    expect(p.nick).toBe('Alice');
    expect(p.canRequest).toBe(false);
    expect(DM_CAPABLE_NETWORKS).toEqual([]);
    expect(makeLinkedPerson('bitchat', '', 'x', 'radio', 1)).toBeNull();
    expect(makeLinkedPerson('nostr', 'ff', '', 'internet', 1)!.nick).toBe('nostr-ff');
  });

  it('expires, caps and hides blocked people', () => {
    let l = {};
    l = noteLinkedPerson(l, makeLinkedPerson('bitchat', 'a1', 'a', 'radio', 0)!, 0);
    l = noteLinkedPerson(l, makeLinkedPerson('bitchat', 'b2', 'b', 'radio', 10)!, 10);
    expect(visibleLinkedPeople(l, ['bitchat:b2'], 20).map((p) => p.senderId)).toEqual(['a1']);
    expect(visibleLinkedPeople(l, [], LINKED_RADIO_EXPIRE_MS + 5)).toHaveLength(1);
    for (let i = 0; i < LINKED_MAX + 20; i++) l = noteLinkedPerson(l, makeLinkedPerson('bitchat', `c${i}`, 'c', 'radio', 100 + i)!, 100 + i);
    expect(Object.keys(l).length).toBe(LINKED_MAX);
  });

  it('is wired: BitChat service feeds peers and relays, internet links feed authors, UI is view-only with a toggle', () => {
    const svc = read('src/interop/bitchatService.ts');
    expect(svc).toContain('noteLinkedPeers(res.peers, now);');
    expect(svc).toContain("for (const f of res.relay ?? []) void this.deps.link.write('bitchat', f);");
    expect(svc).toContain('clearLinkedPeople();');
    expect(read('src/interop/internetLinks.ts')).toContain("noteLinkedPeer(m.net, m.senderId, m.senderNick, 'internet', m.timestampMs);");
    const ui = read('src/components/LinkedPeopleSection.tsx');
    expect(ui).toContain('r.nbViewOnly');
    expect(ui).not.toContain('sendNearbyFriendRequest');
    expect(ui).toContain("st.setNetwork('bitchat', true);");
  });
});
