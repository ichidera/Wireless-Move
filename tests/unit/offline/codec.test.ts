import { describe, expect, it } from 'vitest';
import {
  minifySdp,
  packPairingCode,
  parsePairingPayload,
  unpackPairingCode,
  PAIRING_CODE_PREFIX,
  PAIRING_VERSION,
  type PairingPayload,
} from '../../../src/offline/codec';

const SAMPLE_SDP = [
  'v=0',
  'o=- 4611731400430051336 2 IN IP4 127.0.0.1',
  's=-',
  't=0 0',
  'a=group:BUNDLE 0',
  'a=extmap-allow-mixed',
  'a=msid-semantic: WMS',
  'm=application 50358 UDP/DTLS/SCTP webrtc-datachannel',
  'c=IN IP4 192.168.1.20',
  'a=candidate:1 1 udp 2122260223 192.168.1.20 50358 typ host generation 0 network-cost 999',
  'a=candidate:2 1 udp 2122194687 9f2c1a6e-1234.local 50359 typ host generation 0',
  'a=end-of-candidates',
  'a=ice-ufrag:AbCd',
  'a=ice-pwd:0123456789abcdef0123456789abcdef',
  'a=ice-options:trickle',
  'a=fingerprint:sha-256 11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00',
  'a=setup:actpass',
  'a=mid:0',
  'a=sctp-port:5000',
  'a=max-message-size:262144',
  '',
].join('\r\n');

const PAYLOAD: PairingPayload = {
  v: PAIRING_VERSION,
  role: 'offer',
  pid: 'abc123def456',
  name: 'Ada’s laptop',
  kind: 'computer',
  sdp: SAMPLE_SDP,
};

describe('offline pairing codec', () => {
  it('keeps only the SDP lines needed for a data channel', () => {
    const minified = minifySdp(SAMPLE_SDP);
    expect(minified).toContain('v=0\r\n');
    expect(minified).toContain('a=candidate:1 1 udp');
    expect(minified).toContain('a=fingerprint:sha-256');
    expect(minified).toContain('a=sctp-port:5000');
    expect(minified).not.toContain('a=extmap-allow-mixed');
    expect(minified).not.toContain('a=msid-semantic');
    expect(minified.endsWith('\r\n')).toBe(true);
  });

  it('packs a payload into a compact prefixed code and unpacks it again', async () => {
    const code = await packPairingCode(PAYLOAD);
    expect(code.startsWith(PAIRING_CODE_PREFIX)).toBe(true);
    expect(code).not.toContain(' ');
    expect(code.length).toBeLessThan(JSON.stringify(PAYLOAD).length);
    expect(await unpackPairingCode(code)).toEqual(PAYLOAD);
    // Whitespace from copy/paste is tolerated.
    expect(await unpackPairingCode(`  ${code.slice(0, 20)}\n${code.slice(20)}  `)).toEqual(PAYLOAD);
  });

  it('rejects codes that are not valid or not ours', async () => {
    expect(await unpackPairingCode('')).toBeNull();
    expect(await unpackPairingCode('hello')).toBeNull();
    expect(await unpackPairingCode('WM1.')).toBeNull();
    expect(await unpackPairingCode('WM2.abcdef')).toBeNull();
    expect(await unpackPairingCode('WM1.@@@@')).toBeNull();
    expect(await unpackPairingCode(`${PAIRING_CODE_PREFIX}${'A'.repeat(40)}`)).toBeNull();
  });

  it('validates payload fields', () => {
    expect(parsePairingPayload(PAYLOAD)).toEqual(PAYLOAD);
    expect(parsePairingPayload({ ...PAYLOAD, v: 2 })).toBeNull();
    expect(parsePairingPayload({ ...PAYLOAD, role: 'other' })).toBeNull();
    expect(parsePairingPayload({ ...PAYLOAD, pid: 'has spaces' })).toBeNull();
    expect(parsePairingPayload({ ...PAYLOAD, pid: 'UPPER' })).toBeNull();
    expect(parsePairingPayload({ ...PAYLOAD, name: '   ' })).toBeNull();
    expect(parsePairingPayload({ ...PAYLOAD, kind: 'server' })).toBeNull();
    expect(parsePairingPayload({ ...PAYLOAD, sdp: 'v=0' })).toBeNull();
    expect(parsePairingPayload({ ...PAYLOAD, sdp: 'not an sdp at all, just some text' })).toBeNull();
    expect(parsePairingPayload(null)).toBeNull();
    expect(parsePairingPayload([PAYLOAD])).toBeNull();
  });
});
