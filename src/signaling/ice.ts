import { STUN_SERVERS } from './nearby';

export const MAX_ICE_URLS_PER_LIST = 12;
export const MAX_ICE_URL_LENGTH = 200;
export const MAX_ICE_FIELD_LENGTH = 256;

const URL_LIST_SPLIT = /[\s,]+/;
const ICE_URL_PATTERN = /^(stun|stuns|turn|turns):[^\s,]+$/i;

export interface IcePrefs {
  /** Optional comma-separated STUN/STUNS overrides; empty uses build/default. */
  stunUrls: string;
  /** Optional comma-separated TURN/TURNS relay URLs. */
  turnUrls: string;
  turnUsername: string;
  turnCredential: string;
}

export const DEFAULT_ICE_PREFS: IcePrefs = {
  stunUrls: '',
  turnUrls: '',
  turnUsername: '',
  turnCredential: '',
};

export interface IceEnvironment {
  VITE_STUN_URLS?: string;
  VITE_TURN_URLS?: string;
  VITE_TURN_USERNAME?: string;
  VITE_TURN_CREDENTIAL?: string;
}

export interface ResolvedIceSettings {
  stunUrls: string[];
  turnUrls: string[];
  turnUsername: string;
  turnCredential: string;
}

type IceScheme = 'stun' | 'turn';

function environmentDefaults(): IceEnvironment {
  return {
    VITE_STUN_URLS: import.meta.env.VITE_STUN_URLS,
    VITE_TURN_URLS: import.meta.env.VITE_TURN_URLS,
    VITE_TURN_USERNAME: import.meta.env.VITE_TURN_USERNAME,
    VITE_TURN_CREDENTIAL: import.meta.env.VITE_TURN_CREDENTIAL,
  };
}

function cleanText(value: unknown, maxLength: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function schemeOf(url: string): 'stun' | 'turn' | null {
  if (!ICE_URL_PATTERN.test(url)) return null;
  return url.toLowerCase().startsWith('stun') ? 'stun' : 'turn';
}

function parseUrlList(input: string, allowed: IceScheme): { valid: string[]; rejected: string[] } {
  const valid: string[] = [];
  const rejected: string[] = [];
  const seen = new Set<string>();
  for (const token of input.split(URL_LIST_SPLIT)) {
    const url = token.trim();
    if (!url) continue;
    if (url.length > MAX_ICE_URL_LENGTH || schemeOf(url) !== allowed) {
      rejected.push(url);
      continue;
    }
    if (seen.has(url)) continue;
    seen.add(url);
    if (valid.length >= MAX_ICE_URLS_PER_LIST) {
      rejected.push(url);
      continue;
    }
    valid.push(url);
  }
  return { valid, rejected };
}

/** Reads only string fields from stored/unknown preference objects. */
export function sanitizeIcePrefs(value: unknown): IcePrefs {
  if (typeof value !== 'object' || value === null) return { ...DEFAULT_ICE_PREFS };
  const record = value as Record<string, unknown>;
  return {
    stunUrls: cleanText(record.stunUrls, MAX_ICE_FIELD_LENGTH * 2),
    turnUrls: cleanText(record.turnUrls, MAX_ICE_FIELD_LENGTH * 2),
    turnUsername: cleanText(record.turnUsername, MAX_ICE_FIELD_LENGTH),
    turnCredential: cleanText(record.turnCredential, MAX_ICE_FIELD_LENGTH),
  };
}

/** Validates and canonicalizes settings typed in Settings; rejected URLs are returned for feedback. */
export function normalizeIcePrefs(input: IcePrefs): { prefs: IcePrefs; rejectedUrls: string[] } {
  const stun = parseUrlList(input.stunUrls, 'stun');
  const turn = parseUrlList(input.turnUrls, 'turn');
  const rejectedUrls = [...stun.rejected, ...turn.rejected];
  const turnUrls = turn.valid.join(', ');
  const credentialsUsed = turn.valid.length > 0;
  return {
    prefs: {
      stunUrls: stun.valid.join(', '),
      turnUrls,
      turnUsername: credentialsUsed ? cleanText(input.turnUsername, MAX_ICE_FIELD_LENGTH) : '',
      turnCredential: credentialsUsed ? cleanText(input.turnCredential, MAX_ICE_FIELD_LENGTH) : '',
    },
    rejectedUrls,
  };
}

/**
 * Effective ICE configuration: local Settings override build-time variables,
 * which override the default public STUN list. Turn credentials are scoped to
 * whichever TURN URL set is active so a build credential never leaks to a
 * user-entered relay.
 */
export function resolveIceSettings(
  prefs: IcePrefs = DEFAULT_ICE_PREFS,
  env: IceEnvironment = environmentDefaults(),
): ResolvedIceSettings {
  const userStun = parseUrlList(prefs.stunUrls, 'stun').valid;
  const envStun = parseUrlList(env.VITE_STUN_URLS ?? '', 'stun').valid;
  const stunUrls = userStun.length > 0 ? userStun : envStun.length > 0 ? envStun : [...STUN_SERVERS];

  const userTurn = parseUrlList(prefs.turnUrls, 'turn').valid;
  const envTurn = parseUrlList(env.VITE_TURN_URLS ?? '', 'turn').valid;
  if (userTurn.length > 0) {
    return {
      stunUrls,
      turnUrls: userTurn,
      turnUsername: cleanText(prefs.turnUsername, MAX_ICE_FIELD_LENGTH),
      turnCredential: cleanText(prefs.turnCredential, MAX_ICE_FIELD_LENGTH),
    };
  }
  return {
    stunUrls,
    turnUrls: envTurn,
    turnUsername: cleanText(env.VITE_TURN_USERNAME, MAX_ICE_FIELD_LENGTH),
    turnCredential: cleanText(env.VITE_TURN_CREDENTIAL, MAX_ICE_FIELD_LENGTH),
  };
}

export function buildIceServers(settings: ResolvedIceSettings): RTCIceServer[] {
  const servers: RTCIceServer[] = [];
  if (settings.stunUrls.length > 0) servers.push({ urls: [...settings.stunUrls] });
  if (settings.turnUrls.length > 0) {
    const turn: RTCIceServer = { urls: [...settings.turnUrls] };
    if (settings.turnUsername) turn.username = settings.turnUsername;
    if (settings.turnCredential) turn.credential = settings.turnCredential;
    servers.push(turn);
  }
  return servers;
}

/** STUN-only servers for the public-IPv4 probe (relays are not needed to discover an address). */
export function buildStunServers(settings: ResolvedIceSettings): RTCIceServer[] {
  return settings.stunUrls.length > 0 ? [{ urls: [...settings.stunUrls] }] : [];
}
