import { describe, expect, it } from 'vitest';
import {
  deriveRoomId,
  deriveRoomKey,
  nearbySecret,
  openJson,
  roomSecret,
  sealJson,
} from '../../../src/signaling/crypto';

describe('room cryptography', () => {
  it('derives stable, distinct room ids and keys', async () => {
    const a = nearbySecret('203.0.113.7');
    const b = roomSecret('K7Q2M9');
    expect(await deriveRoomId(a)).toBe(await deriveRoomId(nearbySecret('203.0.113.7')));
    expect(await deriveRoomId(a)).not.toBe(await deriveRoomId(b));
    expect(await deriveRoomId(b)).toHaveLength(16);
    expect(await deriveRoomId(b)).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it('seals and opens JSON for the same room', async () => {
    const secret = roomSecret('K7Q2M9');
    const roomId = await deriveRoomId(secret);
    const key = await deriveRoomKey(secret);
    const payload = { v: 1, mid: 'abc', msg: { t: 'hello', from: 'p1', name: 'Laptop', kind: 'computer' } };

    const sealed = await sealJson(key, roomId, payload);
    expect(sealed).not.toContain('Laptop');
    expect(await openJson(key, roomId, sealed)).toEqual(payload);
    // A fresh seal uses a fresh nonce.
    expect(await sealJson(key, roomId, payload)).not.toBe(sealed);
  });

  it('rejects tampered payloads, wrong rooms and wrong keys', async () => {
    const key = await deriveRoomKey(roomSecret('K7Q2M9'));
    const roomId = await deriveRoomId(roomSecret('K7Q2M9'));
    const otherKey = await deriveRoomKey(roomSecret('ABCDEF'));
    const otherRoomId = await deriveRoomId(roomSecret('ABCDEF'));
    const sealed = await sealJson(key, roomId, { hello: 'world' });

    expect(await openJson(otherKey, roomId, sealed)).toBeNull();
    expect(await openJson(key, otherRoomId, sealed)).toBeNull();

    const box = JSON.parse(sealed) as { n: string; c: string };
    const tampered = JSON.stringify({ n: box.n, c: `A${box.c.slice(1)}` });
    expect(await openJson(key, roomId, tampered)).toBeNull();
    expect(await openJson(key, roomId, 'not json')).toBeNull();
    expect(await openJson(key, roomId, JSON.stringify({ n: 1 }))).toBeNull();
  });
});
