import { utf8Encode } from '../core/bytes';
import {
  encodeConnect,
  encodeDisconnect,
  encodePingreq,
  encodePublish,
  encodeSubscribe,
  MqttCodecError,
  MqttType,
  parseConnack,
  parsePackets,
  parsePublish,
  parseSuback,
  type MqttPacket,
} from './mqtt-packet';

export type MqttConnectionState = 'connecting' | 'connected' | 'offline';

export interface MqttConnectionOptions {
  clientId: string;
  topics: string[];
  keepAliveSec?: number;
  onStateChange?: (state: MqttConnectionState) => void;
  onPublish?: (topic: string, payload: Uint8Array) => void;
}

const DEFAULT_KEEP_ALIVE_SEC = 30;
const CONNECT_TIMEOUT_MS = 8_000;
const PONG_TIMEOUT_MS = 8_000;
const RECONNECT_BASE_MS = 1_000;
const RECONNECT_MAX_MS = 30_000;
const MAX_BACKOFF_STEPS = 6;
const JITTER_MAX_MS = 500;
const MAX_PACKET_ID = 0xffff;

/**
 * One MQTT-over-WebSocket connection with automatic reconnection. Subscribes
 * to its topics once per connection; publishes at QoS 0 (fire and forget, which
 * is all presence heartbeats and WebRTC signaling need).
 */
