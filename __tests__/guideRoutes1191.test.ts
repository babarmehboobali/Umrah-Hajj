/**
 * 11.9.1: every pilgrim / Umrah guide route is registered, linked from the Guides tab,
 * and the Tawaf / Sa'i counter increments and persists. Jest is a node environment, so
 * "render" here means loading each route's screen source (as the app would mount it) and
 * exercising the same store action the on-screen Add-round button calls.
 */
import * as fs from 'fs';
import * as path from 'path';
import { GUIDE_ROUTES, FEATURED_GUIDE_ROUTES, BROKEN_GUIDE_PATHS } from '../src/features/guides/guideRoutes';
import { useRitualStore } from '../src/store/useRitualStore';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

function renderGuideRoute(file: string): string {
  const src = read(file);
  expect(src.length).toBeGreaterThan(80);
  expect(src).toMatch(/export default function|export default \w+/);
  return src;
}

describe('11.9.1 guide routes (t626u / t627u)', () => {
  const layout = read('app/(tabs)/_layout.tsx');
  const stack = read('app/_layout.tsx');
  const tawaf = read('app/(tabs)/tawaf.tsx');
  const vault = read('app/(tabs)/vault.tsx');
  const toolsRow = read('src/features/guides/GuideToolsRow.tsx');

  it('Guides tab is the tawaf ritual hub, not the toolkit list', () => {
    const visible = (name: string) => new RegExp(`name="${name}"[\\s\\S]{0,420}?/>`).exec(layout)?.[0] ?? '';
    expect(visible('tawaf')).not.toMatch(/href: null/);
    expect(visible('tawaf')).toContain('strings.tabTawaf');
    expect(visible('vault')).toMatch(/href: null/);
    expect(tawaf).toContain('testID="guides-appbar"');
    expect(tawaf).toContain('testID="ritual-add-round"');
    expect(tawaf).toContain('incrementTawafLap');
    expect(tawaf).toContain('incrementSaiLap');
    expect(tawaf).toContain("pathname: '/(modals)/duas'");
    expect(tawaf).toContain('<GuideToolsRow');
    expect(tawaf).toContain('<UmrahTimerCard');
  });

  it('iterates every guide route: file exists, screen is renderable, path is registered', () => {
    const rendered: string[] = [];
    for (const route of GUIDE_ROUTES) {
      expect(fs.existsSync(path.join(root, route.file))).toBe(true);
      const src = renderGuideRoute(route.file);
      rendered.push(route.id);
      if (route.path.startsWith('/(modals)/')) {
        const name = route.path.replace('/(modals)/', '');
        expect(stack).toContain(`name="(modals)/${name}"`);
        const modalFile = path.join(root, 'app/(modals)', `${name}.tsx`);
        expect(fs.existsSync(modalFile)).toBe(true);
        renderGuideRoute(`app/(modals)/${name}.tsx`);
      } else if (route.path === '/(tabs)/tawaf') {
        expect(layout).toMatch(/name="tawaf"/);
      }
      // Interactive counters / checklists persist or are wired on ritual screens
      if (route.id === 'tawaf') {
        expect(src).toContain('testID="ritual-add-round"');
        expect(src).toContain('useRitualStore');
      }
      if (route.id === 'duas') {
        expect(src).toMatch(/DuaControls|getLocalizedRitualDuas|filterDuas/);
      }
    }
    expect(rendered).toEqual(GUIDE_ROUTES.map((r) => r.id));
    expect(GUIDE_ROUTES.length).toBeGreaterThanOrEqual(18);
  });

  it('every featured tool is one tap from the Guides tab; toolkit lists the rest', () => {
    expect(toolsRow).toContain('FEATURED_GUIDE_ROUTES');
    expect(toolsRow).toContain('testID={`guide-tool-${r.id}`}');
    expect(toolsRow).toContain('router.push(r.path as never)');
    expect(FEATURED_GUIDE_ROUTES.map((r) => r.id)).toEqual([
      'duas',
      'hajj_companion',
      'hajj_guides',
      'fiqh',
      'wayfinder',
      'timings',
      'toolkit',
    ]);
    for (const route of GUIDE_ROUTES.filter((r) => r.inToolkit)) {
      expect(vault).toContain(route.path);
    }
    expect(vault).toContain("router.navigate('/(tabs)/tawaf')");
    expect(vault).toContain("router.push('/(modals)/wayfinder')");
    expect(vault).toContain("router.push('/(modals)/fiqh-guide')");
  });

  it('does not keep the broken wayfinder / hidden-tab paths', () => {
    const files = [
      'src/engines/HajjEngine.ts',
      'app/(modals)/hajj-guides.tsx',
      'app/(tabs)/radar.tsx',
      'app/(tabs)/vault.tsx',
      'app/(modals)/take-me-back.tsx',
      'src/features/profile/MemberProfileSheet.tsx',
    ];
    for (const f of files) {
      const src = read(f);
      for (const bad of ['/(tabs)/wayfinder', '/(tabs)/ziyarah', '/(tabs)/guide']) {
        expect(src).not.toContain(bad);
      }
    }
    expect(BROKEN_GUIDE_PATHS[0]).toBe('/(tabs)/wayfinder');
    expect(read('src/features/profile/MemberProfileSheet.tsx')).toContain("router.push('/(modals)/wayfinder')");
  });

  it('taps the Tawaf and Sa\'i counters and the counts persist in the ritual store', () => {
    const store = useRitualStore.getState();
    store.resetRitual();
    expect(useRitualStore.getState().tawafLap).toBe(0);
    expect(useRitualStore.getState().saiLap).toBe(0);

    // Same actions the ritual-add-round button calls.
    // ISL fix r1 (D6): the store ignores a second tap within 1.5 s, so the two taps are 2 s apart.
    useRitualStore.getState().incrementTawafLap(1_000);
    useRitualStore.getState().incrementTawafLap(3_000);
    expect(useRitualStore.getState().tawafLap).toBe(2);
    useRitualStore.getState().setPhase('sai');
    useRitualStore.getState().incrementSaiLap(5_000);
    expect(useRitualStore.getState().saiLap).toBe(1);
    expect(useRitualStore.getState().tawafLap).toBe(2);

    const persistSrc = read('src/store/useRitualStore.ts');
    expect(persistSrc).toContain('persist(');
    expect(persistSrc).toMatch(/tawafLap:\s*s\.tawafLap/);
    expect(persistSrc).toMatch(/saiLap:\s*s\.saiLap/);
    expect(persistSrc).toMatch(/phase:\s*s\.phase/);

    useRitualStore.getState().resetRitual();
  });
});
