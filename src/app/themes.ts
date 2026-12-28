export const THEME_PREFS = ['auto', 'paper', 'dusk', 'airmail', 'field-notes', 'night-mail'] as const;

export type ThemePref = (typeof THEME_PREFS)[number];
export type ResolvedTheme = Exclude<ThemePref, 'auto'>;

export interface ThemeOption {
  id: ThemePref;
  name: string;
  hint: string;
}

export const THEMES: readonly ThemeOption[] = [
  { id: 'auto', name: 'Auto', hint: 'Follows your device' },
  { id: 'paper', name: 'Paper', hint: 'Cream & persimmon' },
  { id: 'dusk', name: 'Dusk', hint: 'Warm evening' },
  { id: 'airmail', name: 'Airmail', hint: 'Blue stationery' },
  { id: 'field-notes', name: 'Field Notes', hint: 'Sage ledger' },
  { id: 'night-mail', name: 'Night Mail', hint: 'Midnight & amber' },
];

/** Must match --paper in src/ui/styles/themes.css and the boot scripts in index.html / 404 template. */
export const THEME_META_COLOR: Record<ResolvedTheme, string> = {
  paper: '#f4efe4',
  dusk: '#18140f',
  airmail: '#eef2f4',
  'field-notes': '#eff0e4',
  'night-mail': '#10161f',
};

export function isThemePref(value: unknown): value is ThemePref {
  return typeof value === 'string' && (THEME_PREFS as readonly string[]).includes(value);
}

export function systemPrefersDark(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)').matches
    : false;
}

export function resolveTheme(pref: ThemePref, prefersDark: boolean): ResolvedTheme {
  if (pref === 'auto') return prefersDark ? 'dusk' : 'paper';
  return pref;
}

/** Applies a palette to a document root and updates the browser chrome color. */
export function applyThemeToDocument(
  pref: ThemePref,
  doc: Document = document,
  prefersDark: boolean = systemPrefersDark(),
): ResolvedTheme {
  const resolved = resolveTheme(pref, prefersDark);
  doc.documentElement.dataset.theme = resolved;
  const meta = doc.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) meta.content = THEME_META_COLOR[resolved];
  return resolved;
}
