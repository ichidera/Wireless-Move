import type { BrowserContext, WebSocketRoute } from '@playwright/test';
import { utf8Decode } from '../../src/core/bytes.ts';
import {
  encodePublish,
  MqttType,
  parsePackets,
  parsePublish,
  type MqttPacket,
} from '../../src/signaling/mqtt-packet.ts';

interface BrokerClient {
  route: WebSocketRoute;
  topics: Set<string>;
  inbound: Uint8Array;
}

const CONNACK = Uint8Array.of(MqttType.CONNACK << 4, 0x02, 0x00, 0x00);
const PINGRESP = Uint8Array.of(MqttType.PINGRESP << 4, 0x00);
const GRANTED_QOS_0 = 0x00;

function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  const merged = new Uint8Array(a.length + b.length);
  merged.set(a, 0);
  merged.set(b, a.length);
  return merged;
}

function encodeSuback(packetId: number, granted: number[]): Uint8Array {
  const header = MqttType.SUBACK << 4;
  const remainingLength = 2 + granted.length;
  return Uint8Array.of(header, remainingLength, (packetId >> 8) & 0xff, packetId & 0xff, ...granted);
}

function parseSubscribe(packet: MqttPacket): { packetId: number; topics: string[] } | null {
  if (packet.type !== MqttType.SUBSCRIBE || packet.body.length < 2) return null;
  const body = packet.body;
  const packetId = (body[0]! << 8) | body[1]!;
  const topics: string[] = [];
  let offset = 2;
  while (offset + 2 <= body.length) {
    const length = (body[offset]! << 8) | body[offset + 1]!;
    offset += 2;
    if (offset + length + 1 > body.length) return null;
    topics.push(utf8Decode(body.subarray(offset, offset + length)));
    offset += length + 1; // skip the requested QoS byte
  }
  return { packetId, topics };
}

/**
 * In-memory MQTT 3.1.1 broker for browser tests. It speaks the small subset
 * of the protocol the app uses (CONNECT, SUBSCRIBE, QoS 0 PUBLISH, PING,
 * DISCONNECT) and mirrors publishes to every subscribed client, including the
 * sender, just like a real broker.
 */
export class MockMqttBroker {
  private readonly clients = new Set<BrokerClient>();

  /** Number of routed WebSocket connections that are still open. */
  get clientCount(): number {
    return this.clients.size;
  }

  async routeContext(context: BrowserContext): Promise<void> {
    await context.routeWebSocket(/^wss:\/\//, (route) => this.attach(route));
  }

  private attach(route: WebSocketRoute): void {
    const client: BrokerClient = { route, topics: new Set(), inbound: new Uint8Array(0) };
    this.clients.add(client);
    route.onMessage((message) => this.handleMessage(client, message));
    route.onClose(() => {
      this.clients.delete(client);
    });
  }

  private handleMessage(client: BrokerClient, message: string | Buffer): void {
    if (!this.clients.has(client)) return;
    const chunk = typeof message === 'string' ? Buffer.from(message, 'utf8') : new Uint8Array(message);
    const merged = concatBytes(client.inbound, chunk);
    const { packets, rest } = parsePackets(merged);
    client.inbound = rest;
    for (const packet of packets) this.handlePacket(client, packet);
  }

  private handlePacket(client: BrokerClient, packet: MqttPacket): void {
    switch (packet.type) {
      case MqttType.CONNECT:
        client.route.send(Buffer.from(CONNACK));
        return;
      case MqttType.SUBSCRIBE: {
        const subscription = parseSubscribe(packet);
        if (!subscription) return;
        for (const topic of subscription.topics) client.topics.add(topic);
        const granted = subscription.topics.map(() => GRANTED_QOS_0);
        client.route.send(Buffer.from(encodeSuback(subscription.packetId, granted)));
        return;
      }
      case MqttType.PUBLISH: {
        const published = parsePublish(packet);
        if (!published || published.qos !== 0) return;
        const frame = Buffer.from(encodePublish(published.topic, published.payload));
        for (const peer of [...this.clients]) {
          if (peer.topics.has(published.topic)) peer.route.send(frame);
        }
        return;
      }
      case MqttType.PINGREQ:
        client.route.send(Buffer.from(PINGRESP));
        return;
      case MqttType.DISCONNECT:
        this.clients.delete(client);
        void client.route.close();
        return;
      default:
        return;
    }
  }
}
