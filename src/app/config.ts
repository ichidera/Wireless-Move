import { DEFAULT_SIGNAL_BROKERS } from '../signaling/signal-transport';

export const APP_NAME = 'Wireless Move';
export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0';

export const STORAGE_KEYS = {
  prefs: 'wireless-move:prefs:v1',
  /** Per-tab tag so unedited windows on the same computer get distinct names. */
  windowName: 'wireless-move:window-name:v1',
  /** Expiry of a temporary room hosted by this tab, surviving a reload. */
  shortRoom: 'wireless-move:short-room:v1',
} as const;

const BROKER_URL = /^wss?:\/\/\S+$/;

/** Brokers from VITE_SIGNAL_BROKERS, falling back to the public defaults. */
export function resolveSignalBrokers(configured: string | undefined = import.meta.env.VITE_SIGNAL_BROKERS): string[] {
  const custom = (configured ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => BROKER_URL.test(entry));
  return custom.length > 0 ? custom : [...DEFAULT_SIGNAL_BROKERS];
}

export const LIMITS = {
  /** Files held in the staging tray at once. */
  stagedFiles: 500,
  /** Completed batches kept in the activity list. */
  recentBatches: 30,
  maxFileBytes: Number.MAX_SAFE_INTEGER,
} as const;
