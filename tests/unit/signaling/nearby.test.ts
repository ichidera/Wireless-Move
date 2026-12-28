import { describe, expect, it } from 'vitest';
import { extractSrflxIPv4, isPrivateIPv4 } from '../../../src/signaling/nearby';

describe('public IPv4 discovery helpers', () => {
  it('extracts public IPv4 server-reflexive candidates', () => {
    const line =
      'candidate:842163049 1 udp 1677729535 203.0.113.42 54321 typ srflx raddr 192.168.1.20 rport 54321 generation 0';
    expect(extractSrflxIPv4({ candidate: line })).toBe('203.0.113.42');
  });

  it('ignores host, IPv6 and private candidates', () => {
    expect(
      extractSrflxIPv4({ candidate: 'candidate:1 1 udp 2122260223 192.168.1.20 5000 typ host generation 0' }),
    ).toBeNull();
    expect(
      extractSrflxIPv4({ candidate: 'candidate:1 1 udp 1677729535 2001:db8::1 5000 typ srflx raddr :: rport 0' }),
    ).toBeNull();
    const privateSrflx =
      'candidate:1 1 udp 1677729535 192.168.1.20 5000 typ srflx raddr 10.0.0.2 rport 5000';
    expect(extractSrflxIPv4({ candidate: privateSrflx })).toBeNull();
    expect(extractSrflxIPv4({ candidate: '' })).toBeNull();
    expect(extractSrflxIPv4(null)).toBeNull();
  });

  it('classifies private ranges', () => {
    expect(isPrivateIPv4('10.1.2.3')).toBe(true);
    expect(isPrivateIPv4('172.16.5.4')).toBe(true);
    expect(isPrivateIPv4('172.31.5.4')).toBe(true);
    expect(isPrivateIPv4('172.32.5.4')).toBe(false);
    expect(isPrivateIPv4('192.168.0.1')).toBe(true);
    expect(isPrivateIPv4('100.64.0.1')).toBe(true);
    expect(isPrivateIPv4('127.0.0.1')).toBe(true);
    expect(isPrivateIPv4('198.51.100.9')).toBe(false);
  });
});
