import { describe, expect, it } from 'vitest';
import {
  MAX_CANDIDATE_LENGTH,
  MAX_SDP_LENGTH,
  parseEnvelope,
  parseSignalMessage,
  SIGNAL_VERSION,
} from '../../../src/signaling/protocol';

describe('signaling protocol', () => {
  it('accepts valid messages of every kind', () => {
    expect(parseSignalMessage({ t: 'hello', from: 'p1', name: '  Laptop  ', kind: 'computer' })).toEqual({
      t: 'hello',
      from: 'p1',
      name: 'Laptop',
      kind: 'computer',
    });
    expect(parseSignalMessage({ t: 'bye', from: 'p1' })).toEqual({ t: 'bye', from: 'p1' });
    expect(
      parseSignalMessage({ t: 'offer', from: 'p1', to: 'p2', sid: 's1', sdp: 'v=0...' }),
    ).toMatchObject({ t: 'offer', to: 'p2', sid: 's1' });
    expect(
      parseSignalMessage({ t: 'answer', from: 'p2', to: 'p1', sid: 's1', sdp: 'v=0...' }),
    ).toMatchObject({ t: 'answer' });
    expect(
      parseSignalMessage({
        t: 'ice',
        from: 'p1',
        to: 'p2',
        sid: 's1',
        candidate: { candidate: 'candidate:1 1 udp 1 10.0.0.2 5000 typ host', sdpMid: '0', sdpMLineIndex: 0 },
      }),
    ).toEqual({
      t: 'ice',
      from: 'p1',
      to: 'p2',
      sid: 's1',
      candidate: { candidate: 'candidate:1 1 udp 1 10.0.0.2 5000 typ host', sdpMid: '0', sdpMLineIndex: 0 },
    });
    expect(
      parseSignalMessage({ t: 'ice', from: 'p1', to: 'p2', sid: 's1', candidate: null }),
    ).toMatchObject({ candidate: null });
    expect(
      parseSignalMessage({ t: 'offer', from: 'p1', to: 'p2', sid: 's1', sdp: 'v=0...', restart: true }),
    ).toMatchObject({ t: 'offer', restart: true });
    expect(
      parseSignalMessage({ t: 'answer', from: 'p2', to: 'p1', sid: 's1', sdp: 'v=0...', restart: true }),
    ).toMatchObject({ t: 'answer', restart: true });
    expect(
      parseSignalMessage({ t: 'offer', from: 'p1', to: 'p2', sid: 's1', sdp: 'v=0...' }),
    ).not.toHaveProperty('restart', true);
    expect(
      parseSignalMessage({ t: 'offer', from: 'p1', to: 'p2', sid: 's1', sdp: 'v=0...', restart: false }),
    ).not.toHaveProperty('restart', true);
  });

  it('rejects malformed messages', () => {
    expect(parseSignalMessage(null)).toBeNull();
    expect(parseSignalMessage({ t: 'hello', from: '', name: 'x', kind: 'phone' })).toBeNull();
    expect(parseSignalMessage({ t: 'hello', from: 'p1', name: '   ', kind: 'phone' })).toBeNull();
    expect(parseSignalMessage({ t: 'hello', from: 'p1', name: 'x', kind: 'server' })).toBeNull();
    expect(parseSignalMessage({ t: 'offer', from: 'p1', to: 'p2', sid: 's1', sdp: 'x'.repeat(MAX_SDP_LENGTH + 1) })).toBeNull();
    expect(parseSignalMessage({ t: 'offer', from: 'p1', to: '', sid: 's1', sdp: 'x' })).toBeNull();
    expect(parseSignalMessage({ t: 'ice', from: 'p1', to: 'p2', sid: 's1', candidate: { candidate: 'x'.repeat(MAX_CANDIDATE_LENGTH + 1) } })).toBeNull();
    expect(parseSignalMessage({ t: 'ice', from: 'p1', to: 'p2', sid: 's1', candidate: 'nope' })).toBeNull();
    expect(parseSignalMessage({ t: 'unknown', from: 'p1' })).toBeNull();
    expect(parseSignalMessage({ t: 'offer', from: 'p1', to: 'p2', sid: 's1', sdp: 'v=0...', restart: 'yes' })).toBeNull();
    expect(parseSignalMessage({ t: 'answer', from: 'p1', to: 'p2', sid: 's1', sdp: 'v=0...', restart: 1 })).toBeNull();
  });

  it('validates envelopes', () => {
    const msg = { t: 'bye', from: 'p1' };
    expect(parseEnvelope({ v: SIGNAL_VERSION, mid: 'm1', msg })).toEqual({ v: SIGNAL_VERSION, mid: 'm1', msg });
    expect(parseEnvelope({ v: 2, mid: 'm1', msg })).toBeNull();
    expect(parseEnvelope({ v: SIGNAL_VERSION, mid: '', msg })).toBeNull();
    expect(parseEnvelope({ v: SIGNAL_VERSION, mid: 'm1', msg: { t: 'bye' } })).toBeNull();
    expect(parseEnvelope('nope')).toBeNull();
  });
});
