import { describe, expect, it } from 'vitest';
import { generateRoomCode, randomId } from '../../../src/core/ids';
import { deriveRoomId, deriveRoomKey, roomSecret } from '../../../src/signaling/crypto';
import { MqttConnection } from '../../../src/signaling/mqtt-connection';
import type { SignalMessage } from '../../../src/signaling/protocol';
import { RoomTransport, type TransportStatus } from '../../../src/signaling/signal-transport';

/**
 * Opt-in integration test that talks to real public brokers.
 * Run with: LIVE_MQTT=1 npx vitest run tests/unit/signaling/mqtt-live.test.ts
 */
const liveDescribe = process.env.LIVE_MQTT ? describe : describe.skip;
const BROKERS =
  process.env.LIVE_BROKERS?.split(',').filter(Boolean) ?? [
    'wss://broker.emqx.io:8084/mqtt',
    'wss://broker.hivemq.com:8884/mqtt',
  ];

function waitFor(check: () => boolean, timeoutMs = 12_000, stepMs = 25): Promise<void> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const timer = setInterval(() => {
      if (check()) {
        clearInterval(timer);
        resolve();
      } else if (Date.now() - started > timeoutMs) {
        clearInterval(timer);
        reject(new Error('Timed out waiting for condition'));
      }
    }, stepMs);
  });
}

liveDescribe('live MQTT connection', () => {
  it('connects, subscribes and receives a publish from itself on a real broker', async () => {
    const topic = `wireless-move-test/${randomId(6)}`;
    const received: string[] = [];
    let state = 'connecting';
    const conn = new MqttConnection(BROKERS[0], {
      clientId: `wm-test-${randomId(4)}`,
      topics: [topic],
      onStateChange: (next) => {
        state = next;
      },
      onPublish: (t, payload) => {
        if (t === topic) received.push(new TextDecoder().decode(payload));
      },
    });
    conn.start();
    try {
      await waitFor(() => state === 'connected');
      expect(conn.publish(topic, new TextEncoder().encode('ping-from-test'))).toBe(true);
      await waitFor(() => received.length > 0);
      expect(received[0]).toBe('ping-from-test');
    } finally {
      conn.stop();
    }
  }, 20_000);

  it('exchanges encrypted signaling between two RoomTransports, deduplicated across brokers', async () => {
    const secret = roomSecret(generateRoomCode());
    const roomId = await deriveRoomId(secret);
    const key = await deriveRoomKey(secret);
    const receivedA: SignalMessage[] = [];
    const receivedB: SignalMessage[] = [];
    const statusA: TransportStatus = { online: false, connected: 0, connecting: BROKERS.length, total: BROKERS.length };
    const statusB: TransportStatus = { online: false, connected: 0, connecting: BROKERS.length, total: BROKERS.length };

    const make = (clientId: string, sink: SignalMessage[], status: { value: TransportStatus }) =>
      new RoomTransport({
        brokers: BROKERS,
        roomId,
        key,
        clientId,
        onMessage: (message) => sink.push(message),
        onStatus: (next) => {
          status.value = next;
        },
      });

    const holderA = { value: statusA };
    const holderB = { value: statusB };
    const a = make(`wm-a-${randomId(4)}`, receivedA, holderA);
    const b = make(`wm-b-${randomId(4)}`, receivedB, holderB);
    a.start();
    b.start();
    try {
      await waitFor(
        () =>
          holderA.value.connected === holderA.value.total && holderB.value.connected === holderB.value.total,
        20_000,
      );
      const hello: SignalMessage = { t: 'hello', from: 'peer-a', name: 'Laptop', kind: 'computer' };
      expect(await a.send(hello)).toBe(true);
      await waitFor(() => receivedB.length >= 1);
      // Give duplicate echoes from the other brokers a chance to arrive.
      await new Promise((resolve) => setTimeout(resolve, 700));
      expect(receivedB).toEqual([hello]);
      // The sender's own publish is ignored.
      expect(receivedA).toEqual([]);
    } finally {
      a.stop();
      b.stop();
    }
  }, 30_000);
});
