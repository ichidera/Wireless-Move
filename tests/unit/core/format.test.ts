import { describe, expect, it } from 'vitest';
import {
  formatBytes,
  formatCount,
  formatDuration,
  formatSpeed,
  safeDownloadName,
} from '../../../src/core/format';

describe('format', () => {
  it('formats byte sizes with sensible units', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(-5)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(2048)).toBe('2 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5 MB');
    expect(formatBytes(1.25 * 1024 * 1024 * 1024)).toBe('1.3 GB');
  });

  it('formats speeds and durations', () => {
    expect(formatSpeed(0)).toBe('—');
    expect(formatSpeed(Number.NaN)).toBe('—');
    expect(formatSpeed(800)).toBe('800 B/s');
    expect(formatSpeed(12.5 * 1024 * 1024)).toBe('12.5 MB/s');
    expect(formatDuration(0)).toBe('0s');
    expect(formatDuration(0.4)).toBe('<1s');
    expect(formatDuration(8.2)).toBe('8s');
    expect(formatDuration(75)).toBe('1m 15s');
    expect(formatDuration(120)).toBe('2m');
    expect(formatDuration(3_900)).toBe('1h 5m');
  });

  it('pluralizes counts', () => {
    expect(formatCount(1, 'file')).toBe('1 file');
    expect(formatCount(3, 'file')).toBe('3 files');
    expect(formatCount(2, 'device')).toBe('2 devices');
  });

  it('keeps download names safe', () => {
    expect(safeDownloadName('C:\\Users\\me\\photo.jpg')).toBe('photo.jpg');
    expect(safeDownloadName('../../etc/passwd')).toBe('passwd');
    expect(safeDownloadName('a:b*c?.txt')).toBe('a_b_c_.txt');
    expect(safeDownloadName('   ')).toBe('file');
    expect(safeDownloadName('')).toBe('file');
    expect(safeDownloadName('x'.repeat(400))).toHaveLength(180);
  });
});
