import { describe, expect, it } from 'vitest';
import {
  AUTH_MESSAGE_TYPE,
  AUTH_PROTOCOL_VERSION,
  authenticateChannel,
  buildAuthTranscript,
} from '../../../src/trust/channel-auth';
import { createDeviceIdentityRecord, identityFromRecord } from '../../../src/trust/identity';

type Listener = (event: unknown) => void;

class FakeChannel {
  readyState: RTCDataChannelState = 'open';
  peer: FakeChannel | null = null;
  readonly sent: string[] = [];
  readonly listeners = new Map<string, Set<Listener>>();

  addEventListener(type: string, listener: Listener): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: Listener): void {
    const set = this.listeners.get(type);
    if (!set) return;
    set.delete(listener);
    if (set.size === 0) this.listeners.delete(type);
  }

  send(data: string): void {
    this.sent.push(data);
    const target = this.peer;
    if (!target || target.readyState !== 'open') return;
    const copy = String(data);
    queueMicrotask(() => {
      if (target.readyState === 'open') target.dispatch('message', { data: copy });
    });
  }

  close(): void {
    if (this.readyState === 'closed') return;
    this.readyState = 'closed';
    this.dispatch('close', {});
  }

  dispatch(type: string, event: unknown): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event);
  }
}

function pair(): { a: FakeChannel; b: FakeChannel } {
  const a = new FakeChannel();
  const b = new FakeChannel();
  a.peer = b;
  b.peer = a;
  return { a, b };
}

function asChannel(channel: FakeChannel): RTCDataChannel {
  return channel as unknown as RTCDataChannel;
}

