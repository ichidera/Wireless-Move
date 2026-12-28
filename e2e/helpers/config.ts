import { readFileSync } from 'node:fs';

export const DEFAULT_E2E_PORT = 4173;
export const E2E_BASE_URL = process.env.E2E_BASE_URL ?? `http://127.0.0.1:${DEFAULT_E2E_PORT}`;

/** Must match STORAGE_KEYS.prefs in src/app/config.ts. */
export const PREFS_STORAGE_KEY = 'wireless-move:prefs:v1';

const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
  version: string;
};

export const APP_VERSION = pkg.version;
