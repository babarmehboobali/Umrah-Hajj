/** Review regression: exercise the existing gate with test-only approvals; the real register is never edited. */
import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';
import { duaMeaningIsFallback } from '@/data/ritualDuas';
import { gatedRitualDuas } from '@/features/worship/gatedReligiousText';
import { availableDuaCategory, duaDisplayStatus, secondaryUrduMeaning } from '@/features/dua/duaPresentation';
import { filterDuas } from '@/engines/duaFilter';
import { approveItem } from './helpers/approvals';

const arabic = approveItem('dua-arabic:talbiyah');
const english = approveItem('dua-meaning:talbiyah:en');
const urdu = approveItem('dua-meaning:talbiyah:ur');
const french = approveItem('dua-meaning:talbiyah:fr');

it('shows the available approved catalog when a deep-linked phase has no approved entries', () => {
  const duas = gatedRitualDuas('en', 'release', [...arabic, ...english]);
  expect(filterDuas(duas, 'tawaf', '')).toEqual([]);
  const category = availableDuaCategory(duas, 'tawaf');
  expect(category).toBe('all');
  expect(filterDuas(duas, category, '').map((dua) => dua.id)).toEqual(['talbiyah']);
});

it('keeps a requested available phase and resolves unknown or empty requests to All', () => {
  const duas = gatedRitualDuas('en', 'release', arabic);
  expect(availableDuaCategory(duas, 'ihram')).toBe('ihram');
  for (const requested of [undefined, '', 'bad-category', 'all']) {
    expect(availableDuaCategory(duas, requested)).toBe('all');
  }
  expect(availableDuaCategory([], 'ihram')).toBe('all');
});

it('still withholds release content when there are no matching approvals', () => {
  for (const lang of ['en', 'ar', 'ur', 'fr']) {
    const duas = gatedRitualDuas(lang, 'release', []);
    expect(duas).toEqual([]);
    expect(duaDisplayStatus(duas, 'release')).toEqual({ awaitingReview: false, meaningFallback: false });
  }
});

it('retains the awaiting-review label for all internal review fixtures', () => {
  const duas = gatedRitualDuas('en', 'internal-review');
  expect(duas).toHaveLength(27);
  expect(duaDisplayStatus(duas, 'internal-review')).toEqual({ awaitingReview: true, meaningFallback: false });
});

it('does not label accepted release text as awaiting religious review', () => {
  const duas = gatedRitualDuas('en', 'release', [...arabic, ...english]);
  expect(duas.map((dua) => dua.id)).toEqual(['talbiyah']);
  expect(duaDisplayStatus(duas, 'release')).toEqual({ awaitingReview: false, meaningFallback: false });
});

it('labels the actual approved English fallback in Urdu; the old locale guess missed it', () => {
  const duas = gatedRitualDuas('ur', 'release', [...arabic, ...english]);
  expect(duaMeaningIsFallback('ur', 'release')).toBe(false);
  expect(duas[0]!.translationEn).toMatch(/^\[English\] /);
  expect(duaDisplayStatus(duas, 'release').meaningFallback).toBe(true);
  expect(secondaryUrduMeaning(duas[0]!, 'ur')).toBeNull();
});

it('does not claim an English fallback when the French meaning is approved', () => {
  const duas = gatedRitualDuas('fr', 'release', [...arabic, ...english, ...french]);
  expect(duaMeaningIsFallback('fr', 'release')).toBe(true);
  expect(duas[0]!.translationEn).not.toMatch(/^\[English\] /);
  expect(duaDisplayStatus(duas, 'release').meaningFallback).toBe(false);
});

it('does not claim an English meaning when no meaning has been approved', () => {
  const duas = gatedRitualDuas('fr', 'release', arabic);
  expect(duas).toHaveLength(1);
  expect(duas[0]!.translationEn).toBe('');
  expect(duaDisplayStatus(duas, 'release').meaningFallback).toBe(false);
});

it('renders the selected approved Urdu meaning once', () => {
  const [dua] = gatedRitualDuas('ur', 'release', [...arabic, ...english, ...urdu]);
  expect(dua!.translationUr).not.toBe('');
  expect(dua!.translationEn).toBe(dua!.translationUr);
  expect(secondaryUrduMeaning(dua!, 'ur')).toBeNull();
  expect(duaDisplayStatus([dua!], 'release').meaningFallback).toBe(false);
});

it('does not discard a distinct authorized secondary Urdu text or show Urdu in another locale', () => {
  const dua = { translationEn: '[English] already-gated text', translationUr: 'already-gated Urdu text' };
  expect(secondaryUrduMeaning(dua, 'ur')).toBe(dua.translationUr);
  expect(secondaryUrduMeaning(dua, 'en')).toBeNull();
});

it('leaves an edited Arabic approval fail-closed and does not create content from meanings alone', () => {
  const stale = arabic.map((approval) => ({ ...approval, textSha256: 'f'.repeat(64) }));
  expect(gatedRitualDuas('en', 'release', [...stale, ...english])).toEqual([]);
  expect(gatedRitualDuas('en', 'release', english)).toEqual([]);
});

