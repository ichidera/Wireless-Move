import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { loadPrefs, savePrefs } from '../../../src/app/prefs';
import type { DeviceProfile } from '../../../src/core/device';
import {
  THEMES,
  THEME_META_COLOR,
  THEME_PREFS,
  applyThemeToDocument,
  isThemePref,
  resolveTheme,
  type ResolvedTheme,
} from '../../../src/app/themes';

const themeCss = readFileSync(new URL('../../../src/ui/styles/themes.css', import.meta.url), 'utf8');
const DESK_PROFILE: DeviceProfile = { kind: 'computer', os: 'Windows', defaultName: 'Windows' };

describe('theme resolution', () => {
  it('auto follows the system and explicit palettes stay put', () => {
    expect(resolveTheme('auto', false)).toBe('paper');
    expect(resolveTheme('auto', true)).toBe('dusk');
    expect(resolveTheme('airmail', true)).toBe('airmail');
    expect(resolveTheme('night-mail', false)).toBe('night-mail');
  });

  it('recognises only supported preference values', () => {
    for (const pref of THEME_PREFS) expect(isThemePref(pref)).toBe(true);
    expect(isThemePref('auto')).toBe(true);
    expect(isThemePref('midnight')).toBe(false);
    expect(isThemePref(undefined)).toBe(false);
    expect(isThemePref(null)).toBe(false);
  });

  it('lists every palette once with matching metadata and CSS tokens', () => {
    expect(THEMES.map((theme) => theme.id)).toEqual([...THEME_PREFS]);
    expect(new Set(THEMES.map((theme) => theme.id)).size).toBe(THEMES.length);
    for (const option of THEMES) {
      expect(option.name.length).toBeGreaterThan(0);
      expect(option.hint.length).toBeGreaterThan(0);
    }
    for (const theme of Object.keys(THEME_META_COLOR) as ResolvedTheme[]) {
      const start = themeCss.indexOf(`[data-theme='${theme}']`);
      expect(start, theme).toBeGreaterThanOrEqual(0);
      const block = themeCss.slice(start, themeCss.indexOf('}', start));
      expect(block).toContain(`--paper: ${THEME_META_COLOR[theme]};`);
      expect(block).toMatch(/color-scheme: (light|dark);/);
    }
  });

  it('applies the resolved palette and browser chrome color to a document', () => {
    const meta = { content: '' };
    const fakeDoc = {
      documentElement: { dataset: {} as Record<string, string> },
      querySelector: (selector: string) => (selector === 'meta[name="theme-color"]' ? meta : null),
    } as unknown as Document;

    expect(applyThemeToDocument('auto', fakeDoc, true)).toBe('dusk');
    expect(fakeDoc.documentElement.dataset.theme).toBe('dusk');
    expect(meta.content).toBe(THEME_META_COLOR.dusk);

    expect(applyThemeToDocument('airmail', fakeDoc, true)).toBe('airmail');
    expect(fakeDoc.documentElement.dataset.theme).toBe('airmail');
    expect(meta.content).toBe(THEME_META_COLOR.airmail);
  });

  it('keeps text, status and dark borders at readable contrast', () => {
    const tokensFor = (theme: ResolvedTheme): Record<string, string> => {
      const start = themeCss.indexOf(`[data-theme='${theme}']`);
      const block = themeCss.slice(start, themeCss.indexOf('}', start));
      return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6});/gi)].map((match) => [match[1], match[2]]));
    };
    const luminance = (hex: string): number => {
      const channels = [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16) / 255);
      const linear = channels.map((value) =>
        value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4),
      );
      return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
    };
    const contrast = (a: string, b: string): number => {
      const first = luminance(a);
      const second = luminance(b);
      return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
    };

    const textPairs: Array<[string, string]> = [
      ['ink', 'paper'],
      ['ink-soft', 'paper'],
      ['ink-soft', 'paper-raised'],
      ['ink-soft', 'paper-sunk'],
      ['ink-faint', 'paper'],
      ['ink-faint', 'paper-raised'],
      ['accent-ink', 'accent'],
      ['warn', 'warn-wash'],
      ['danger', 'danger-wash'],
      ['success', 'success-wash'],
    ];
    for (const theme of ['paper', 'dusk', 'airmail', 'field-notes', 'night-mail'] as const) {
      const tokens = tokensFor(theme);
      for (const [foreground, background] of textPairs) {
        expect(contrast(tokens[foreground]!, tokens[background]!), `${theme}: ${foreground} on ${background}`).toBeGreaterThanOrEqual(4.5);
      }
      if (theme === 'dusk' || theme === 'night-mail') {
        expect(contrast(tokens['rule-strong']!, tokens['paper']!), `${theme}: strong border`).toBeGreaterThanOrEqual(3);
      }
    }
  });
});

describe('theme preference persistence', () => {
  afterEach(() => {
    Reflect.deleteProperty(globalThis, 'localStorage');
  });

  function fakeStorage(initial: string | null) {
    let value = initial;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: () => value,
        setItem: (_key: string, next: string) => {
          value = next;
        },
      },
    });
    return () => value;
  }

  it('defaults to auto and drops unknown values from older saves', () => {
    fakeStorage(null);
    expect(loadPrefs(DESK_PROFILE).theme).toBe('auto');

    fakeStorage(JSON.stringify({ deviceName: 'Desk', theme: 'neon' }));
    expect(loadPrefs(DESK_PROFILE).theme).toBe('auto');

    fakeStorage(JSON.stringify({ deviceName: 'Desk', theme: 'field-notes' }));
    expect(loadPrefs(DESK_PROFILE).theme).toBe('field-notes');
  });

  it('saves the selected theme alongside other preferences', () => {
    const read = fakeStorage(null);
    const prefs = loadPrefs(DESK_PROFILE);
    savePrefs({ ...prefs, theme: 'night-mail' });
    expect(JSON.parse(read() ?? '{}').theme).toBe('night-mail');
  });
});
