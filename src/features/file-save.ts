import { safeDownloadName } from '../core/format';
import { getNativeDownloadBridge, type NativeDownloadBridge } from './native-app';

export interface SaveableFile {
  name: string;
  type: string;
  blob: Blob;
}

const REVOKE_DELAY_MS = 60_000;
const MULTI_SAVE_GAP_MS = 240;
const NATIVE_CHUNK_BYTES = 128 * 1024;
const BASE64_BLOCK_BYTES = 0x8000;

function bufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += BASE64_BLOCK_BYTES) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + BASE64_BLOCK_BYTES));
  }
  return btoa(binary);
}

async function saveWithNativeBridge(bridge: NativeDownloadBridge, file: SaveableFile): Promise<void> {
  const token = bridge.beginSave(safeDownloadName(file.name), file.type || 'application/octet-stream');
  if (!token) throw new Error('The Android app could not open a download.');
  let finished = false;
  try {
    for (let offset = 0; offset < file.blob.size; offset += NATIVE_CHUNK_BYTES) {
      const buffer = await file.blob.slice(offset, offset + NATIVE_CHUNK_BYTES).arrayBuffer();
      if (!bridge.appendSave(token, bufferToBase64(buffer))) {
        throw new Error('The Android app could not write this file.');
      }
    }
    const location = bridge.finishSave(token);
    if (!location) throw new Error('The Android app could not finish saving this file.');
    finished = true;
  } finally {
    if (!finished) bridge.cancelSave(token);
  }
}

/** Triggers one browser download for a blob using a temporary object URL. */
export function triggerDownload(file: SaveableFile, doc: Document = document): void {
  const url = URL.createObjectURL(file.blob);
  const anchor = doc.createElement('a');
  anchor.href = url;
  anchor.download = safeDownloadName(file.name);
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  doc.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Give the browser time to start the download before releasing the URL.
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}

/** Saves several files one after another; browsers may ask to allow multiple downloads. */
export async function saveFiles(files: SaveableFile[], doc: Document = document): Promise<void> {
  const nativeBridge = getNativeDownloadBridge();
  if (nativeBridge) {
    for (const file of files) {
      if (file) await saveWithNativeBridge(nativeBridge, file);
    }
    return;
  }

  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    if (!file) continue;
    triggerDownload(file, doc);
    if (index < files.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, MULTI_SAVE_GAP_MS));
    }
  }
}

function toShareFiles(files: SaveableFile[]): File[] {
  return files.map(
    (file) => new File([file.blob], safeDownloadName(file.name), { type: file.type || 'application/octet-stream' }),
  );
}

/** True when the Web Share API can share these files (mostly mobile browsers). */
export function canShareFiles(files: SaveableFile[]): boolean {
  if (files.length === 0 || typeof navigator === 'undefined') return false;
  if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') return false;
  try {
    return navigator.canShare({ files: toShareFiles(files) });
  } catch {
    return false;
  }
}

/** Opens the native share sheet with the received files. Resolves false if cancelled. */
export async function shareFiles(files: SaveableFile[]): Promise<boolean> {
  if (!canShareFiles(files)) return false;
  try {
    await navigator.share({ files: toShareFiles(files), title: 'Wireless Move' });
    return true;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return false;
    throw error;
  }
}
