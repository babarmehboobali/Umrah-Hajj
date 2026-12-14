/**
 * UI_FEATURE_REGISTER item 8 (Hajj part): attachment sheet in ThreadModals.tsx uses palette tokens instead of hex,
 * an RTL title and grid, and a testID + accessibility label per tile. Handlers are unchanged.
 */
import * as fs from 'fs';
import * as path from 'path';
import { ATTACH_TILE_KEYS, attachTileColor, attachTileTestID } from '@/components/chat/attachmentTiles';
import { PlatinumExtras } from '@/theme/platinumTokens';
import { DarkColors, LightColors } from '@/theme/tokens';

const src = fs.readFileSync(path.join(__dirname, '../src/components/chat/ThreadModals.tsx'), 'utf8');
const picker = src.slice(src.indexOf('export const AttachmentPickerModal'), src.indexOf('export const ContactShareModal'));

describe('attachment tiles follow the active palette', () => {
  it('every tile colour is a palette slot (dark and light), never a fixed value', () => {
    for (const c of [DarkColors, LightColors]) {
      const slots = new Set([...Object.values(c), ...Object.values(PlatinumExtras)].filter((v) => typeof v === 'string'));
      for (const k of ATTACH_TILE_KEYS) expect(slots.has(attachTileColor(k, c, PlatinumExtras))).toBe(true);
    }
    // A palette change changes the tile: proof the colour is read from the theme.
    const custom = { ...DarkColors, cyan: '#010203', amber: '#040506' };
    expect(attachTileColor('cam', custom, PlatinumExtras)).toBe('#010203');
    expect(attachTileColor('doc', custom, PlatinumExtras)).toBe('#040506');
    expect(attachTileColor('vid', DarkColors, { ...PlatinumExtras, dangerText: '#070809' })).toBe('#070809');
  });

  it('test ids are stable and unique', () => {
    const ids = ATTACH_TILE_KEYS.map(attachTileTestID);
    expect(new Set(ids).size).toBe(ATTACH_TILE_KEYS.length);
    expect(attachTileTestID('cam')).toBe('attach-cam');
  });
});

describe('AttachmentPickerModal source', () => {
  it('has no hard-coded colours (hex, rgba or ld pairs) and reads tiles from attachTileColor', () => {
    expect(picker).not.toMatch(/#[0-9A-Fa-f]{3,8}\b|rgba\(|ld\(/);
    expect(picker).toContain('attachTileColor(key, PlatinumTheme.colors, X)');
    expect(src).toContain("backdrop: { flex: 1, backgroundColor: X.scrim, justifyContent: 'flex-end' }");
  });

  it('title and grid mirror for RTL; each tile has a label, role and testID; the sheet has a testID', () => {
    expect(picker).toContain('const rtl = isRtlLanguage(language);');
    expect(picker).toContain("textAlign: rtl ? 'right' : 'left'");
    expect(picker).toContain('rtl && styles.gridRtl');
    expect(src).toContain("gridRtl: { flexDirection: 'row-reverse' }");
    expect(picker).toContain('accessibilityLabel={a.label}');
    expect(picker).toContain('testID={attachTileTestID(a.key)}');
    expect(picker).toContain('testID="attach-sheet"');
    expect(picker).toContain('accessibilityRole="header"');
  });

  it('keeps every existing tile and handler', () => {
    for (const k of ['onPickCamera', 'onPickGallery', 'onShareLocation', 'onOpenContactPicker', 'onOpenFilePicker', 'onDocument', 'onVideo', 'onPoll', 'onLiveLocation']) expect(picker).toContain(`onPress: ${k}`);
    for (const k of ATTACH_TILE_KEYS) expect(picker).toContain(`key: '${k}' as const`);
  });
});
