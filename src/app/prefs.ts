import { sanitizeDeviceName } from '../core/device';
import { STORAGE_KEYS } from './config';

export interface Prefs {
  deviceName: string;
  keepAwake: boolean;
  askBeforeReceiving: boolean;
  autoSave: boolean;
}

export const DEFAULT_PREFS: Omit<Prefs, 'deviceName'> = {
  keepAwake: true,
  askBeforeReceiving: true,
  autoSave: true,
};

export function loadPrefs(defaultDeviceName: string): Prefs {
  const fallback: Prefs = { ...DEFAULT_PREFS, deviceName: defaultDeviceName };
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.prefs);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return fallback;
    const record = parsed as Record<string, unknown>;
    return {
      deviceName: sanitizeDeviceName(record.deviceName) ?? fallback.deviceName,
      keepAwake: typeof record.keepAwake === 'boolean' ? record.keepAwake : fallback.keepAwake,
      askBeforeReceiving:
        typeof record.askBeforeReceiving === 'boolean'
          ? record.askBeforeReceiving
          : fallback.askBeforeReceiving,
      autoSave: typeof record.autoSave === 'boolean' ? record.autoSave : fallback.autoSave,
    };
  } catch {
    return fallback;
  }
}

export function savePrefs(prefs: Prefs): void {
  try {
    localStorage.setItem(STORAGE_KEYS.prefs, JSON.stringify(prefs));
  } catch {
    // Storage can be full or blocked (private mode); preferences just won't persist.
  }
}
