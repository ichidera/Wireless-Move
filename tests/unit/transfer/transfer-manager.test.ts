import { describe, expect, it } from 'vitest';
import { TransferManager } from '../../../src/transfer/transfer-manager';

class FakeDataChannel extends EventTarget {
  readyState: RTCDataChannelState = 'open';
  binaryType: BinaryType = 'arraybuffer';
  bufferedAmountLowThreshold = 0;
  readonly sent: Array<string | ArrayBuffer> = [];

  send(data: string | ArrayBuffer): void {
    this.sent.push(data);
  }
}

describe('TransferManager.updatePeerName', () => {
  it('renames queued batches and the binding used for later incoming requests', () => {
    let changes = 0;
    const manager = new TransferManager({
      autoAccept: () => false,
      onChange: () => {
        changes += 1;
      },
    });
    const channel = new FakeDataChannel();
    manager.attachChannel('peer-1', 'Nearby device', channel as unknown as RTCDataChannel);

    const batchId = manager.enqueueSend('peer-1', 'Nearby device', [
      new File(['hello'], 'hello.txt', { type: 'text/plain' }),
    ]);
    expect(batchId).not.toBeNull();
    expect(manager.getBatches()[0]?.peerName).toBe('Nearby device');

    const beforeRename = changes;
    manager.updatePeerName('peer-1', 'Desk');
    expect(changes).toBeGreaterThan(beforeRename);
    expect(manager.getBatches()[0]?.peerName).toBe('Desk');

    channel.dispatchEvent(
      new MessageEvent('message', {
        data: JSON.stringify({
          k: 'ask',
          batchId: 'incoming-1',
          files: [{ id: 'file-1', name: 'note.txt', size: 3, type: 'text/plain' }],
        }),
      }),
    );
    const incoming = manager.getBatches().find((batch) => batch.direction === 'in');
    expect(incoming?.status).toBe('incoming');
    expect(incoming?.peerName).toBe('Desk');

    const beforeNoop = changes;
    manager.updatePeerName('peer-1', 'Desk');
    expect(changes).toBe(beforeNoop);
  });
});
