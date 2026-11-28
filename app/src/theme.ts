// eloo brand tokens — from "eloo Brand Guidelines v1.0" (pages 20–26, 31).
// Rule of thumb: one vivid colour + one deep partner. Never white text on Mint.

export const brand = {
  mint: '#68DBC0', // eloo Mint — primary, leads every touchpoint
  mintMist: '#A6EDDE',
  mintDeep: '#1A7A66', // text-safe Mint on light (4.8:1 on Cloud)
  mint50: '#F0FBF9',
  mint100: '#D9F6EF',
  mint800: '#1F3643',
  midnight: '#2A1B7A', // Midnight Violet — Mint's partner
  violetMid: '#4A36B0',
  night: '#1B1145',
  ink: '#12262E', // text, dark mode, in-drive cards
  coral: '#FF5B45', // Pulse Coral — live events on the road
  coralDeep: '#C93A26',
  violet: '#6B4EFF', // Electric Violet — modern counterpoint, transit
  lilac: '#C9BEFF',
  sun: '#FFC93C', // caution, highlights, slow traffic
  sos: '#E5243B', // SOS Red — emergency only
  cloud: '#F3F7F6',
  white: '#FFFFFF',
  sky: '#33B5FF',
  lime: '#B5F23D',
  blush: '#FFD1E6',
  ice: '#CDEBFF',
  slate: '#2C3A40',
  line: '#D5DCDA',
} as const;

export type Palette = {
  bg: string;
  card: string;
  cardAlt: string;
  text: string;
  muted: string;
  border: string;
  primary: string; // Mint
  primaryText: string; // Ink on Mint (9.3:1)
  accent: string; // Electric Violet (Share ETA, secondary actions)
  accentText: string;
  link: string; // text-safe brand colour for links on bg
  danger: string; // SOS Red
  report: string; // Pulse Coral — reports, heavy traffic
  reportText: string;
  warning: string; // Sun — caution, slow traffic
  success: string;
  routeMain: string;
  routeAlt: string;
  routeCasing: string;
  routeTransit: string;
  turnCard: string; // next-turn card: Ink in light, Mint in dark
  turnCardText: string;
  overlay: string;
};

export const palettes: Record<'light' | 'dark', Palette> = {
  light: {
    bg: brand.cloud,
    card: brand.white,
    cardAlt: '#E6EEEC',
    text: brand.ink,
    muted: '#53656B',
    border: brand.line,
    primary: brand.mint,
    primaryText: brand.ink,
    accent: brand.violet,
    accentText: brand.white,
    link: brand.mintDeep,
    danger: brand.sos,
    report: brand.coral,
    reportText: brand.ink,
    warning: brand.sun,
    success: brand.mintDeep,
    routeMain: brand.mint,
    routeAlt: '#A9BAB6',
    routeCasing: brand.ink,
    routeTransit: brand.violet,
    turnCard: brand.ink,
    turnCardText: brand.white,
    overlay: 'rgba(18,38,46,0.45)',
  },
  dark: {
    bg: '#0B191F',
    card: brand.ink,
    cardAlt: brand.mint800,
    text: brand.cloud,
    muted: '#9DB2B5',
    border: brand.slate,
    primary: brand.mint,
    primaryText: brand.ink,
    accent: brand.violet,
    accentText: brand.white,
    link: brand.mint,
    danger: brand.sos,
    report: brand.coral,
    reportText: brand.ink,
    warning: brand.sun,
    success: brand.mint,
    routeMain: brand.mint,
    routeAlt: '#4F6469',
    routeCasing: '#061015',
    routeTransit: '#9783FF',
    turnCard: brand.mint,
    turnCardText: brand.ink,
    overlay: 'rgba(0,0,0,0.6)',
  },
};

// Radius & spacing (p. 31): 8 / 16 / 24 / pill. Buttons 52 px tall, radius 16.
export const radius = { sm: 8, md: 16, lg: 24, pill: 999 };
export const space = (n: number) => n * 4;
export const BUTTON_HEIGHT = 52;

// ---- Typography (pp. 25–26) ----
// English: Outfit for display, numbers and maneuvers; Inter for UI and body.
// Arabic: Readex Pro for display and UI; IBM Plex Sans Arabic for long text.
// Kurdish (Sorani): IBM Plex Sans Arabic everywhere — Readex Pro has no ڕ ڵ ۆ ێ.
// Arabic script is set ~10% larger than English beside it.
export type Weight = '400' | '500' | '600' | '700';
export type TypeRole = 'display' | 'ui' | 'body';
type Lang = 'en' | 'ar' | 'ckb';

const FAMILIES: Record<Lang, Record<TypeRole, Partial<Record<Weight, string>>>> = {
  en: {
    display: { '400': 'Outfit-Medium', '500': 'Outfit-Medium', '600': 'Outfit-SemiBold', '700': 'Outfit-Bold' },
    ui: { '400': 'Inter-Regular', '500': 'Inter-Medium', '600': 'Inter-SemiBold', '700': 'Inter-Bold' },
    body: { '400': 'Inter-Regular', '500': 'Inter-Medium', '600': 'Inter-SemiBold', '700': 'Inter-Bold' },
  },
  ar: {
    display: { '400': 'ReadexPro-Medium', '500': 'ReadexPro-Medium', '600': 'ReadexPro-SemiBold', '700': 'ReadexPro-Bold' },
    ui: { '400': 'ReadexPro-Regular', '500': 'ReadexPro-Medium', '600': 'ReadexPro-SemiBold', '700': 'ReadexPro-Bold' },
    body: { '400': 'IBMPlexSansArabic-Regular', '500': 'IBMPlexSansArabic-Medium', '600': 'IBMPlexSansArabic-SemiBold', '700': 'IBMPlexSansArabic-Bold' },
  },
  ckb: {
    display: { '400': 'IBMPlexSansArabic-Medium', '500': 'IBMPlexSansArabic-Medium', '600': 'IBMPlexSansArabic-SemiBold', '700': 'IBMPlexSansArabic-Bold' },
    ui: { '400': 'IBMPlexSansArabic-Regular', '500': 'IBMPlexSansArabic-Medium', '600': 'IBMPlexSansArabic-SemiBold', '700': 'IBMPlexSansArabic-Bold' },
    body: { '400': 'IBMPlexSansArabic-Regular', '500': 'IBMPlexSansArabic-Medium', '600': 'IBMPlexSansArabic-SemiBold', '700': 'IBMPlexSansArabic-Bold' },
  },
};

/** Font family + size for a role in the current language. */
export function typeface(lang: string | null | undefined, role: TypeRole, weight: Weight, size: number) {
  const l: Lang = lang === 'ar' || lang === 'ckb' ? lang : 'en';
  const fam = FAMILIES[l][role][weight] || FAMILIES[l][role]['400']!;
  const scale = l === 'en' ? 1 : 1.08;
  return { fontFamily: fam, fontSize: Math.round(size * scale) };
}

/** Wordmark is always Outfit SemiBold, lowercase "eloo" — never retyped in another font. */
export const WORDMARK_FONT = 'Outfit-SemiBold';
