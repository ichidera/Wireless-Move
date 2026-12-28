import { randomId } from '../core/ids';
import {
  encodeTransferMessage,
  MAX_MIME_LENGTH,
  MAX_FILES_PER_BATCH,
  parseTransferMessage,
  sanitizeFileName,
  type TransferFileMeta,
  type TransferMessage,
} from './protocol';
import {
  streamFileToChannel,
  TransferAbortError,
  TransferConnectionError,
  LOW_WATER_BYTES,
} from './streamer';

export const PROGRESS_EMIT_INTERVAL_MS = 100;
export const SPEED_SAMPLE_INTERVAL_MS = 250;
export const SPEED_EMA_WEIGHT = 0.4;
export const COMPLETION_TIMEOUT_MS = 60_000;
export const MAX_FINISHED_BATCHES = 30;

export type TransferDirection = 'out' | 'in';
export type TransferStatus =
  | 'queued'
  | 'asking'
  | 'incoming'
  | 'transferring'
  | 'confirming'
  | 'done'
  | 'declined'
  | 'canceled'
  | 'failed';
export type TransferFileStatus = 'waiting' | 'transferring' | 'done' | 'failed' | 'canceled';

export interface TransferFileView {
  id: string;
  name: string;
  size: number;
  type: string;
  status: TransferFileStatus;
  transferred: number;
  /** Object URL of a received file, kept until the batch is dismissed. */
  blobUrl?: string;
}

export interface TransferBatchView {
  id: string;
  direction: TransferDirection;
  status: TransferStatus;
  peerId: string;
  peerName: string;
  files: TransferFileView[];
  totalBytes: number;
  transferredBytes: number;
  bytesPerSec: number;
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  error: string | null;
}

export interface ReceivedFile {
  name: string;
  type: string;
  blob: Blob;
}

export interface TransferManagerOptions {
  /** When true, incoming batches are accepted without asking. */
  autoAccept: () => boolean;
  onChange: (batches: TransferBatchView[]) => void;
  onBatchReceived?: (batch: TransferBatchView) => void;
}

interface InternalBatch {
  view: TransferBatchView;
  /** Source files for outgoing batches. */
  files: File[] | null;
  aborted: boolean;
  channel: RTCDataChannel | null;
  completionTimer: ReturnType<typeof setTimeout> | null;
}

interface ActiveIncomingFile {
  meta: TransferFileView;
  expectedSize: number;
  chunks: ArrayBuffer[];
  received: number;
}

interface IncomingState {
  batch: InternalBatch;
  activeFile: ActiveIncomingFile | null;
  completedBytes: number;
}

interface ChannelBinding {
  peerId: string;
  peerName: string;
  channel: RTCDataChannel;
  sendQueue: InternalBatch[];
  sending: InternalBatch | null;
  incoming: IncomingState | null;
  cleanup: () => void;
}

interface SpeedSample {
  at: number;
  bytes: number;
  ema: number;
}

interface StoredReceivedFile {
  blob: Blob;
  url: string;
  name: string;
  type: string;
}

const FINAL_STATUSES: ReadonlySet<TransferStatus> = new Set(['done', 'declined', 'canceled', 'failed']);

export function isFinalTransferStatus(status: TransferStatus): boolean {
  return FINAL_STATUSES.has(status);
}

function receivedKey(batchId: string, fileId: string): string {
  return `${batchId}/${fileId}`;
}

/**
 * Runs file batches over each peer's data channel.
 *
 * Outgoing batches queue per peer and wait for the receiver to accept. Files
 * are sent one at a time as raw binary chunks between `file-start` and
 * `file-end` control messages, which keeps framing overhead at zero. The
 * receiver confirms the whole batch with `done` before the sender reports
 * success.
 */
