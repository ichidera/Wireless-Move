import { utf8Decode, utf8Encode } from '../core/bytes';
import { randomId } from '../core/ids';
import { openJson, sealJson } from './crypto';
import { MqttConnection, type MqttConnectionState } from './mqtt-connection';
import { parseEnvelope, SIGNAL_VERSION, type SignalEnvelope, type SignalMessage } from './protocol';

export const SIGNAL_TOPIC_PREFIX = 'wireless-move/v1';
const MAX_SEALED_BYTES = 64 * 1024;
const SEEN_LIMIT = 512;

/** Brokers used when VITE_SIGNAL_BROKERS is not set. */
export const DEFAULT_SIGNAL_BROKERS: readonly string[] = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://test.mosquitto.org:8081',
];

export interface TransportStatus {
  online: boolean;
  connected: number;
  connecting: number;
  total: number;
}

export interface RoomTransportOptions {
  brokers: readonly string[];
  roomId: string;
  key: CryptoKey;
  clientId: string;
  onMessage: (message: SignalMessage) => void;
  onStatus: (status: TransportStatus) => void;
}

/**
 * Encrypted publish/subscribe for one room, fanned out over every configured
 * MQTT broker. Identical messages arriving through several brokers are
 * deduplicated so each signaling message is delivered exactly once.
 */
export class RoomTransport {
  readonly topic: string;
  private readonly connections: MqttConnection[] = [];
  private readonly states: MqttConnectionState[];
  private readonly seenPayloads = new Set<string>();
  private started = false;
  private lastStatusKey = '';

  constructor(private readonly opts: RoomTransportOptions) {
    this.topic = `${SIGNAL_TOPIC_PREFIX}/${opts.roomId}/m`;
    this.states = opts.brokers.map(() => 'connecting');
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.opts.brokers.forEach((url, index) => {
      const connection = new MqttConnection(url, {
        clientId: `${this.opts.clientId}-${index}`,
        topics: [this.topic],
        onStateChange: (state) => {
          this.states[index] = state;
          this.emitStatus();
        },
        onPublish: (topic, payload) => {
          void this.handleIncoming(topic, payload);
        },
      });
      this.connections.push(connection);
    });
    for (const connection of this.connections) connection.start();
    this.emitStatus();
  }

  stop(): void {
    this.started = false;
    for (const connection of this.connections) connection.stop();
    this.connections.length = 0;
  }

  isOnline(): boolean {
    return this.started && this.hasConnected();
  }

  /** Seals and publishes a message to every connected broker. */
  async send(message: SignalMessage): Promise<boolean> {
    if (!this.started || !this.hasConnected()) return false;

    const envelope: SignalEnvelope = { v: SIGNAL_VERSION, mid: randomId(8), msg: message };
    let payload: Uint8Array;
    try {
      payload = utf8Encode(await sealJson(this.opts.key, this.opts.roomId, envelope));
    } catch {
      return false;
    }

    // Remember our own ciphertext so the broker echo is ignored.
    const sealed = utf8Decode(payload);
    this.rememberSealed(sealed);

    let sent = false;
    for (const connection of this.connections) {
      if (connection.publish(this.topic, payload)) sent = true;
    }
    return sent;
  }

  private hasConnected(): boolean {
    return this.states.includes('connected');
  }

  private emitStatus(): void {
    const connected = this.states.filter((state) => state === 'connected').length;
    const connecting = this.states.filter((state) => state === 'connecting').length;
    const status: TransportStatus = {
      online: connected > 0,
      connected,
      connecting,
      total: this.states.length,
    };
    const key = `${status.online}|${connected}|${connecting}|${status.total}`;
    if (key === this.lastStatusKey) return;
    this.lastStatusKey = key;
    this.opts.onStatus(status);
  }

  private async handleIncoming(topic: string, payload: Uint8Array): Promise<void> {
    if (!this.started || topic !== this.topic) return;
    if (payload.byteLength === 0 || payload.byteLength > MAX_SEALED_BYTES) return;

    const sealed = utf8Decode(payload);
    if (this.seenPayloads.has(sealed)) return;
    this.rememberSealed(sealed);

    const json = await openJson<unknown>(this.opts.key, this.opts.roomId, sealed);
    if (!json || !this.started) return;
    const envelope = parseEnvelope(json);
    if (!envelope) return;
    this.opts.onMessage(envelope.msg);
  }

  private rememberSealed(sealed: string): void {
    this.seenPayloads.add(sealed);
    // Set preserves insertion order, so the first entries are the oldest.
    while (this.seenPayloads.size > SEEN_LIMIT) {
      const oldest = this.seenPayloads.values().next().value;
      if (oldest === undefined) break;
      this.seenPayloads.delete(oldest);
    }
  }
}
