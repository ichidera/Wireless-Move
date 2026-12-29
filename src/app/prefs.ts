import {
  formatAutomaticDeviceName,
  generateWindowTag,
  isWindowTag,
  sanitizeDeviceName,
  type DeviceProfile,
} from '../core/device';
import { DEFAULT_ICE_PREFS, sanitizeIcePrefs, type IcePrefs } from '../signaling/ice';
import { STORAGE_KEYS } from './config';
import { isThemePref, type ThemePref } from './themes';

export interface Prefs {
  /** The effective name shown to other devices. */
  deviceName: string;
  /** Name to restore when the custom name is cleared. */
  autoDeviceName: string;
  deviceNameCustom: boolean;
  theme: ThemePref;
  keepAwake: boolean;
  askBeforeReceiving: boolean;
  autoSave: boolean;
  ice: IcePrefs;
}

export const DEFAULT_PREFS: Omit<Prefs, 'deviceName' | 'autoDeviceName' | 'deviceNameCustom'> = {
  theme: 'auto',
  keepAwake: true,
  askBeforeReceiving: true,
  autoSave: true,
  ice: DEFAULT_ICE_PREFS,
};

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

// Versions before per-window names persisted the detected label even when the
// user never edited it. Treat those values as automatic on the first load.
const LEGACY_AUTO_NAMES = new Set([
  'Windows PC',
  'Linux PC',
  'This device',
  'Android phone',
  'Android tablet',
  'Mac',
  'iPhone',
  'iPad',
  'Chromebook',
  'Windows',
  'Linux',
  'Device',
]);

let fallbackWindowTag: string | null = null;

function browserStorage(kind: 'local' | 'session'): StorageLike | null {
  try {
    const storage = kind === 'local' ? globalThis.localStorage : globalThis.sessionStorage;
    return storage ?? null;
  } catch {
    return null;
  }
}

/** Returns the auto name for this tab, allocating a short tag once per session. */
export function resolveAutoDeviceName(
  profile: DeviceProfile,
  session: StorageLike | null = browserStorage('session'),
): string {
  let tag: string | null = null;
  if (session) {
    try {
      const stored = session.getItem(STORAGE_KEYS.windowName);
      if (stored && isWindowTag(stored)) tag = stored;
    } catch {
      // Fall through and allocate a tag for this page load.
    }
  }
  if (!tag) {
    if (session) {
      tag = generateWindowTag();
      try {
        session.setItem(STORAGE_KEYS.windowName, tag);
      } catch {
        // Session storage can be blocked; the tag still works for this load.
      }
    } else {
      fallbackWindowTag ??= generateWindowTag();
      tag = fallbackWindowTag;
    }
  }
  return formatAutomaticDeviceName(profile.defaultName, tag);
}

export function loadPrefs(
  profile: DeviceProfile,
  storage: StorageLike | null = browserStorage('local'),
  session: StorageLike | null = browserStorage('session'),
): Prefs {
  const autoDeviceName = resolveAutoDeviceName(profile, session);
  const fallback: Prefs = {
    ...DEFAULT_PREFS,
    ice: { ...DEFAULT_ICE_PREFS },
    deviceName: autoDeviceName,
    autoDeviceName,
    deviceNameCustom: false,
  };
  if (!storage) return fallback;

  try {
    const raw = storage.getItem(STORAGE_KEYS.prefs);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return fallback;
    const record = parsed as Record<string, unknown>;

    const storedName = sanitizeDeviceName(record.deviceName);
    let custom = false;
    if (typeof record.deviceNameCustom === 'boolean') {
      custom = record.deviceNameCustom && storedName !== null;
    } else if (storedName) {
      custom = !LEGACY_AUTO_NAMES.has(storedName);
    }

    return {
      deviceName: custom && storedName ? storedName : autoDeviceName,
      autoDeviceName,
      deviceNameCustom: custom,
      theme: isThemePref(record.theme) ? record.theme : fallback.theme,
      keepAwake: typeof record.keepAwake === 'boolean' ? record.keepAwake : fallback.keepAwake,
      askBeforeReceiving:
        typeof record.askBeforeReceiving === 'boolean'
          ? record.askBeforeReceiving
          : fallback.askBeforeReceiving,
      autoSave: typeof record.autoSave === 'boolean' ? record.autoSave : fallback.autoSave,
      ice: record.ice ? sanitizeIcePrefs(record.ice) : { ...DEFAULT_ICE_PREFS },
    };
  } catch {
    return fallback;
  }
}

export function savePrefs(prefs: Prefs, storage: StorageLike | null = browserStorage('local')): void {
  if (!storage) return;
  const record: Record<string, unknown> = {
    deviceNameCustom: prefs.deviceNameCustom,
    theme: prefs.theme,
    keepAwake: prefs.keepAwake,
    askBeforeReceiving: prefs.askBeforeReceiving,
    autoSave: prefs.autoSave,
    ice: prefs.ice,
  };
  // Automatic names belong to one window, so only edited names are shared.
  if (prefs.deviceNameCustom) record.deviceName = prefs.deviceName;
  try {
    storage.setItem(STORAGE_KEYS.prefs, JSON.stringify(record));
  } catch {
    // Storage can be full or blocked (private mode); preferences just won't persist.
  }
}
