/**
 * UI_FEATURE_REGISTER item 4 (Hajj): transfer progress with a screen-reader value and ar/ur strings in the chat
 * BulkMediaCard, and a transfers list named "Files" (not MeshDrop) from Hajj Platinum components, fed by the real
 * receive progress (src/mesh/bulkMedia.ts BulkProgress → bulk.got). No send progress is invented.
 */
import * as fs from 'fs';
import * as path from 'path';
import { BulkAssembler, chunkBulk, isAssembled, sealBulk, type BulkProgress } from '@/mesh/bulkMedia';
import { buildFileTransfers, bulkProgressView, progressA11yValue } from '@/features/files/transfersModel';
import { filesStrings } from '@/features/files/filesStrings';
import type { MeshMessage } from '@/types';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const SELF = 10;
function msg(id: string, senderId: number, ts: number, bulk: Partial<NonNullable<MeshMessage['bulk']>>, extra: Partial<MeshMessage> = {}): MeshMessage {
  return {
    id, senderId, senderName: senderId === SELF ? 'Me' : 'Yusuf', type: 'text', text: '', timestampMs: ts, receivedMs: ts, hopCount: 0,
    thread: 'g:abc', groupId: 'abc', verifiedSignature: true,
    bulk: { k: 'doc', name: 'visa.pdf', mime: 'application/pdf', size: 120_000, n: 20, ...bulk },
    ...extra,
  } as unknown as MeshMessage;
}

describe('one progress rule for the bubble and the list', () => {
  it('receiver progress is chunks verified / announced, capped at 99 % until the file is assembled', () => {
    expect(bulkProgressView({ n: 20, got: 5 }, false)).toEqual({ state: 'receiving', pct: 25, got: 5, n: 20 });
    expect(bulkProgressView({ n: 20, got: 20 }, false).pct).toBe(99); // assembled but not yet verified/saved
    expect(bulkProgressView({ n: 20, got: 20, uri: 'file:///x' }, false)).toEqual({ state: 'received', pct: 100, got: 20, n: 20 });
    expect(bulkProgressView({ n: 20, got: 0 }, false).state).toBe('available');
    expect(bulkProgressView({ n: 20, got: 3, failed: true }, false).state).toBe('failed');
    expect(bulkProgressView({ n: 20, got: 99 }, false).got).toBe(20); // clamped
    expect(bulkProgressView({ n: 0, got: 3 }, false).state).toBe('available');
  });

  it('outgoing items are "sent" with no bar: Hajj records no per-chunk send progress', () => {
    const v = bulkProgressView({ n: 20, got: 20, uri: 'file:///mine' }, true);
    expect(v).toEqual({ state: 'sent', pct: 100, got: 20, n: 20 });
    expect(progressA11yValue(v)).toBeUndefined();
  });

  it('the screen-reader value exists only while receiving', () => {
    expect(progressA11yValue(bulkProgressView({ n: 8, got: 2 }, false))).toEqual({ min: 0, max: 100, now: 25 });
    expect(progressA11yValue(bulkProgressView({ n: 8, got: 0 }, false))).toBeUndefined();
    expect(progressA11yValue(bulkProgressView({ n: 8, got: 8, uri: 'u' }, false))).toBeUndefined();
  });

  it('is fed by the real BulkAssembler progress (no estimate)', () => {
    const sealed = sealBulk(new Uint8Array(60_000).fill(7), 'doc_1', (n) => new Uint8Array(n).fill(1))!;
    const chunks = chunkBulk('doc_1', sealed.blobB64);
    expect(chunks.length).toBeGreaterThan(3);
    const asm = new BulkAssembler();
    const p = asm.accept(4242, chunks[0]!, 1000) as BulkProgress;
    asm.accept(4242, chunks[1]!, 1001);
    const p2 = asm.accept(4242, chunks[2]!, 1002) as BulkProgress;
    expect(isAssembled(p)).toBe(false);
    const v = bulkProgressView({ n: p2.n, got: p2.got }, false);
    expect(v).toEqual({ state: 'receiving', pct: Math.round((3 / chunks.length) * 100), got: 3, n: chunks.length });
  });
});