it('wires these display decisions into the screen while retaining its explicit hidden-content state', () => {
  const source = fs.readFileSync(path.resolve(__dirname, '../app/(modals)/duas.tsx'), 'utf8');
  expect(source).toContain('gatedRitualDuas(language, contentChannel)');
  expect(source).toContain('duaDisplayStatus(localizedDuas, contentChannel)');
  expect(source).toContain('displayStatus.awaitingReview ? <ReviewNotice kind="awaiting"');
  expect(source).toContain('displayStatus.meaningFallback ? <ReviewNotice kind="meaning-fallback"');
  expect(source).toContain('secondaryUrduMeaning(d, language)');
  expect(source).toContain('availableDuaCategory(localizedDuas, cat)');
  expect(source).toContain('filterDuas(localizedDuas, activeCategory, query)');
  expect(source).toContain('<ReviewNotice kind="hidden-until-reviewed"');
  expect(source).not.toContain('duaMeaningIsFallback(language)');
});

// A lightweight element-tree renderer exercises the actual screen module with its dependencies replaced at the
// UI boundary. It does not claim native layout, navigation or handset qualification and needs no new dependency.
function renderScreen(language: string, catalog: ReturnType<typeof gatedRitualDuas>, cat?: string): any {
  const filename = process.env.DUA_SCREEN_SOURCE || path.resolve(__dirname, '../app/(modals)/duas.tsx');
  const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    fileName: filename,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const element = (type: unknown, props: unknown) => ({ type, props });
  const react = {
    __esModule: true, default: {},
    useMemo: (fn: () => unknown) => fn(),
    useRef: () => ({ current: null }),
    useState: (initial: unknown) => [typeof initial === 'function' ? initial() : initial, () => {}],
  };
  const native = Object.fromEntries(['View', 'Text', 'TextInput', 'TouchableOpacity', 'FlatList', 'ScrollView'].map((name) => [name, name]));
  const dependencies: Record<string, unknown> = {
    'react': react,
    'react/jsx-runtime': { jsx: element, jsxs: element, Fragment: 'Fragment' },
    'react-native': { ...native, StyleSheet: { create: (styles: unknown) => styles }, useWindowDimensions: () => ({ width: 360, height: 800 }) },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '@/components/ui': { KeyboardSafeView: 'KeyboardSafeView' },
    'expo-router': { router: { back: () => {} }, useLocalSearchParams: () => ({ cat }) },
    '@/components/ui/Icon': { Ionicons: 'Ionicons' },
    '@/theme/platinumTheme': jest.requireActual('../src/theme/platinumTheme'),
    '@/data/ritualDuas': jest.requireActual('../src/data/ritualDuas'),
    '@/content/contentChannel': { getContentChannel: () => 'release' },
    '@/features/worship/gatedReligiousText': { gatedRitualDuas: () => catalog },
    '@/features/worship/ReviewNotice': { ReviewNotice: 'ReviewNotice' },
    '@/store/useAppStore': { useAppStore: (select: (state: unknown) => unknown) => select({ language, elderlyMode: false }) },
    '@/engines/duaFilter': { filterDuas },
    '@/features/dua/DuaControls': { useStopDuaOnBlur: () => {} },
    '@/features/dua/RecitationSlot': { RecitationSlot: 'RecitationSlot' },
    '@/features/dua/duaPresentation': { availableDuaCategory, duaDisplayStatus, secondaryUrduMeaning },
    '@/i18n/translations': jest.requireActual('../src/i18n/translations'),
  };
  const exports: Record<string, any> = {};
  const load = (name: string) => {
    if (!Object.hasOwn(dependencies, name)) throw new Error(`Unexpected screen dependency: ${name}`);
    return dependencies[name];
  };
  new Function('require', 'exports', compiled)(load, exports);
  return exports.default();
}

function nodes(tree: any): any[] {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!tree || typeof tree !== 'object') return [];
  return [tree, ...nodes(tree.props?.children)];
}

function notices(tree: any): string[] {
  return nodes(tree).filter((node) => node.type === 'ReviewNotice').map((node) => node.props.kind);
}

it('screen element tree does not mark approved release Arabic as awaiting review', () => {
  expect(notices(renderScreen('en', gatedRitualDuas('en', 'release', [...arabic, ...english])))).not.toContain('awaiting');
});

it('screen element tree marks the approved English fallback for an Urdu reader', () => {
  expect(notices(renderScreen('ur', gatedRitualDuas('ur', 'release', [...arabic, ...english])))).toContain('meaning-fallback');
});

it('screen element tree does not claim English while it displays approved French', () => {
  expect(notices(renderScreen('fr', gatedRitualDuas('fr', 'release', [...arabic, ...english, ...french])))).not.toContain('meaning-fallback');
});

it('screen element tree renders an approved Urdu meaning only once', () => {
  const catalog = gatedRitualDuas('ur', 'release', [...arabic, ...urdu]);
  const list = nodes(renderScreen('ur', catalog)).find((node) => node.type === 'FlatList');
  expect(list).toBeDefined();
  const card = list.props.renderItem({ item: catalog[0] });
  expect(nodes(card).filter((node) => node.type === 'Text' && node.props.children === catalog[0]!.translationUr)).toHaveLength(1);
});

it('screen element tree has a populated pager when a requested phase has no approved items', () => {
  const catalog = gatedRitualDuas('en', 'release', [...arabic, ...english]);
  const list = nodes(renderScreen('en', catalog, 'tawaf')).find((node) => node.type === 'FlatList');
  expect(list).toBeDefined();
  expect(list.props.data.map((dua: { id: string }) => dua.id)).toEqual(['talbiyah']);
});
