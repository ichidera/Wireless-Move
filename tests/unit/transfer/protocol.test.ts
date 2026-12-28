import { describe, expect, it } from 'vitest';
import {
  encodeTransferMessage,
  MAX_FILES_PER_BATCH,
  parseTransferMessage,
  sanitizeFileName,
  type TransferMessage,
} from '../../../src/transfer/protocol';

describe('transfer protocol', () => {
  it('sanitizes file names from untrusted input', () => {
    expect(sanitizeFileName('photo.jpg')).toBe('photo.jpg');
    expect(sanitizeFileName('C:\\Users\\me\\notes.txt')).toBe('notes.txt');
    expect(sanitizeFileName('../../etc/passwd')).toBe('passwd');
    expect(sanitizeFileName('bad<name>:"|?*.txt')).toBe('bad_name______.txt');
    expect(sanitizeFileName('line\nbreak')).toBe('line_break');
    expect(sanitizeFileName('..')).toBe('file');
    expect(sanitizeFileName('')).toBe('file');
    expect(sanitizeFileName(42)).toBe('file');
    expect(sanitizeFileName('x'.repeat(400))).toHaveLength(255);
  });

  it('round-trips every message kind', () => {
    const messages: TransferMessage[] = [
      {
        k: 'ask',
        batchId: 'b1',
        files: [
          { id: 'f1', name: 'holiday.jpg', size: 1200, type: 'image/jpeg' },
          { id: 'f2', name: 'notes.txt', size: 0, type: 'text/plain' },
        ],
      },
      { k: 'accept', batchId: 'b1' },
      { k: 'decline', batchId: 'b1' },
      { k: 'file-start', batchId: 'b1', fileId: 'f1', size: 1200 },
      { k: 'file-end', batchId: 'b1', fileId: 'f1' },
      { k: 'batch-end', batchId: 'b1' },
      { k: 'done', batchId: 'b1' },
      { k: 'cancel', batchId: 'b1', by: 'receiver' },
      { k: 'error', batchId: 'b1', message: 'nope' },
    ];
    for (const message of messages) {
      expect(parseTransferMessage(encodeTransferMessage(message))).toEqual(message);
    }
  });

  it('rejects malformed control messages', () => {
    expect(parseTransferMessage('not json')).toBeNull();
    expect(parseTransferMessage('null')).toBeNull();
    expect(parseTransferMessage('[]')).toBeNull();
    expect(parseTransferMessage(JSON.stringify({ k: 'accept' }))).toBeNull();
    expect(parseTransferMessage(JSON.stringify({ k: 'accept', batchId: '' }))).toBeNull();
    expect(parseTransferMessage(JSON.stringify({ k: 'wat', batchId: 'b' }))).toBeNull();
    expect(parseTransferMessage(JSON.stringify({ k: 'cancel', batchId: 'b', by: 'nobody' }))).toBeNull();
    expect(parseTransferMessage(JSON.stringify({ k: 'file-start', batchId: 'b', fileId: 'f', size: -1 }))).toBeNull();
    expect(parseTransferMessage(JSON.stringify({ k: 'file-start', batchId: 'b', fileId: 'f', size: 1.5 }))).toBeNull();
    expect(parseTransferMessage(JSON.stringify({ k: 'file-end', batchId: 'b' }))).toBeNull();
    expect(parseTransferMessage(JSON.stringify({ k: 'ask', batchId: 'b', files: [] }))).toBeNull();
  });

  it('rejects bad file lists in ask messages', () => {
    const file = { id: 'f1', name: 'a.txt', size: 1, type: 'text/plain' };
    expect(
      parseTransferMessage(
        JSON.stringify({ k: 'ask', batchId: 'b', files: [{ ...file, size: -5 }] }),
      ),
    ).toBeNull();
    expect(
      parseTransferMessage(
        JSON.stringify({ k: 'ask', batchId: 'b', files: [file, { ...file, name: 'b.txt' }] }),
      ),
    ).toBeNull(); // duplicate id
    const tooMany = Array.from({ length: MAX_FILES_PER_BATCH + 1 }, (_, i) => ({ ...file, id: `f${i}` }));
    expect(parseTransferMessage(JSON.stringify({ k: 'ask', batchId: 'b', files: tooMany }))).toBeNull();
    expect(parseTransferMessage(JSON.stringify({ k: 'ask', batchId: 'b', files: 'nope' }))).toBeNull();
  });

  it('normalizes names and slices long mime types on parse', () => {
    const parsed = parseTransferMessage(
      JSON.stringify({
        k: 'ask',
        batchId: 'b',
        files: [{ id: 'f1', name: 'C:\\tmp\\evil<script>.txt', size: 5, type: 'x'.repeat(500) }],
      }),
    );
    expect(parsed?.k).toBe('ask');
    if (parsed?.k === 'ask') {
      expect(parsed.files[0].name).toBe('evil_script_.txt');
      expect(parsed.files[0].type).toHaveLength(128);
    }
  });
});