describe('Files list model', () => {
  it('lists only video/document messages, running first then newest, without deleted ones', () => {
    const rows = buildFileTransfers(
      [
        msg('a', 42, 100, { got: 20, uri: 'file:///a' }),
        msg('b', SELF, 300, { k: 'video', name: 'tawaf.mp4', got: 20, uri: 'file:///b' }),
        msg('c', 42, 200, { got: 4 }),
        msg('d', 42, 400, {}, { deletedForAll: true }),
        { ...msg('e', 42, 500, {}), bulk: undefined } as MeshMessage,
      ],
      SELF,
    );
    expect(rows.map((r) => [r.id, r.view.state])).toEqual([['c', 'receiving'], ['b', 'sent'], ['a', 'received']]);
    expect(rows[1]).toMatchObject({ mine: true, kind: 'video', name: 'tawaf.mp4', thread: 'g:abc', groupId: 'abc' });
    expect(buildFileTransfers(Array.from({ length: 80 }, (_, i) => msg(`m${i}`, 42, i, {})), SELF)).toHaveLength(50);
  });
});

describe('strings: "Files" in en/ar/ur with English fallback (no MeshDrop)', () => {
  it('ar and ur are translated; other languages fall back to English', () => {
    const en = filesStrings('en');
    expect(en.title).toBe('Files');
    for (const lang of ['ar', 'ur']) {
      const s = filesStrings(lang);
      for (const k of Object.keys(en) as (keyof typeof en)[]) {
        expect(s[k].length).toBeGreaterThan(0);
        expect(s[k]).not.toBe(en[k]);
      }
      expect(s.parts).toContain('{got}');
      expect(s.parts).toContain('{n}');
      expect(s.title).toMatch(/[؀-ۿ]/);
    }
    expect(filesStrings('fr')).toEqual(en);
    expect(JSON.stringify([en, filesStrings('ar'), filesStrings('ur')])).not.toMatch(/MeshDrop/i);
  });
});

describe('wiring', () => {
  it('BulkMediaCard: shared rule, progressbar role, screen-reader value, parts line, RTL', () => {
    const src = read('src/components/chat/RichBubbles.tsx');
    const card = src.slice(src.indexOf('export const BulkMediaCard'), src.indexOf('// ------------------------------------------------------------------ sheets'));
    expect(card).toContain('bulkProgressView(b, mine)');
    expect(card).toContain('accessibilityRole="progressbar"');
    expect((card.match(/accessibilityValue=\{a11yValue\}/g) ?? []).length).toBe(2);
    expect(card).toContain('accessibilityLabel={fs.progressLabel}');
    expect(card).toContain('fill(fs.parts, { got: view.got, n: view.n })');
    expect(card).toContain('rtl && styles.trackRtl');
    expect(card).toContain('testID={`bulk-progress-${msg.id}`}');
    expect(card).not.toMatch(/Math\.round\(\(\(b\.got/); // the old inline percentage is gone
  });

  it('Files screen: Platinum components, registered route, Settings entry, no MeshDrop, theme tokens only', () => {
    const scr = read('app/(modals)/files.tsx');
    for (const k of ['PlatinumListRow', 'PlatinumEmptyState', 'PlatinumCard', 'usePlatinum()', 'buildFileTransfers', 'accessibilityRole="progressbar"', 'accessibilityValue={a11yValue}', 'testID="files-screen"', 'testID={`files-row-${r.id}`}', "pathname: '/(modals)/thread'"]) {
      expect(scr).toContain(k);
    }
    const code = scr.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '');
    expect(code).not.toMatch(/MeshDrop|hypermesh/i); // the header comment says "never MeshDrop"; the code never uses it
    expect(scr).not.toMatch(/#[0-9A-Fa-f]{3,8}\b|rgba\(/);
    expect(scr).toContain('flexDirection: row');
    expect(read('app/_layout.tsx')).toContain('<Stack.Screen name="(modals)/files"');
    const settings = read('app/(modals)/settings.tsx');
    const storage = settings.slice(settings.indexOf("sec === 'storage'"), settings.indexOf("sec === 'ads'"));
    expect(storage).toContain('testID="settings-files"');
    expect(storage).toContain("router.push('/(modals)/files' as never)");
    expect(read('src/components/ui/PlatinumListRow.tsx')).toContain('testID={testID}');
  });
});