export class MqttConnection {
  private ws: WebSocket | null = null;
  private state: MqttConnectionState = 'connecting';
  private inbound: Uint8Array = new Uint8Array(0);
  private nextPacketId = 1;
  private subscribePacketId = 0;
  private reconnectAttempt = 0;
  private stopped = true;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private pongTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly url: string,
    private readonly opts: MqttConnectionOptions,
  ) {}

  get currentState(): MqttConnectionState {
    return this.state;
  }

  get endpoint(): string {
    return this.url;
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.reconnectAttempt = 0;
    this.open();
  }

  stop(): void {
    this.stopped = true;
    this.clearTimers();
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      this.detach(ws);
      try {
        if (ws.readyState === WebSocket.OPEN) ws.send(encodeDisconnect());
      } catch {
        // The socket is already going away.
      }
      try {
        ws.close();
      } catch {
        // Ignore close failures on a dead socket.
      }
    }
    this.setState('offline');
  }

  publish(topic: string, payload: Uint8Array): boolean {
    const ws = this.ws;
    if (this.state !== 'connected' || !ws || ws.readyState !== WebSocket.OPEN) return false;
    try {
      ws.send(encodePublish(topic, payload));
      return true;
    } catch {
      return false;
    }
  }

  private open(): void {
    if (this.stopped) return;
    this.clearTimers();
    this.inbound = new Uint8Array(0);
    this.setState('connecting');

    let ws: WebSocket;
    try {
      ws = new WebSocket(this.url, 'mqtt');
    } catch {
      this.scheduleReconnect();
      return;
    }
    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    this.connectTimer = setTimeout(() => this.dropSocket(ws), CONNECT_TIMEOUT_MS);

    ws.onopen = () => {
      if (this.ws !== ws) return;
      ws.send(encodeConnect(this.opts.clientId, this.opts.keepAliveSec ?? DEFAULT_KEEP_ALIVE_SEC));
    };
    ws.onmessage = (event) => {
      if (this.ws === ws) this.handleData(event.data);
    };
    ws.onerror = () => this.dropSocket(ws);
    ws.onclose = () => this.dropSocket(ws);
  }

  private detach(ws: WebSocket): void {
    ws.onopen = null;
    ws.onmessage = null;
    ws.onclose = null;
    ws.onerror = null;
  }

  private dropSocket(ws: WebSocket): void {
    if (this.ws !== ws) return;
    this.ws = null;
    this.detach(ws);
    try {
      ws.close();
    } catch {
      // Already closed.
    }
    this.clearTimers();
    this.setState('offline');
    if (!this.stopped) this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (this.stopped) return;
    const backoff = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** this.reconnectAttempt);
    const delay = backoff + Math.floor(Math.random() * JITTER_MAX_MS);
    this.reconnectAttempt = Math.min(this.reconnectAttempt + 1, MAX_BACKOFF_STEPS);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.open();
    }, delay);
  }

  private clearTimers(): void {
    if (this.connectTimer) clearTimeout(this.connectTimer);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.pongTimer) clearTimeout(this.pongTimer);
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.connectTimer = null;
    this.reconnectTimer = null;
    this.pongTimer = null;
    this.pingTimer = null;
  }

  private setState(next: MqttConnectionState): void {
    if (this.state === next) return;
    this.state = next;
    this.opts.onStateChange?.(next);
  }

  private handleData(data: unknown): void {
    if (data instanceof ArrayBuffer) {
      this.ingest(new Uint8Array(data));
    } else if (ArrayBuffer.isView(data)) {
      this.ingest(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    } else if (typeof data === 'string') {
      this.ingest(utf8Encode(data));
    } else if (typeof Blob !== 'undefined' && data instanceof Blob) {
      void data.arrayBuffer().then((buffer) => {
        if (this.ws) this.ingest(new Uint8Array(buffer));
      });
    }
  }

  private ingest(chunk: Uint8Array): void {
    const merged = new Uint8Array(this.inbound.length + chunk.length);
    merged.set(this.inbound, 0);
    merged.set(chunk, this.inbound.length);
    try {
      const { packets, rest } = parsePackets(merged);
      this.inbound = rest;
      for (const packet of packets) {
        if (!this.handlePacket(packet)) return;
      }
    } catch (error) {
      if (error instanceof MqttCodecError) {
        const ws = this.ws;
        if (ws) this.dropSocket(ws);
        return;
      }
      throw error;
    }
  }

  /** Returns false when the connection was dropped while handling the packet. */
  private handlePacket(packet: MqttPacket): boolean {
    const ws = this.ws;
    if (!ws) return false;

    switch (packet.type) {
      case MqttType.CONNACK: {
        const code = parseConnack(packet);
        if (code !== 0) {
          this.dropSocket(ws);
          return false;
        }
        this.subscribePacketId = this.nextPacketId;
        this.nextPacketId = this.nextPacketId >= MAX_PACKET_ID ? 1 : this.nextPacketId + 1;
        ws.send(encodeSubscribe(this.subscribePacketId, this.opts.topics));
        return true;
      }
      case MqttType.SUBACK: {
        if (parseSuback(packet) !== this.subscribePacketId) return true;
        if (this.connectTimer) clearTimeout(this.connectTimer);
        this.connectTimer = null;
        this.reconnectAttempt = 0;
        this.setState('connected');
        this.startHeartbeat();
        return true;
      }
      case MqttType.PUBLISH: {
        const published = parsePublish(packet);
        if (published && published.qos === 0) {
          this.opts.onPublish?.(published.topic, published.payload);
        }
        return true;
      }
      case MqttType.PINGRESP: {
        if (this.pongTimer) clearTimeout(this.pongTimer);
        this.pongTimer = null;
        return true;
      }
      default:
        return true;
    }
  }

  private startHeartbeat(): void {
    const keepAliveMs = (this.opts.keepAliveSec ?? DEFAULT_KEEP_ALIVE_SEC) * 1000;
    const pingEveryMs = Math.max(5_000, Math.floor(keepAliveMs / 2));
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = setInterval(() => {
      const ws = this.ws;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      try {
        ws.send(encodePingreq());
      } catch {
        this.dropSocket(ws);
        return;
      }
      if (this.pongTimer) clearTimeout(this.pongTimer);
      this.pongTimer = setTimeout(() => this.dropSocket(ws), PONG_TIMEOUT_MS);
    }, pingEveryMs);
  }
}
