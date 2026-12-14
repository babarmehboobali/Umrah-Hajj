/** Canonical pilgrim / Umrah-Hajj guide routes reachable from the Guides tab. */
export type GuideRouteId =
  | 'tawaf'
  | 'duas'
  | 'hajj_companion'
  | 'hajj_guides'
  | 'fiqh'
  | 'wayfinder'
  | 'timings'
  | 'toolkit'
  | 'take_me_back'
  | 'sign_ocr'
  | 'phrase_cards'
  | 'permit_notes'
  | 'hotel_template'
  | 'journal'
  | 'money_tools'
  | 'offline_content'
  | 'heat_medical'
  | 'lost_and_found'
  | 'safety_taxis'
  | 'checklist';

export type GuideRoute = {
  id: GuideRouteId;
  /** Expo Router path used by the app (modals for hidden-tab screens). */
  path: string;
  /** Source file that renders the screen. */
  file: string;
  /** Featured on the Guides tab tool strip (one tap from tawaf). */
  featured?: boolean;
  /** Shown inside the Toolkit modal (two taps from Guides). */
  inToolkit?: boolean;
};

export const GUIDE_ROUTES: readonly GuideRoute[] = [
  { id: 'tawaf', path: '/(tabs)/tawaf', file: 'app/(tabs)/tawaf.tsx', featured: true },
  { id: 'duas', path: '/(modals)/duas', file: 'app/(modals)/duas.tsx', featured: true },
  { id: 'hajj_companion', path: '/(modals)/hajj-companion', file: 'app/(modals)/hajj-companion.tsx', featured: true },
  { id: 'hajj_guides', path: '/(modals)/hajj-guides', file: 'app/(modals)/hajj-guides.tsx', featured: true },
  { id: 'fiqh', path: '/(modals)/fiqh-guide', file: 'app/(tabs)/guide.tsx', featured: true },
  { id: 'wayfinder', path: '/(modals)/wayfinder', file: 'app/(tabs)/ziyarah.tsx', featured: true },
  { id: 'timings', path: '/(modals)/timings', file: 'app/(modals)/timings.tsx', featured: true },
  { id: 'toolkit', path: '/(modals)/toolkit', file: 'app/(tabs)/vault.tsx', featured: true },
  { id: 'take_me_back', path: '/(modals)/take-me-back', file: 'app/(modals)/take-me-back.tsx', inToolkit: true },
  { id: 'sign_ocr', path: '/(modals)/sign-ocr', file: 'app/(modals)/sign-ocr.tsx', inToolkit: true },
  { id: 'phrase_cards', path: '/(modals)/phrase-cards', file: 'app/(modals)/phrase-cards.tsx', inToolkit: true },
  { id: 'permit_notes', path: '/(modals)/permit-vault', file: 'app/(modals)/permit-vault.tsx', inToolkit: true },
  { id: 'hotel_template', path: '/(modals)/hotel-template', file: 'app/(modals)/hotel-template.tsx', inToolkit: true },
  { id: 'journal', path: '/(modals)/journal', file: 'app/(modals)/journal.tsx', inToolkit: true },
  { id: 'money_tools', path: '/(modals)/money-tools', file: 'app/(modals)/money-tools.tsx', inToolkit: true },
  { id: 'offline_content', path: '/(modals)/pack-manager', file: 'app/(modals)/pack-manager.tsx', inToolkit: true },
  { id: 'heat_medical', path: '/(modals)/heat-medical', file: 'app/(modals)/heat-medical.tsx', inToolkit: true },
  { id: 'lost_and_found', path: '/(modals)/lost-and-found', file: 'app/(modals)/lost-and-found.tsx', inToolkit: true },
  { id: 'safety_taxis', path: '/(modals)/safety-taxis', file: 'app/(modals)/safety-taxis.tsx', inToolkit: true },
  { id: 'checklist', path: '/(modals)/checklist', file: 'app/(modals)/checklist.tsx', inToolkit: true },
] as const;

export const FEATURED_GUIDE_ROUTES = GUIDE_ROUTES.filter((r) => r.featured && r.id !== 'tawaf');

/** Paths that must never appear — they 404 (no such tab / modal). */
export const BROKEN_GUIDE_PATHS = ['/(tabs)/wayfinder', '/(modals)/wayfinder-missing'] as const;
