import { describe, expect, it } from 'vitest';
import { utf8Decode, utf8Encode } from '../../../src/core/bytes';
import {
  decodeRemainingLength,
  encodeConnect,
  encodeDisconnect,
  encodePingreq,
  encodePublish,
  encodeRemainingLength,
  encodeSubscribe,
  MqttCodecError,
  MqttType,
  parseConnack,
  parsePackets,
  parsePublish,
  parseSuback,
  type MqttPacket,
} from '../../../src/signaling/mqtt-packet';

function fakePacket(type: number, body: Uint8Array, flags = 0): MqttPacket {
  return { type, flags, body };
}

describe('MQTT remaining length', () => {
  it.each([
    [0, [0x00]],
    [127, [0x7f]],
    [128, [0x80, 0x01]],
    [16_383, [0xff, 0x7f]],
    [16_384, [0x80, 0x80, 0x01]],
    [2_097_151, [0xff, 0xff, 0x7f]],
    [268_435_455, [0xff, 0xff, 0xff, 0x7f]],
  ])('encodes and decodes %i', (value, bytes) => {
    const encoded = encodeRemainingLength(value);
    expect(Array.from(encoded)).toEqual(bytes);
    expect(decodeRemainingLength(encoded)).toEqual({ ok: true, length: value, bytes: bytes.length });
  });

  it('distinguishes incomplete and malformed lengths', () => {
    expect(decodeRemainingLength(Uint8Array.of(0x80))).toEqual({ ok: false, reason: 'incomplete' });
    expect(decodeRemainingLength(Uint8Array.of(0x80, 0x80, 0x80, 0x80, 0x01))).toEqual({ ok: false, reason: 'malformed' });
  });
});

describe('MQTT packet encoding', () => {
  it('encodes CONNECT with protocol name, level, clean session and client id', () => {
    const packet = encodeConnect('wm-1', 30);
    // fixed header: type 1, flags 0; remaining length; body
    expect(packet[0]).toBe(0x10);
    const body = packet.subarray(2);
    expect(Array.from(body.subarray(0, 7))).toEqual([0x00, 0x04, 0x4d, 0x51, 0x54, 0x54, 0x04]);
    expect(body[7]).toBe(0x02); // clean session
    expect((body[8] << 8) | body[9]).toBe(30);
    expect(Array.from(body.subarray(10, 12))).toEqual([0x00, 0x04]);
    expect(utf8Decode(body.subarray(12))).toBe('wm-1');
  });

  it('encodes SUBSCRIBE for several topics at QoS 0', () => {
    const packet = encodeSubscribe(7, ['a/b', 'c']);
    expect(packet[0]).toBe(0x82);
    const { packets } = parsePackets(packet);
    expect(packets).toHaveLength(1);
    expect(packets[0].type).toBe(MqttType.SUBSCRIBE);
    expect(packets[0].flags).toBe(0x02);
    expect(Array.from(packets[0].body.subarray(0, 2))).toEqual([0x00, 0x07]);
  });

  it('round-trips PUBLISH packets through the parser', () => {
    const payload = utf8Encode('hello signaling');
    const encoded = encodePublish('wireless-move/v1/room/m', payload);
    const { packets } = parsePackets(encoded);
    expect(packets).toHaveLength(1);
    const parsed = parsePublish(packets[0]);
    expect(parsed?.topic).toBe('wireless-move/v1/room/m');
    expect(utf8Decode(parsed!.payload)).toBe('hello signaling');
    expect(parsed?.qos).toBe(0);
  });

  it('parses a QoS 1 publish by skipping the packet id', () => {
    const topic = 't/x';
    const topicBytes = utf8Encode(topic);
    const body = Uint8Array.from([
      (topicBytes.length >> 8) & 0xff,
      topicBytes.length & 0xff,
      ...topicBytes,
      0x00,
      0x05,
      ...utf8Encode('data'),
    ]);
    const parsed = parsePublish(fakePacket(MqttType.PUBLISH, body, 0x02));
    expect(parsed?.topic).toBe('t/x');
    expect(utf8Decode(parsed!.payload)).toBe('data');
    expect(parsed?.qos).toBe(1);
  });

  it('encodes control packets', () => {
    expect(Array.from(encodePingreq())).toEqual([0xc0, 0x00]);
    expect(Array.from(encodeDisconnect())).toEqual([0xe0, 0x00]);
  });
});

describe('MQTT stream parsing', () => {
  it('parses several packets and keeps an incomplete tail', () => {
    const publish = encodePublish('a', utf8Encode('one'));
    const ping = encodePingreq();
    const partial = encodePublish('b', utf8Encode('two')).subarray(0, 4);
    const stream = Uint8Array.from([...publish, ...ping, ...partial]);

    const first = parsePackets(stream);
    expect(first.packets.map((packet) => packet.type)).toEqual([MqttType.PUBLISH, MqttType.PINGREQ]);
    expect(Array.from(first.rest)).toEqual(Array.from(partial));

    const next = parsePackets(Uint8Array.from([...first.rest, ...encodePublish('b', utf8Encode('two')).subarray(4)]));
    expect(next.packets).toHaveLength(1);
    expect(utf8Decode(parsePublish(next.packets[0])!.payload)).toBe('two');
    expect(next.rest).toHaveLength(0);
  });

  it('throws on malformed remaining length', () => {
    expect(() => parsePackets(Uint8Array.of(0x30, 0x80, 0x80, 0x80, 0x80, 0x01))).toThrow(MqttCodecError);
  });

  it('parses CONNACK and SUBACK', () => {
    expect(parseConnack(fakePacket(MqttType.CONNACK, Uint8Array.of(0x00, 0x00)))).toBe(0);
    expect(parseConnack(fakePacket(MqttType.CONNACK, Uint8Array.of(0x00, 0x05)))).toBe(5);
    expect(parseConnack(fakePacket(MqttType.PUBLISH, Uint8Array.of(0x00, 0x00)))).toBeNull();
    expect(parseSuback(fakePacket(MqttType.SUBACK, Uint8Array.of(0x00, 0x07, 0x00)))).toBe(7);
    expect(parseSuback(fakePacket(MqttType.SUBACK, Uint8Array.of(0x00)))).toBeNull();
  });

  it('rejects truncated publish bodies', () => {
    expect(parsePublish(fakePacket(MqttType.PUBLISH, Uint8Array.of(0x00, 0x05, 0x61)))).toBeNull();
  });
});
