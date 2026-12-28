import { utf8Decode, utf8Encode } from '../core/bytes';

/**
 * Small, dependency-free MQTT 3.1.1 packet codec. Only what the signaling
 * layer needs: connect with clean session, subscribe at QoS 0, publish at
 * QoS 0, receive publishes, keepalive pings and disconnect.
 */

const MQTT_PROTOCOL_NAME = 'MQTT';
const MQTT_PROTOCOL_LEVEL = 4;
const CLEAN_SESSION_FLAGS = 0x02;
const MAX_REMAINING_LENGTH_BYTES = 4;
const MAX_PACKET_ID = 0xffff;

export const MqttType = {
  CONNECT: 1,
  CONNACK: 2,
  PUBLISH: 3,
  SUBSCRIBE: 8,
  SUBACK: 9,
  PINGREQ: 12,
  PINGRESP: 13,
  DISCONNECT: 14,
} as const;

export interface MqttPacket {
  type: number;
  flags: number;
  body: Uint8Array;
}

export class MqttCodecError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MqttCodecError';
  }
}

class Writer {
  private readonly bytes: number[] = [];

  u8(value: number): this {
    this.bytes.push(value & 0xff);
    return this;
  }

  u16(value: number): this {
    this.bytes.push((value >> 8) & 0xff, value & 0xff);
    return this;
  }

  raw(data: Uint8Array): this {
    for (const byte of data) this.bytes.push(byte);
    return this;
  }

  utf8(text: string): this {
    const data = utf8Encode(text);
    return this.u16(data.length).raw(data);
  }

  toUint8Array(): Uint8Array {
    return Uint8Array.from(this.bytes);
  }
}

export function encodeRemainingLength(length: number): Uint8Array {
  if (!Number.isInteger(length) || length < 0) throw new RangeError('Invalid remaining length');
  const out: number[] = [];
  let remaining = length;
  do {
    let digit = remaining % 128;
    remaining = Math.floor(remaining / 128);
    if (remaining > 0) digit |= 0x80;
    out.push(digit);
  } while (remaining > 0);
  return Uint8Array.from(out);
}

export type RemainingLengthResult =
  | { ok: true; length: number; bytes: number }
  | { ok: false; reason: 'incomplete' | 'malformed' };

export function decodeRemainingLength(buffer: Uint8Array, offset = 0): RemainingLengthResult {
  let value = 0;
  let multiplier = 1;
  for (let index = 0; index < MAX_REMAINING_LENGTH_BYTES; index += 1) {
    const position = offset + index;
    if (position >= buffer.length) return { ok: false, reason: 'incomplete' };
    const digit = buffer[position];
    value += (digit & 0x7f) * multiplier;
    if ((digit & 0x80) === 0) return { ok: true, length: value, bytes: index + 1 };
    multiplier *= 128;
  }
  return { ok: false, reason: 'malformed' };
}

function frame(headerByte: number, body: Uint8Array): Uint8Array {
  const length = encodeRemainingLength(body.length);
  const out = new Uint8Array(1 + length.length + body.length);
  out[0] = headerByte;
  out.set(length, 1);
  out.set(body, 1 + length.length);
  return out;
}

export function encodeConnect(clientId: string, keepAliveSec: number): Uint8Array {
  const body = new Writer()
    .utf8(MQTT_PROTOCOL_NAME)
    .u8(MQTT_PROTOCOL_LEVEL)
    .u8(CLEAN_SESSION_FLAGS)
    .u16(keepAliveSec)
    .utf8(clientId)
    .toUint8Array();
  return frame(MqttType.CONNECT << 4, body);
}

export function encodeSubscribe(packetId: number, topics: string[]): Uint8Array {
  if (topics.length === 0) throw new RangeError('At least one topic is required');
  if (packetId < 1 || packetId > MAX_PACKET_ID) throw new RangeError('Invalid packet id');
  const writer = new Writer().u16(packetId);
  for (const topic of topics) writer.utf8(topic).u8(0); // requested QoS 0
  return frame(0x80 | 0x02, writer.toUint8Array());
}

export function encodePublish(topic: string, payload: Uint8Array): Uint8Array {
  const body = new Writer().utf8(topic).raw(payload).toUint8Array();
  return frame(MqttType.PUBLISH << 4, body);
}

export function encodePingreq(): Uint8Array {
  return Uint8Array.of(0xc0, 0x00);
}

export function encodeDisconnect(): Uint8Array {
  return Uint8Array.of(0xe0, 0x00);
}

function readUtf8(body: Uint8Array, offset: number): { text: string; next: number } | null {
  if (offset + 2 > body.length) return null;
  const length = (body[offset] << 8) | body[offset + 1];
  const start = offset + 2;
  const end = start + length;
  if (end > body.length) return null;
  return { text: utf8Decode(body.subarray(start, end)), next: end };
}

/**
 * Splits a byte stream into complete MQTT packets. Returns whatever packets
 * are complete plus the unconsumed tail; throws MqttCodecError if the stream
 * is structurally invalid.
 */
export function parsePackets(buffer: Uint8Array): { packets: MqttPacket[]; rest: Uint8Array } {
  const packets: MqttPacket[] = [];
  let offset = 0;
  while (offset < buffer.length) {
    const remaining = decodeRemainingLength(buffer, offset + 1);
    if (!remaining.ok) {
      if (remaining.reason === 'malformed') throw new MqttCodecError('Malformed remaining length');
      break;
    }
    const bodyStart = offset + 1 + remaining.bytes;
    const packetEnd = bodyStart + remaining.length;
    if (packetEnd > buffer.length) break;
    const header = buffer[offset];
    packets.push({
      type: header >> 4,
      flags: header & 0x0f,
      body: buffer.slice(bodyStart, packetEnd),
    });
    offset = packetEnd;
  }
  return { packets, rest: buffer.slice(offset) };
}

export function parseConnack(packet: MqttPacket): number | null {
  if (packet.type !== MqttType.CONNACK || packet.body.length < 2) return null;
  return packet.body[1];
}

export function parseSuback(packet: MqttPacket): number | null {
  if (packet.type !== MqttType.SUBACK || packet.body.length < 2) return null;
  return (packet.body[0] << 8) | packet.body[1];
}

export interface ParsedPublish {
  topic: string;
  payload: Uint8Array;
  qos: number;
}

export function parsePublish(packet: MqttPacket): ParsedPublish | null {
  if (packet.type !== MqttType.PUBLISH) return null;
  const topic = readUtf8(packet.body, 0);
  if (!topic) return null;
  const qos = (packet.flags >> 1) & 0x03;
  let payloadStart = topic.next;
  if (qos > 0) {
    if (payloadStart + 2 > packet.body.length) return null;
    payloadStart += 2; // packet identifier precedes the payload for QoS 1/2
  }
  return { topic: topic.text, payload: packet.body.slice(payloadStart), qos };
}
