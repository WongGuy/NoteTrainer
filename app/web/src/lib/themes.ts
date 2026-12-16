// Color themes. Each theme is the same eight colors a Monkeytype theme has
// (background, main accent, caret, sub text, sub-alt surface, text, error,
// extra error) plus `good`, the color of a right answer. app.css maps the
// app's own color names onto these; nothing else in the app picks colors.

import {
  DEFAULT_THEME,
  THEME_COLOR_KEYS,
  isThemeColors,
  isThemeId,
  type SyncedSettings,
  type ThemeColors,
  type ThemeId,
} from '../../../shared/types';
import { ai } from '../../../shared/ai';

export interface Theme extends ThemeColors {
  name: string;
  /** Light themes need a different color-scheme for form controls and scrollbars. */
  light: boolean;
}

export const THEMES: Record<ThemeId, Theme> = {
  // Monkeytype's default theme, "serika dark", color for color.
  monkeytype: {
    name: ai('Monkeytype'),
    light: false,
    bg: '#323437',
    main: '#e2b714',
    caret: '#e2b714',
    sub: '#646669',
    subAlt: '#2c2e31',
    text: '#d1d0c5',
    error: '#ca4754',
    errorExtra: '#7e2a33',
    good: '#e2b714',
  },
  // Monkeytype's "modern ink" with its reds and white swapped for the Fender
  // logo's red (#ef382a, PMS Bright Red C) and white.
  car_bumper: {
    name: ai('Car Bumper'),
    light: true,
    bg: '#ffffff',
    main: '#ef382a',
    caret: '#ef382a',
    sub: '#b7b7b7',
    subAlt: '#ececec',
    text: '#000000',
    error: '#ef382a',
    errorExtra: '#b32a20',
    good: '#000000',
  },
  // Gibson's colors: black, white, metallic gold (PMS 871) and Heritage Cherry.
  pickled_onion: {
    name: ai('Pickled Onion'),
    light: false,
    bg: '#1a1919',
    main: '#86764e',
    caret: '#86764e',
    sub: '#5f5848',
    subAlt: '#292828',
    text: '#ffffff',
    error: '#ff3200',
    errorExtra: '#8e1204',
    good: '#86764e',
  },
};

export const themeOf = (id: unknown): Theme => THEMES[isThemeId(id) ? id : DEFAULT_THEME];

/** Just the colors of a theme. */
export const colorsOf = (t: Theme): ThemeColors =>
  Object.fromEntries(THEME_COLOR_KEYS.map((k) => [k, t[k]])) as ThemeColors;

/** The user's own colors as a theme: light when black text reads better than white on its background. */
export const customTheme = (c: ThemeColors): Theme => ({
  ...c,
  name: ai('Custom'),
  light: contrast(c.bg, '#000000') > contrast(c.bg, '#ffffff'),
});

/** The theme the settings pick (a custom choice with no saved colors falls back to the default). */
export const activeTheme = (s: Pick<SyncedSettings, 'theme' | 'customTheme'>): Theme =>
  s.theme === 'custom' && s.customTheme ? customTheme(s.customTheme) : themeOf(s.theme);

// --- Sharing ---------------------------------------------------------------
// A custom theme travels in a link as ?theme=323437-e2b714-..., the colors in
// THEME_COLOR_KEYS order.

export const shareLink = (c: ThemeColors) =>
  `${location.origin}${location.pathname}?theme=${THEME_COLOR_KEYS.map((k) => c[k].slice(1)).join('-')}#/settings`;

export function parseShared(param: string | null): ThemeColors | null {
  const parts = param?.toLowerCase().split('-') ?? [];
  const c = Object.fromEntries(THEME_COLOR_KEYS.map((k, i) => [k, `#${parts[i]}`]));
  return parts.length === THEME_COLOR_KEYS.length && isThemeColors(c) ? c : null;
}

/** Read typed text as a #rrggbb color ("#abc", "ABC123" and so on), or null. */
export function parseHex(text: string): string | null {
  let h = text.trim().toLowerCase().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/.test(h)) h = [...h].map((x) => x + x).join('');
  return /^[0-9a-f]{6}$/.test(h) ? `#${h}` : null;
}

// --- Heat ramp -------------------------------------------------------------
// The fretboard colors squares on a 7-step ramp from the main color (fast,
// accurate) to near the background (slow, missed), so the brightest squares
// are the best ones in every theme. Mixed in OKLab, like CSS color-mix(in oklab).

export const HEAT_STEPS = 7;
/** How far each step is mixed from the background toward the main color, fast/accurate first. */
const HEAT_MIX = [1, 0.86, 0.72, 0.58, 0.44, 0.3, 0.16];

type Rgb = [number, number, number];
const hex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as Rgb;
const toHex = (c: Rgb) =>
  '#' + c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('');
const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const gam = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

function toOklab([r, g, b]: Rgb): Rgb {
  const [lr, lg, lb] = [lin(r), lin(g), lin(b)];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function fromOklab([L, a, b]: Rgb): Rgb {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    gam(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    gam(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    gam(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

function mix(a: string, b: string, t: number): string {
  const [x, y] = [toOklab(hex(a)), toOklab(hex(b))];
  return toHex(fromOklab([0, 1, 2].map((i) => x[i] + (y[i] - x[i]) * t) as Rgb));
}

const luminance = (h: string) => {
  const [r, g, b] = hex(h).map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

export interface Heat {
  /** Fill of each step, fast/accurate first. */
  fills: string[];
  /** Per step: text on the fill reads better in the background color than in the text color. */
  bgInk: boolean[];
}

export function heatOf(t: Theme): Heat {
  const fills = HEAT_MIX.map((p) => mix(t.bg, t.main, p));
  return { fills, bgInk: fills.map((f) => contrast(f, t.bg) > contrast(f, t.text)) };
}

// --- Applying a theme ------------------------------------------------------

/** Set the theme's colors on the page (app.css reads them). */
export function applyTheme(t: Theme) {
  const root = document.documentElement.style;
  const vars: Record<string, string> = {
    '--bg-color': t.bg,
    '--main-color': t.main,
    '--caret-color': t.caret,
    '--sub-color': t.sub,
    '--sub-alt-color': t.subAlt,
    '--text-color': t.text,
    '--error-color': t.error,
    '--error-extra-color': t.errorExtra,
    '--good-color': t.good,
    // Fainter than sub text. Precomputed: canvas code reads it as a plain color.
    '--faint-color': mix(t.bg, t.sub, 0.6),
  };
  heatOf(t).fills.forEach((f, i) => (vars[`--heat-${i}`] = f));
  for (const [k, v] of Object.entries(vars)) root.setProperty(k, v);
  root.setProperty('color-scheme', t.light ? 'light' : 'dark');
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', t.light ? 'light' : 'dark');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t.bg);
}
