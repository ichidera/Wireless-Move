export const MAX_FILES_PER_BATCH = 500;
export const MAX_FILE_NAME_LENGTH = 255;
export const MAX_ID_LENGTH = 64;
export const MAX_MIME_LENGTH = 128;
const MAX_ERROR_MESSAGE_LENGTH = 300;

export interface TransferFileMeta {
  id: string;
  name: string;
  size: number;
  type: string;
}

export type TransferMessage =
  | { k: 'ask'; batchId: string; files: TransferFileMeta[] }
  | { k: 'accept'; batchId: string }
  | { k: 'decline'; batchId: string }
  | { k: 'file-start'; batchId: string; fileId: string; size: number }
  | { k: 'file-end'; batchId: string; fileId: string }
  | { k: 'batch-end'; batchId: string }
  | { k: 'done'; batchId: string }
  | { k: 'cancel'; batchId: string; by: 'sender' | 'receiver' }
  | { k: 'error'; batchId: string; message: string };

/** Makes a file name safe to show and save on the receiving side. */
export function sanitizeFileName(input: unknown): string {
  if (typeof input !== 'string') return 'file';
  const base = input.split(/[\\/]/).pop() ?? '';
  let cleaned = '';
  for (const char of base) {
    const code = char.codePointAt(0) ?? 0;
    cleaned += code < 0x20 || code === 0x7f || '<>:"|?*'.includes(char) ? '_' : char;
  }
  cleaned = cleaned.trim();
  if (!cleaned || cleaned === '.' || cleaned === '..') return 'file';
  return cleaned.slice(0, MAX_FILE_NAME_LENGTH);
}

export function encodeTransferMessage(message: TransferMessage): string {
  return JSON.stringify(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_ID_LENGTH;
}

function isSize(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function parseFileMeta(value: unknown): TransferFileMeta | null {
  if (!isRecord(value) || !isId(value.id) || !isSize(value.size) || typeof value.name !== 'string') {
    return null;
  }
  const type = typeof value.type === 'string' ? value.type.slice(0, MAX_MIME_LENGTH) : '';
  return { id: value.id, name: sanitizeFileName(value.name), size: value.size, type };
}

/** Validates a control message received on the data channel. */
export function parseTransferMessage(raw: string): TransferMessage | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(value) || !isId(value.batchId)) return null;

  switch (value.k) {
    case 'ask': {
      if (!Array.isArray(value.files) || value.files.length === 0 || value.files.length > MAX_FILES_PER_BATCH) {
        return null;
      }
      const files: TransferFileMeta[] = [];
      const ids = new Set<string>();
      for (const entry of value.files) {
        const meta = parseFileMeta(entry);
        if (!meta || ids.has(meta.id)) return null;
        ids.add(meta.id);
        files.push(meta);
      }
      return { k: 'ask', batchId: value.batchId, files };
    }
    case 'accept':
    case 'decline':
    case 'batch-end':
    case 'done':
      return { k: value.k, batchId: value.batchId };
    case 'file-start': {
      if (!isId(value.fileId) || !isSize(value.size)) return null;
      return { k: 'file-start', batchId: value.batchId, fileId: value.fileId, size: value.size };
    }
    case 'file-end': {
      if (!isId(value.fileId)) return null;
      return { k: 'file-end', batchId: value.batchId, fileId: value.fileId };
    }
    case 'cancel': {
      if (value.by !== 'sender' && value.by !== 'receiver') return null;
      return { k: 'cancel', batchId: value.batchId, by: value.by };
    }
    case 'error': {
      const message = typeof value.message === 'string' ? value.message.slice(0, MAX_ERROR_MESSAGE_LENGTH) : 'Transfer failed';
      return { k: 'error', batchId: value.batchId, message };
    }
    default:
      return null;
  }
}
