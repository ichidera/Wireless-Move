import { describe, expect, it } from 'vitest';
import {
  buildIceServers,
  buildStunServers,
  DEFAULT_ICE_PREFS,
  MAX_ICE_URLS_PER_LIST,
  normalizeIcePrefs,
  resolveIceSettings,
  sanitizeIcePrefs,
} from '../../../src/signaling/ice';
import { STUN_SERVERS } from '../../../src/signaling/nearby';

const EMPTY_ENV = {};

describe('ICE relay settings', () => {
  it('splits STUN and TURN lists, deduplicates, and reports rejected URLs', () => {
    const { prefs, rejectedUrls } = normalizeIcePrefs({
      stunUrls: 'stun:stun.example.org:3478, stuns://stun2.example.org:5349, stun:stun.example.org:3478',
      turnUrls: 'turn:relay.example.org:3478?transport=udp turns:relay.example.org:5349',
      turnUsername: '  alice  ',
      turnCredential: '  secret  ',
    });
    expect(prefs).toEqual({
      stunUrls: 'stun:stun.example.org:3478, stuns://stun2.example.org:5349',
      turnUrls: 'turn:relay.example.org:3478?transport=udp, turns:relay.example.org:5349',
      turnUsername: 'alice',
      turnCredential: 'secret',
    });
    expect(rejectedUrls).toEqual([]);

    const mixed = normalizeIcePrefs({
      stunUrls: 'turn:wrong.example.org:3478 stun:ok.example.org:3478 http://not-ice.example.org',
      turnUrls: 'stun:wrong.example.org:3478 turn:relay.example.org:3478',
      turnUsername: 'bob',
      turnCredential: 'pw',
    });
    expect(mixed.prefs.stunUrls).toBe('stun:ok.example.org:3478');
    expect(mixed.prefs.turnUrls).toBe('turn:relay.example.org:3478');
    expect(mixed.rejectedUrls).toEqual([
      'turn:wrong.example.org:3478',
      'http://not-ice.example.org',
      'stun:wrong.example.org:3478',
    ]);
  });

  it('clears TURN credentials when no TURN URL remains', () => {
    const { prefs } = normalizeIcePrefs({
      stunUrls: 'stun:stun.example.org:3478',
      turnUrls: 'not-a-turn-url',
      turnUsername: 'alice',
      turnCredential: 'secret',
    });
    expect(prefs.turnUrls).toBe('');
    expect(prefs.turnUsername).toBe('');
    expect(prefs.turnCredential).toBe('');
  });

  it('caps list size and URL length', () => {
    const many = Array.from({ length: MAX_ICE_URLS_PER_LIST + 2 }, (_, index) => `stun:s${index}.example.org:3478`);
    const { prefs, rejectedUrls } = normalizeIcePrefs({
      ...DEFAULT_ICE_PREFS,
      stunUrls: many.join(','),
    });
    expect(prefs.stunUrls.split(', ')).toHaveLength(MAX_ICE_URLS_PER_LIST);
    expect(rejectedUrls).toHaveLength(2);

    const longUrl = `stun:${'a'.repeat(250)}`;
    expect(normalizeIcePrefs({ ...DEFAULT_ICE_PREFS, stunUrls: longUrl }).rejectedUrls).toEqual([longUrl]);
  });

  it('sanitizes stored preference shapes', () => {
    expect(sanitizeIcePrefs(null)).toEqual(DEFAULT_ICE_PREFS);
    expect(
      sanitizeIcePrefs({ stunUrls: 42, turnUrls: ' turn:x:3478 ', turnUsername: 'u', turnCredential: null }),
    ).toEqual({
      stunUrls: '',
      turnUrls: 'turn:x:3478',
      turnUsername: 'u',
      turnCredential: '',
    });
  });

  it('prefers user prefs over env defaults, and env TURN credentials only apply to env relays', () => {
    const env = {
      VITE_STUN_URLS: 'stun:env-stun.example.org:3478',
      VITE_TURN_URLS: 'turn:env-relay.example.org:3478',
      VITE_TURN_USERNAME: 'env-user',
      VITE_TURN_CREDENTIAL: 'env-secret',
    };

    expect(resolveIceSettings(DEFAULT_ICE_PREFS, EMPTY_ENV)).toEqual({
      stunUrls: [...STUN_SERVERS],
      turnUrls: [],
      turnUsername: '',
      turnCredential: '',
    });
    expect(resolveIceSettings(DEFAULT_ICE_PREFS, env)).toEqual({
      stunUrls: ['stun:env-stun.example.org:3478'],
      turnUrls: ['turn:env-relay.example.org:3478'],
      turnUsername: 'env-user',
      turnCredential: 'env-secret',
    });
    expect(
      resolveIceSettings(
        { stunUrls: 'stun:user-stun.example.org:3478', turnUrls: '', turnUsername: '', turnCredential: '' },
        env,
      ),
    ).toEqual({
      stunUrls: ['stun:user-stun.example.org:3478'],
      turnUrls: ['turn:env-relay.example.org:3478'],
      turnUsername: 'env-user',
      turnCredential: 'env-secret',
    });
    expect(
      resolveIceSettings(
        {
          stunUrls: '',
          turnUrls: 'turn:user-relay.example.org:3478',
          turnUsername: 'user',
          turnCredential: 'user-secret',
        },
        env,
      ),
    ).toEqual({
      stunUrls: ['stun:env-stun.example.org:3478'],
      turnUrls: ['turn:user-relay.example.org:3478'],
      turnUsername: 'user',
      turnCredential: 'user-secret',
    });
    expect(
      resolveIceSettings(
        { stunUrls: 'bad', turnUrls: 'bad', turnUsername: 'user', turnCredential: 'secret' },
        EMPTY_ENV,
      ),
    ).toEqual({
      stunUrls: [...STUN_SERVERS],
      turnUrls: [],
      turnUsername: '',
      turnCredential: '',
    });
  });

  it('builds RTCIceServer entries for STUN and TURN', () => {
    const settings = resolveIceSettings({
      stunUrls: 'stun:a.example.org:3478, stun:b.example.org:3478',
      turnUrls: 'turn:relay.example.org:3478',
      turnUsername: 'alice',
      turnCredential: 'secret',
    }, EMPTY_ENV);
    expect(buildIceServers(settings)).toEqual([
      { urls: ['stun:a.example.org:3478', 'stun:b.example.org:3478'] },
      { urls: ['turn:relay.example.org:3478'], username: 'alice', credential: 'secret' },
    ]);
    expect(buildStunServers(settings)).toEqual([
      { urls: ['stun:a.example.org:3478', 'stun:b.example.org:3478'] },
    ]);
    const turnOnly = resolveIceSettings({
      stunUrls: '',
      turnUrls: 'turns:relay.example.org:5349',
      turnUsername: '',
      turnCredential: '',
    }, EMPTY_ENV);
    const servers = buildIceServers(turnOnly);
    expect(servers.some((server) => server.username !== undefined)).toBe(false);
    expect(servers.every((server) => server.urls.length > 0)).toBe(true);
  });
});