export class TransferManager {
  private readonly opts: TransferManagerOptions;
  private readonly batches: InternalBatch[] = [];
  private readonly bindings = new Map<string, ChannelBinding>();
  private readonly speeds = new Map<string, SpeedSample>();
  private readonly received = new Map<string, StoredReceivedFile>();
  private emitTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: TransferManagerOptions) {
    this.opts = options;
  }

  // ---------------------------------------------------------------------------
  // Public API

  getBatches(): TransferBatchView[] {
    return this.batches.map((batch) => this.cloneView(batch.view));
  }

  attachChannel(peerId: string, peerName: string, channel: RTCDataChannel): void {
    const existing = this.bindings.get(peerId);
    if (existing) {
      if (existing.channel === channel) return;
      this.detachChannel(peerId, existing.channel);
    }

    const binding: ChannelBinding = {
      peerId,
      peerName,
      channel,
      sendQueue: [],
      sending: null,
      incoming: null,
      cleanup: () => {},
    };
    channel.binaryType = 'arraybuffer';
    channel.bufferedAmountLowThreshold = LOW_WATER_BYTES;

    const onMessage = (event: MessageEvent) => this.handleChannelData(binding, event.data);
    const onClose = () => this.detachChannel(peerId, channel);
    channel.addEventListener('message', onMessage);
    channel.addEventListener('close', onClose);
    binding.cleanup = () => {
      channel.removeEventListener('message', onMessage);
      channel.removeEventListener('close', onClose);
    };

    this.bindings.set(peerId, binding);
  }

  /**
   * Keeps transfer labels in sync when a peer's real name arrives after its
   * data channel opened (an offer can beat the signaling hello message).
   */
  updatePeerName(peerId: string, name: string): void {
    let changed = false;
    const binding = this.bindings.get(peerId);
    if (binding && binding.peerName !== name) {
      binding.peerName = name;
      changed = true;
    }
    for (const batch of this.batches) {
      if (batch.view.peerId === peerId && batch.view.peerName !== name) {
        batch.view.peerName = name;
        changed = true;
      }
    }
    if (changed) this.emitNow();
  }

  detachChannel(peerId: string, channel: RTCDataChannel): void {
    const binding = this.bindings.get(peerId);
    if (!binding || binding.channel !== channel) return;
    this.bindings.delete(peerId);
    binding.cleanup();

    for (const batch of binding.sendQueue.splice(0)) {
      this.markFinal(batch, 'failed', 'Connection lost.');
    }
    if (binding.sending) {
      const batch = binding.sending;
      binding.sending = null;
      this.markFinal(batch, 'failed', 'Connection lost.');
    }
    if (binding.incoming) {
      const { batch } = binding.incoming;
      binding.incoming.activeFile = null;
      binding.incoming = null;
      this.markFinal(batch, 'failed', 'Connection lost.');
    }
    this.emitNow();
  }

  /** Queues files for a peer. Returns the new batch id, or null for empty input. */
  enqueueSend(peerId: string, peerName: string, files: File[]): string | null {
    const selected = files.slice(0, MAX_FILES_PER_BATCH);
    if (selected.length === 0) return null;

    const batchId = randomId(8);
    const metaFiles = selected.map((file) => ({
      id: randomId(6),
      name: sanitizeFileName(file.name),
      size: file.size,
      type: (file.type || '').slice(0, MAX_MIME_LENGTH),
    }));
    const batch = this.createBatch(
      {
        id: batchId,
        direction: 'out',
        status: 'queued',
        peerId,
        peerName,
        files: metaFiles.map((meta) => ({ ...meta, status: 'waiting' as const, transferred: 0 })),
        totalBytes: metaFiles.reduce((sum, file) => sum + file.size, 0),
      },
      selected,
    );

    const binding = this.bindings.get(peerId);
    if (!binding || binding.channel.readyState !== 'open') {
      this.markFinal(batch, 'failed', 'Not connected to this device.');
      this.emitNow();
      return batchId;
    }

    binding.sendQueue.push(batch);
    this.emitNow();
    this.pumpQueue(binding);
    return batchId;
  }

  acceptIncoming(batchId: string): void {
    const batch = this.findBatch(batchId);
    if (!batch || batch.view.direction !== 'in' || batch.view.status !== 'incoming') return;
    const binding = this.bindings.get(batch.view.peerId);
    if (!binding || binding.channel.readyState !== 'open' || binding.incoming?.batch !== batch) {
      this.markFinal(batch, 'failed', 'Connection lost.');
      this.emitNow();
      return;
    }
    if (!this.sendControl(binding.channel, { k: 'accept', batchId })) {
      this.failIncoming(binding, batch, 'Connection lost.', false);
      return;
    }
    batch.view.status = 'transferring';
    batch.view.startedAt = Date.now();
    this.speeds.set(batchId, { at: Date.now(), bytes: 0, ema: 0 });
    this.emitNow();
  }

  declineIncoming(batchId: string): void {
    const batch = this.findBatch(batchId);
    if (!batch || batch.view.direction !== 'in' || batch.view.status !== 'incoming') return;
    const binding = this.bindings.get(batch.view.peerId);
    if (binding?.incoming?.batch === batch) {
      this.sendControl(binding.channel, { k: 'decline', batchId });
      binding.incoming = null;
    }
    this.markFinal(batch, 'declined', null);
    this.emitNow();
  }

  cancelBatch(batchId: string): void {
    const batch = this.findBatch(batchId);
    if (!batch || isFinalTransferStatus(batch.view.status)) return;
    const status = batch.view.status;
    const binding = this.bindings.get(batch.view.peerId);
    const channel = binding?.channel ?? batch.channel;

    if (batch.view.direction === 'out') {
      if (status === 'queued') {
        if (binding) binding.sendQueue = binding.sendQueue.filter((queued) => queued !== batch);
        this.markFinal(batch, 'canceled', null);
        this.emitNow();
        return;
      }
      if (channel && channel.readyState === 'open') {
        this.sendControl(channel, { k: 'cancel', batchId, by: 'sender' });
      }
      if (binding && binding.sending === batch) {
        this.finishOutgoing(binding, batch, 'canceled', null);
      } else {
        this.markFinal(batch, 'canceled', null);
        this.emitNow();
      }
      return;
    }

    if (binding && binding.incoming?.batch === batch) {
      if (channel && channel.readyState === 'open') {
        this.sendControl(channel, {
          k: status === 'incoming' ? 'decline' : 'cancel',
          batchId,
          by: 'receiver',
        });
      }
      binding.incoming = null;
    }
    this.markFinal(batch, 'canceled', null);
    this.emitNow();
  }

  /** Removes a finished batch and releases its received files. */
  removeBatch(batchId: string): void {
    const index = this.batches.findIndex((batch) => batch.view.id === batchId);
    if (index < 0) return;
    const [batch] = this.batches.splice(index, 1);
    if (!isFinalTransferStatus(batch.view.status)) {
      // Active batches cannot be dropped from under a running transfer.
      this.batches.splice(index, 0, batch);
      return;
    }
    this.releaseBatchResources(batch);
    this.speeds.delete(batchId);
    this.emitNow();
  }

  clearFinished(): void {
    let removed = false;
    for (let index = this.batches.length - 1; index >= 0; index -= 1) {
      const batch = this.batches[index];
      if (!isFinalTransferStatus(batch.view.status)) continue;
      this.batches.splice(index, 1);
      this.releaseBatchResources(batch);
      this.speeds.delete(batch.view.id);
      removed = true;
    }
    if (removed) this.emitNow();
  }

  getReceivedFiles(batchId: string): ReceivedFile[] {
    const batch = this.findBatch(batchId);
    if (!batch) return [];
    const files: ReceivedFile[] = [];
    for (const file of batch.view.files) {
      const stored = this.received.get(receivedKey(batchId, file.id));
      if (stored) files.push({ name: stored.name, type: stored.type, blob: stored.blob });
    }
    return files;
  }

  dispose(): void {
    if (this.emitTimer) clearTimeout(this.emitTimer);
    this.emitTimer = null;
    for (const binding of [...this.bindings.values()]) {
      this.detachChannel(binding.peerId, binding.channel);
    }
    for (const batch of this.batches) {
      if (batch.completionTimer) clearTimeout(batch.completionTimer);
      this.releaseBatchResources(batch);
    }
    this.batches.length = 0;
    this.speeds.clear();
  }

  // ---------------------------------------------------------------------------
  // Outgoing

  private pumpQueue(binding: ChannelBinding): void {
    if (binding.sending || this.bindings.get(binding.peerId) !== binding) return;
    const next = binding.sendQueue.shift();
    if (!next) return;
    if (next.aborted) {
      this.pumpQueue(binding);
      return;
    }

    binding.sending = next;
    next.channel = binding.channel;
    if (binding.channel.readyState !== 'open') {
      binding.sending = null;
      this.markFinal(next, 'failed', 'Connection lost.');
      this.emitNow();
      this.pumpQueue(binding);
      return;
    }

    next.view.status = 'asking';
    next.view.startedAt = null;
    this.emitNow();

    const files = next.view.files.map(({ id, name, size, type }) => ({ id, name, size, type }));
    if (!this.sendControl(binding.channel, { k: 'ask', batchId: next.view.id, files })) {
      binding.sending = null;
      this.markFinal(next, 'failed', 'Connection lost.');
      this.emitNow();
      this.pumpQueue(binding);
    }
  }

  private async runOutgoing(binding: ChannelBinding, batch: InternalBatch): Promise<void> {
    const channel = binding.channel;
    const files = batch.files ?? [];
    const startedAt = Date.now();
    batch.view.status = 'transferring';
    batch.view.startedAt = startedAt;
    this.speeds.set(batch.view.id, { at: startedAt, bytes: 0, ema: 0 });
    this.emitNow();

    let completedBytes = 0;
    try {
      for (let index = 0; index < batch.view.files.length; index += 1) {
        if (batch.aborted) throw new TransferAbortError();
        const meta = batch.view.files[index];
        const file = files[index];
        if (!file) throw new Error('Missing source file');

        meta.status = 'transferring';
        meta.transferred = 0;
        if (
          !this.sendControl(channel, {
            k: 'file-start',
            batchId: batch.view.id,
            fileId: meta.id,
            size: meta.size,
          })
        ) {
          throw new TransferConnectionError();
        }

        const before = completedBytes;
        await streamFileToChannel({
          channel,
          file,
          shouldStop: () => batch.aborted,
          onProgress: (delivered) => {
            if (batch.aborted) return;
            meta.transferred = Math.min(meta.size, delivered);
            batch.view.transferredBytes = before + meta.transferred;
            this.updateSpeed(batch, batch.view.transferredBytes);
            this.emitSoon();
          },
        });

        completedBytes += meta.size;
        meta.transferred = meta.size;
        meta.status = 'done';
        batch.view.transferredBytes = completedBytes;
        if (!this.sendControl(channel, { k: 'file-end', batchId: batch.view.id, fileId: meta.id })) {
          throw new TransferConnectionError();
        }
        this.emitSoon();
      }

      if (batch.aborted) return;

      if (!this.sendControl(channel, { k: 'batch-end', batchId: batch.view.id })) {
        throw new TransferConnectionError();
      }
      batch.view.transferredBytes = batch.view.totalBytes;
      batch.view.status = 'confirming';
      this.emitNow();

      batch.completionTimer = setTimeout(() => {
        batch.completionTimer = null;
        if (batch.view.status === 'confirming') {
          this.finishOutgoing(binding, batch, 'failed', 'The other device did not confirm the transfer.');
        }
      }, COMPLETION_TIMEOUT_MS);
    } catch (error) {
      if (batch.aborted) {
        this.releaseSending(binding, batch);
        return;
      }
      if (error instanceof TransferConnectionError) {
        this.finishOutgoing(binding, batch, 'failed', 'The connection dropped.');
      } else if (error instanceof TransferAbortError) {
        this.finishOutgoing(binding, batch, 'canceled', null);
      } else {
        this.sendControl(channel, {
          k: 'error',
          batchId: batch.view.id,
          message: 'The sender could not read a file.',
        });
        this.finishOutgoing(binding, batch, 'failed', 'Could not read the file from this device.');
      }
    }
  }

  private finishOutgoing(
    binding: ChannelBinding,
    batch: InternalBatch,
    status: 'done' | 'failed' | 'canceled' | 'declined',
    error: string | null,
  ): void {
    this.markFinal(batch, status, error);
    this.emitNow();
    this.releaseSending(binding, batch);
  }

  private releaseSending(binding: ChannelBinding, batch: InternalBatch): void {
    if (binding.sending !== batch) return;
    binding.sending = null;
    this.pumpQueue(binding);
  }

  // ---------------------------------------------------------------------------
  // Incoming

  private handleChannelData(binding: ChannelBinding, data: unknown): void {
    if (typeof data === 'string') {
      const message = parseTransferMessage(data);
      if (message) this.handleControl(binding, message);
      return;
    }
    if (data instanceof ArrayBuffer) {
      this.handleBinary(binding, data);
      return;
    }
    if (ArrayBuffer.isView(data)) {
      const copy = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
      this.handleBinary(binding, copy);
      return;
    }
    if (typeof Blob !== 'undefined' && data instanceof Blob) {
      void data.arrayBuffer().then((buffer) => {
        if (this.bindings.get(binding.peerId) === binding) this.handleBinary(binding, buffer);
      });
    }
  }

  private handleControl(binding: ChannelBinding, message: TransferMessage): void {
    switch (message.k) {
      case 'ask':
        this.handleAsk(binding, message.files, message.batchId);
        return;
      case 'accept': {
        const batch = binding.sending;
        if (batch && batch.view.id === message.batchId && batch.view.status === 'asking') {
          void this.runOutgoing(binding, batch);
        }
        return;
      }
      case 'decline': {
        const batch = binding.sending;
        if (batch && batch.view.id === message.batchId && batch.view.status === 'asking') {
          this.finishOutgoing(binding, batch, 'declined', null);
        }
        return;
      }
      case 'file-start':
        this.handleFileStart(binding, message.batchId, message.fileId, message.size);
        return;
      case 'file-end':
        this.handleFileEnd(binding, message.batchId, message.fileId);
        return;
      case 'batch-end':
        this.handleBatchEnd(binding, message.batchId);
        return;
      case 'done': {
        const batch = binding.sending;
        if (batch && batch.view.id === message.batchId && batch.view.status === 'confirming') {
          this.finishOutgoing(binding, batch, 'done', null);
        }
        return;
      }
      case 'cancel': {
        if (binding.sending && binding.sending.view.id === message.batchId) {
          this.finishOutgoing(binding, binding.sending, 'canceled', null);
          return;
        }
        const incoming = binding.incoming;
        if (incoming && incoming.batch.view.id === message.batchId) {
          binding.incoming = null;
          this.markFinal(incoming.batch, 'canceled', null);
          this.emitNow();
        }
        return;
      }
      case 'error': {
        const outgoing = binding.sending;
        if (outgoing && outgoing.view.id === message.batchId) {
          this.finishOutgoing(binding, outgoing, 'failed', message.message);
        }
        const incoming = binding.incoming;
        if (incoming && incoming.batch.view.id === message.batchId) {
          this.failIncoming(binding, incoming.batch, message.message, false);
        }
        return;
      }
    }
  }

  private handleAsk(binding: ChannelBinding, files: TransferFileMeta[], batchId: string): void {
    if (binding.incoming) {
      this.sendControl(binding.channel, { k: 'decline', batchId });
      return;
    }
    const views: TransferFileView[] = files.map((meta) => ({
      id: meta.id,
      name: meta.name,
      size: meta.size,
      type: meta.type,
      status: 'waiting',
      transferred: 0,
    }));
    const batch = this.createBatch(
      {
        id: batchId,
        direction: 'in',
        status: 'incoming',
        peerId: binding.peerId,
        peerName: binding.peerName,
        files: views,
        totalBytes: views.reduce((sum, file) => sum + file.size, 0),
      },
      null,
    );
    batch.channel = binding.channel;
    binding.incoming = { batch, activeFile: null, completedBytes: 0 };
    this.emitNow();

    if (this.opts.autoAccept()) this.acceptIncoming(batch.view.id);
  }

  private handleFileStart(binding: ChannelBinding, batchId: string, fileId: string, size: number): void {
    const incoming = binding.incoming;
    if (
      !incoming ||
      incoming.batch.view.id !== batchId ||
      incoming.batch.view.status !== 'transferring' ||
      incoming.activeFile
    ) {
      this.protocolError(binding, batchId);
      return;
    }
    const meta = incoming.batch.view.files.find((file) => file.id === fileId && file.status === 'waiting');
    if (!meta || meta.size !== size) {
      this.protocolError(binding, batchId);
      return;
    }
    meta.status = 'transferring';
    meta.transferred = 0;
    incoming.activeFile = { meta, expectedSize: size, chunks: [], received: 0 };
    this.emitSoon();
  }

  private handleBinary(binding: ChannelBinding, data: ArrayBuffer): void {
    const incoming = binding.incoming;
    const active = incoming?.activeFile;
    if (!incoming || !active || incoming.batch.view.status !== 'transferring') return;

    const received = active.received + data.byteLength;
    if (received > active.expectedSize) {
      this.failIncoming(binding, incoming.batch, 'More data arrived than expected.', true);
      return;
    }
    active.chunks.push(data);
    active.received = received;
    active.meta.transferred = received;
    incoming.batch.view.transferredBytes = incoming.completedBytes + received;
    this.updateSpeed(incoming.batch, incoming.batch.view.transferredBytes);
    this.emitSoon();
  }

  private handleFileEnd(binding: ChannelBinding, batchId: string, fileId: string): void {
    const incoming = binding.incoming;
    const active = incoming?.activeFile;
    if (!incoming || incoming.batch.view.id !== batchId || !active || active.meta.id !== fileId) {
      this.protocolError(binding, batchId);
      return;
    }
    if (active.received !== active.expectedSize) {
      this.failIncoming(binding, incoming.batch, 'A file arrived incomplete.', true);
      return;
    }

    const meta = active.meta;
    const type = meta.type || 'application/octet-stream';
    const blob = new Blob(active.chunks, { type });
    const url = URL.createObjectURL(blob);
    this.received.set(receivedKey(batchId, meta.id), { blob, url, name: meta.name, type });

    meta.blobUrl = url;
    meta.status = 'done';
    meta.transferred = meta.size;
    incoming.completedBytes += meta.size;
    incoming.activeFile = null;
    incoming.batch.view.transferredBytes = incoming.completedBytes;
    this.emitNow();
  }

  private handleBatchEnd(binding: ChannelBinding, batchId: string): void {
    const incoming = binding.incoming;
    if (!incoming || incoming.batch.view.id !== batchId) return;
    if (incoming.activeFile || incoming.batch.view.files.some((file) => file.status !== 'done')) {
      this.failIncoming(binding, incoming.batch, 'The batch ended before every file arrived.', true);
      return;
    }

    const batch = incoming.batch;
    binding.incoming = null;
    batch.view.status = 'done';
    batch.view.finishedAt = Date.now();
    batch.view.bytesPerSec = 0;
    batch.view.transferredBytes = batch.view.totalBytes;
    this.speeds.delete(batch.view.id);
    this.sendControl(binding.channel, { k: 'done', batchId: batch.view.id });
    this.emitNow();
    this.opts.onBatchReceived?.(this.cloneView(batch.view));
  }

  private protocolError(binding: ChannelBinding, batchId: string): void {
    const incoming = binding.incoming;
    if (incoming && incoming.batch.view.id === batchId) {
      this.failIncoming(binding, incoming.batch, 'The transfer went out of sync.', true);
    } else {
      this.sendControl(binding.channel, { k: 'cancel', batchId, by: 'receiver' });
    }
  }

  private failIncoming(
    binding: ChannelBinding,
    batch: InternalBatch,
    message: string,
    notifyPeer: boolean,
  ): void {
    if (binding.incoming?.batch === batch) binding.incoming = null;
    batch.channel = binding.channel;
    if (notifyPeer) {
      this.sendControl(binding.channel, { k: 'error', batchId: batch.view.id, message });
    }
    this.markFinal(batch, 'failed', message);
    this.emitNow();
  }

  // ---------------------------------------------------------------------------
  // Shared helpers

  private createBatch(
    init: Pick<
      TransferBatchView,
      'id' | 'direction' | 'status' | 'peerId' | 'peerName' | 'files' | 'totalBytes'
    >,
    files: File[] | null,
  ): InternalBatch {
    this.pruneHistory();
    const now = Date.now();
    const batch: InternalBatch = {
      view: {
        ...init,
        transferredBytes: 0,
        bytesPerSec: 0,
        createdAt: now,
        startedAt: null,
        finishedAt: null,
        error: null,
      },
      files,
      aborted: false,
      channel: null,
      completionTimer: null,
    };
    this.batches.unshift(batch);
    return batch;
  }

  private pruneHistory(): void {
    let finished = this.batches.filter((batch) => isFinalTransferStatus(batch.view.status)).length;
    for (let index = this.batches.length - 1; index >= 0 && finished >= MAX_FINISHED_BATCHES; index -= 1) {
      const batch = this.batches[index];
      if (!isFinalTransferStatus(batch.view.status)) continue;
      this.batches.splice(index, 1);
      this.releaseBatchResources(batch);
      finished -= 1;
    }
  }

  private markFinal(batch: InternalBatch, status: TransferStatus, error: string | null): void {
    if (batch.completionTimer) clearTimeout(batch.completionTimer);
    batch.completionTimer = null;
    batch.aborted = true;
    batch.view.status = status;
    batch.view.error = error;
    batch.view.finishedAt = Date.now();
    batch.view.bytesPerSec = 0;
    this.speeds.delete(batch.view.id);
    if (status === 'failed' || status === 'canceled') {
      const fileStatus: TransferFileStatus = status === 'failed' ? 'failed' : 'canceled';
      for (const file of batch.view.files) {
        if (file.status === 'waiting' || file.status === 'transferring') file.status = fileStatus;
      }
    }
  }

  private releaseBatchResources(batch: InternalBatch): void {
    for (const file of batch.view.files) {
      const key = receivedKey(batch.view.id, file.id);
      const stored = this.received.get(key);
      if (stored) {
        URL.revokeObjectURL(stored.url);
        this.received.delete(key);
      }
      if (file.blobUrl) {
        if (!stored) URL.revokeObjectURL(file.blobUrl);
        delete file.blobUrl;
      }
    }
  }

  private sendControl(channel: RTCDataChannel, message: TransferMessage): boolean {
    if (channel.readyState !== 'open') return false;
    try {
      channel.send(encodeTransferMessage(message));
      return true;
    } catch {
      return false;
    }
  }

  private updateSpeed(batch: InternalBatch, bytes: number): void {
    const now = Date.now();
    const sample = this.speeds.get(batch.view.id);
    if (!sample) {
      this.speeds.set(batch.view.id, { at: now, bytes, ema: 0 });
      return;
    }
    const elapsedMs = now - sample.at;
    if (elapsedMs < SPEED_SAMPLE_INTERVAL_MS) return;
    const instant = Math.max(0, (bytes - sample.bytes) / (elapsedMs / 1000));
    sample.ema =
      sample.ema === 0 ? instant : sample.ema * (1 - SPEED_EMA_WEIGHT) + instant * SPEED_EMA_WEIGHT;
    sample.at = now;
    sample.bytes = bytes;
    batch.view.bytesPerSec = sample.ema;
  }

  private findBatch(batchId: string): InternalBatch | undefined {
    return this.batches.find((batch) => batch.view.id === batchId);
  }

  private cloneView(view: TransferBatchView): TransferBatchView {
    const clone: TransferBatchView = { ...view, files: view.files.map((file) => ({ ...file })) };
    return clone;
  }

  private emitNow(): void {
    if (this.emitTimer) {
      clearTimeout(this.emitTimer);
      this.emitTimer = null;
    }
    this.opts.onChange(this.getBatches());
  }

  private emitSoon(): void {
    if (this.emitTimer) return;
    this.emitTimer = setTimeout(() => {
      this.emitTimer = null;
      this.opts.onChange(this.getBatches());
    }, PROGRESS_EMIT_INTERVAL_MS);
  }
}
