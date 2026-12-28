import { describe, expect, it } from 'vitest';
import {
  generateRoomCode,
  normalizeRoomCode,
  randomId,
  readRoomCodeFromHash,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
} from '../../../src/core/ids';

describe('ids', () => {
  it('generates hex ids of the requested byte length', () => {
    const id = randomId(8);
    expect(id).toMatch(/^[0-9a-f]{16}$/);
    expect(randomId(3)).toMatch(/^[0-9a-f]{6}$/);
    expect(randomId()).not.toBe(randomId());
  });

  it('generates room codes from the unambiguous alphabet', () => {
    for (let i = 0; i < 50; i += 1) {
      const code = generateRoomCode();
      expect(code).toHaveLength(ROOM_CODE_LENGTH);
      for (const char of code) expect(ROOM_CODE_ALPHABET).toContain(char);
      expect(code).not.toMatch(/[ILO01]/);
    }
  });

  it('normalizes typed room codes', () => {
    expect(normalizeRoomCode('k7q-2m9')).toBe('K7Q2M9');
    expect(normalizeRoomCode('  K7Q 2M9 ')).toBe('K7Q2M9');
    expect(normalizeRoomCode('K7Q.2M9')).toBe('K7Q2M9');
  });

  it('rejects codes with ambiguous characters or wrong length', () => {
    expect(normalizeRoomCode('K7Q2M')).toBeNull();
    expect(normalizeRoomCode('K7Q2M99')).toBeNull();
    expect(normalizeRoomCode('K7Q2M0')).toBeNull(); // zero is not in the alphabet
    expect(normalizeRoomCode('K7Q2MI')).toBeNull();
    expect(normalizeRoomCode('')).toBeNull();
  });

  it('reads room codes from URL hashes', () => {
    expect(readRoomCodeFromHash('#room=k7q-2m9')).toBe('K7Q2M9');
    expect(readRoomCodeFromHash('#foo=1&room=K7Q2M9')).toBe('K7Q2M9');
    expect(readRoomCodeFromHash('#room=nope')).toBeNull();
    expect(readRoomCodeFromHash('')).toBeNull();
  });
});