describe('channel authentication', () => {
  it('builds the same sorted transcript on both devices', () => {
    const alice = { id: 'peer-a', publicKey: 'key-a', nonce: 'nonce-a', name: 'Desk' };
    const bob = { id: 'peer-b', publicKey: 'key-b', nonce: 'nonce-b', name: 'Phone' };
    const fromAlice = buildAuthTranscript(alice, bob);
    const fromBob = buildAuthTranscript(bob, alice);
    expect(fromAlice).toBe(fromBob);
    expect(JSON.parse(fromAlice)).toMatchObject({
      v: AUTH_PROTOCOL_VERSION,
      peers: [
        { id: 'peer-a', publicKey: 'key-a', nonce: 'nonce-a', name: 'Desk' },
        { id: 'peer-b', publicKey: 'key-b', nonce: 'nonce-b', name: 'Phone' },
      ],
    });
  });

  it('verifies both sides over a pair of channels', async () => {
    const aliceRecord = await createDeviceIdentityRecord();
    const bobRecord = await createDeviceIdentityRecord();
    const { a, b } = pair();

    const [alice, bob] = await Promise.all([
      authenticateChannel({
        channel: asChannel(a),
        localPeerId: 'peer-a',
        remotePeerId: 'peer-b',
        identity: identityFromRecord(aliceRecord),
        deviceName: 'Desk',
      }),
      authenticateChannel({
        channel: asChannel(b),
        localPeerId: 'peer-b',
        remotePeerId: 'peer-a',
        identity: identityFromRecord(bobRecord),
        deviceName: 'Phone',
      }),
    ]);

    expect(alice).toEqual({
      identityId: bobRecord.identityId,
      publicKey: bobRecord.publicKey,
      name: 'Phone',
    });
    expect(bob).toEqual({
      identityId: aliceRecord.identityId,
      publicKey: aliceRecord.publicKey,
      name: 'Desk',
    });
    expect(a.sent.some((line) => JSON.parse(line).step === 'proof')).toBe(true);
    expect(b.sent.some((line) => JSON.parse(line).step === 'hello')).toBe(true);
    expect(a.listeners.size).toBe(0);
    expect(b.listeners.size).toBe(0);
  });

  it('rejects a tampered identity proof and closes without accepting it', async () => {
    const aliceRecord = await createDeviceIdentityRecord();
    const bobRecord = await createDeviceIdentityRecord();
    const { a, b } = pair();
    const originalSend = b.send.bind(b);
    b.send = (data: string) => {
      const parsed = JSON.parse(data) as Record<string, unknown>;
      if (parsed.step === 'proof') parsed.signature = 'A'.repeat(86);
      originalSend(JSON.stringify(parsed));
    };

    const aliceAuth = authenticateChannel({
      channel: asChannel(a),
      localPeerId: 'peer-a',
      remotePeerId: 'peer-b',
      identity: identityFromRecord(aliceRecord),
      deviceName: 'Desk',
    });
    const bobAuth = authenticateChannel({
      channel: asChannel(b),
      localPeerId: 'peer-b',
      remotePeerId: 'peer-a',
      identity: identityFromRecord(bobRecord),
      deviceName: 'Phone',
    });
    const [aliceResult] = await Promise.allSettled([aliceAuth, bobAuth]);
    expect(aliceResult.status).toBe('rejected');
    if (aliceResult.status === 'rejected') {
      expect(String(aliceResult.reason)).toContain('identity proof was not valid');
    }
    a.close();
    b.close();
  });

  it('rejects an identity that changes mid-handshake', async () => {
    const aliceRecord = await createDeviceIdentityRecord();
    const { a, b } = pair();

    const aliceAuth = authenticateChannel({
      channel: asChannel(a),
      localPeerId: 'peer-a',
      remotePeerId: 'peer-b',
      identity: identityFromRecord(aliceRecord),
      deviceName: 'Desk',
      timeoutMs: 1_000,
    });
    // Send two different hellos before Alice can finish the first one.
    const sendHello = (nonce: string) =>
      a.dispatch('message', {
        data: JSON.stringify({
          t: AUTH_MESSAGE_TYPE,
          v: AUTH_PROTOCOL_VERSION,
          step: 'hello',
          publicKey: aliceRecord.publicKey,
          nonce,
          name: 'Phone',
        }),
      });
    sendHello('A'.repeat(43));
    // Wait until Alice has accepted the first hello (it answers with its proof).
    await new Promise<void>((resolve, reject) => {
      const started = Date.now();
      const check = () => {
        if (a.sent.some((line) => JSON.parse(line).step === 'proof')) {
          resolve();
          return;
        }
        if (Date.now() - started > 1_000) {
          reject(new Error('Timed out waiting for the first hello to be processed'));
          return;
        }
        setTimeout(check, 2);
      };
      check();
    });
    sendHello('B'.repeat(43));
    await expect(aliceAuth).rejects.toThrow('changed its identity mid-handshake');
    a.close();
    b.close();
  });

  it('buffers a proof that arrives before the hello digest finishes', async () => {
    const record = await createDeviceIdentityRecord();
    const { a } = pair();
    const auth = authenticateChannel({
      channel: asChannel(a),
      localPeerId: 'peer-a',
      remotePeerId: 'peer-b',
      identity: identityFromRecord(record),
      deviceName: 'Desk',
      timeoutMs: 1_000,
    });
    a.dispatch('message', {
      data: JSON.stringify({
        t: AUTH_MESSAGE_TYPE,
        v: AUTH_PROTOCOL_VERSION,
        step: 'hello',
        publicKey: record.publicKey,
        nonce: 'C'.repeat(43),
        name: 'Phone',
      }),
    });
    a.dispatch('message', {
      data: JSON.stringify({
        t: AUTH_MESSAGE_TYPE,
        v: AUTH_PROTOCOL_VERSION,
        step: 'proof',
        signature: 'A'.repeat(86),
      }),
    });
    await expect(auth).rejects.toThrow('identity proof was not valid');
    expect(a.sent.some((line) => JSON.parse(line).step === 'proof')).toBe(true);
  });

  it('rejects malformed messages and times out when the other device is silent', async () => {
    const record = await createDeviceIdentityRecord();
    const silent = pair();
    silent.b.readyState = 'closed';

    const auth = authenticateChannel({
      channel: asChannel(silent.a),
      localPeerId: 'peer-a',
      remotePeerId: 'peer-b',
      identity: identityFromRecord(record),
      deviceName: 'Desk',
      timeoutMs: 60,
    });
    await expect(auth).rejects.toThrow('Timed out while verifying');
    expect(silent.a.sent.length).toBeGreaterThan(0);
    expect(silent.a.listeners.size).toBe(0);

    const garbage = pair();
    const garbageAuth = authenticateChannel({
      channel: asChannel(garbage.a),
      localPeerId: 'peer-a',
      remotePeerId: 'peer-b',
      identity: identityFromRecord(record),
      deviceName: 'Desk',
    });
    garbage.a.dispatch('message', { data: 'not json' });
    await expect(garbageAuth).rejects.toThrow('Unexpected message during device verification');
  });

  it('fails immediately when the channel is already closed', async () => {
    const record = await createDeviceIdentityRecord();
    const { a } = pair();
    a.readyState = 'closed';
    await expect(
      authenticateChannel({
        channel: asChannel(a),
        localPeerId: 'peer-a',
        remotePeerId: 'peer-b',
        identity: identityFromRecord(record),
        deviceName: 'Desk',
      }),
    ).rejects.toThrow('Connection closed before the device was verified');
  });
});
