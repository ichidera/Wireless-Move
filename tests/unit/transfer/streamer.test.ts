import { describe, expect, it } from 'vitest';
import {
  CHUNK_SIZE,
  HIGH_WATER_BYTES,
  LOW_WATER_BYTES,
  streamFileToChannel,
  TransferAbortError,
  TransferConnectionError,
  waitForSendRoom,
} from '../../../src/transfer/streamer';

class FakeDataChannel extends EventTarget {
  readyState: RTCDataChannelState = 'open';
  bufferedAmount = 0;
  bufferedAmountLowThreshold = LOW_WATER_BYTES;
  binaryType = 'arraybuffer';
  readonly sent: ArrayBuffer[] = [];
  peakBuffered = 0;

  send(data: ArrayBuffer): void {
    if (this.readyState !== 'open') throw new Error('channel closed');
    this.sent.push(data);
    this.bufferedAmount += data.byteLength;
    this.peakBuffered = Math.max(this.peakBuffered, this.bufferedAmount);
  }

  drain(bytes: number): void {
    const wasAbove = this.bufferedAmount > this.bufferedAmountLowThreshold;
    this.bufferedAmount = Math.max(0, this.bufferedAmount - bytes);
    if (wasAbove && this.bufferedAmount <= this.bufferedAmountLowThreshold) {
      this.dispatchEvent(new Event('bufferedamountlow'));
    }
  }

  totalSent(): number {
    return this.sent.reduce((sum, chunk) => sum + chunk.byteLength, 0);
  }

  joined(): Uint8Array {
    const out = new Uint8Array(this.totalSent());
    let offset = 0;
    for (const chunk of this.sent) {
      out.set(new Uint8Array(chunk), offset);
      offset += chunk.byteLength;
    }
    return out;
  }
}

function makeBlob(size: number): { blob: Blob; expected: Uint8Array } {
  const bytes = new Uint8Array(size);
  for (let i = 0; i < size; i += 1) bytes[i] = (i * 31 + 7) % 251;
  return { blob: new Blob([bytes]), expected: bytes };
}

function asChannel(fake: FakeDataChannel): RTCDataChannel {
  return fake as unknown as RTCDataChannel;
}

describe('streamFileToChannel', () => {
  it('sends every byte in bounded chunks and respects backpressure', async () => {
    const { blob, expected } = makeBlob(HIGH_WATER_BYTES + CHUNK_SIZE * 5 + 123);
    const channel = new FakeDataChannel();
    let delivered = 0;
    let sends = 0;

    const drain = setInterval(() => channel.drain(1024 * 1024), 4);
    try {
      const sent = await streamFileToChannel({
        channel: asChannel(channel),
        file: blob,
        shouldStop: () => false,
        onProgress: (bytes) => {
          delivered = bytes;
          sends += 1;
        },
      });
      expect(sent).toBe(blob.size);
    } finally {
      clearInterval(drain);
    }

    expect(channel.sent.length).toBeGreaterThan(60);
    for (const chunk of channel.sent) {
      expect(chunk.byteLength).toBeLessThanOrEqual(CHUNK_SIZE);
      expect(chunk.byteLength).toBeGreaterThan(0);
    }
    const joined = channel.joined();
    expect(joined.byteLength).toBe(expected.byteLength);
    expect(Buffer.compare(joined, expected), 'bytes delivered in order').toBe(0);
    // Never accumulates more than the high-water mark plus one in-flight chunk.
    expect(channel.peakBuffered).toBeLessThanOrEqual(HIGH_WATER_BYTES + CHUNK_SIZE);
    expect(sends).toBeGreaterThan(0);
    expect(delivered).toBeLessThanOrEqual(blob.size);
  });

  it('handles empty and tiny files', async () => {
    const empty = new FakeDataChannel();
    await streamFileToChannel({ channel: asChannel(empty), file: new Blob([]), shouldStop: () => false });
    expect(empty.sent).toHaveLength(0);

    const tiny = new FakeDataChannel();
    const { blob, expected } = makeBlob(17);
    await streamFileToChannel({ channel: asChannel(tiny), file: blob, shouldStop: () => false });
    expect(tiny.sent).toHaveLength(1);
    expect(tiny.joined()).toEqual(expected);
  });

  it('stops promptly when aborted', async () => {
    const { blob } = makeBlob(CHUNK_SIZE * 4);
    const channel = new FakeDataChannel();
    let aborted = false;
    await expect(
      streamFileToChannel({
        channel: asChannel(channel),
        file: blob,
        shouldStop: () => aborted,
        onProgress: () => {
          aborted = true;
        },
      }),
    ).rejects.toBeInstanceOf(TransferAbortError);
    expect(channel.sent.length).toBeLessThan(4);
  });

  it('fails with a connection error when the channel closes mid-stream', async () => {
    const { blob } = makeBlob(CHUNK_SIZE * 4);
    const channel = new FakeDataChannel();
    await expect(
      streamFileToChannel({
        channel: asChannel(channel),
        file: blob,
        shouldStop: () => false,
        onProgress: () => {
          channel.readyState = 'closed';
        },
      }),
    ).rejects.toBeInstanceOf(TransferConnectionError);
  });

  it('waits for room when the buffer is already full', async () => {
    const channel = new FakeDataChannel();
    channel.bufferedAmount = HIGH_WATER_BYTES + 1;
    let resolved = false;
    const waiting = waitForSendRoom(asChannel(channel), () => false).then(() => {
      resolved = true;
    });
    await Promise.resolve();
    expect(resolved).toBe(false);
    channel.drain(channel.bufferedAmount - LOW_WATER_BYTES);
    await waiting;
    expect(resolved).toBe(true);
  });
});
