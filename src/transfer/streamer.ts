/**
 * Streaming a file over an RTCDataChannel with backpressure.
 *
 * Browsers buffer outgoing data in userspace; without a cap a large file would
 * be copied into that buffer as fast as the disk can read it and balloon
 * memory. Instead we keep at most HIGH_WATER_BYTES queued, read ahead by one
 * chunk, and let bufferedamountlow wake us up as the network drains.
 */

export const CHUNK_SIZE = 64 * 1024;
export const HIGH_WATER_BYTES = 4 * 1024 * 1024;
export const LOW_WATER_BYTES = 512 * 1024;
const DRAIN_POLL_MS = 40;

export class TransferAbortError extends Error {
  constructor(message = 'Transfer stopped') {
    super(message);
    this.name = 'TransferAbortError';
  }
}

export class TransferConnectionError extends Error {
  constructor(message = 'Connection lost') {
    super(message);
    this.name = 'TransferConnectionError';
  }
}

function assertCanContinue(channel: RTCDataChannel, shouldStop: () => boolean): void {
  if (shouldStop()) throw new TransferAbortError();
  if (channel.readyState !== 'open') throw new TransferConnectionError();
}

/** Waits until the channel's outgoing buffer drops below the high-water mark. */
export async function waitForSendRoom(
  channel: RTCDataChannel,
  shouldStop: () => boolean,
): Promise<void> {
  while (channel.bufferedAmount > HIGH_WATER_BYTES) {
    assertCanContinue(channel, shouldStop);
    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        channel.removeEventListener('bufferedamountlow', finish);
        clearTimeout(timer);
        resolve();
      };
      // bufferedamountlow fires when the buffer drains to the threshold; the
      // timer is a safety net for implementations that miss the transition.
      channel.addEventListener('bufferedamountlow', finish);
      const timer = setTimeout(finish, DRAIN_POLL_MS);
    });
  }
  assertCanContinue(channel, shouldStop);
}

export interface StreamFileOptions {
  channel: RTCDataChannel;
  file: Blob;
  shouldStop: () => boolean;
  /** Bytes handed to the channel minus bytes still sitting in its buffer. */
  onProgress?: (deliveredBytes: number) => void;
}

/** Sends a file as raw binary chunks (no per-chunk framing needed over an ordered channel). */
export async function streamFileToChannel(options: StreamFileOptions): Promise<number> {
  const { channel, file, shouldStop, onProgress } = options;
  const size = file.size;
  let offset = 0;
  let nextRead: Promise<ArrayBuffer> | null =
    size > 0 ? file.slice(0, Math.min(CHUNK_SIZE, size)).arrayBuffer() : null;

  while (offset < size) {
    const chunk = await nextRead!;
    const nextOffset = offset + chunk.byteLength;
    // Start reading the following chunk while this one waits for buffer room.
    nextRead =
      nextOffset < size
        ? file.slice(nextOffset, Math.min(nextOffset + CHUNK_SIZE, size)).arrayBuffer()
        : null;

    await waitForSendRoom(channel, shouldStop);
    channel.send(chunk);
    offset = nextOffset;

    if (onProgress) {
      const buffered = Math.min(channel.bufferedAmount, offset);
      onProgress(Math.max(0, offset - buffered));
    }
  }

  return offset;
}
