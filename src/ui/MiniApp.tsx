import { useRef, useState } from 'preact/hooks';
import { controller } from '../app/controller';
import { useAppState } from '../app/store';
import { formatBytes, formatCount, formatSpeed } from '../core/format';
import { formatShortCode } from '../core/short-code';
import type { TransferBatchView } from '../transfer/transfer-manager';
import { fileBadge } from './file-badge';
import {
  DeviceIcon,
  IconArrowDownLeft,
  IconArrowRight,
  IconArrowUpRight,
  IconCheck,
  IconDownload,
  IconUpload,
  IconX,
  Logo,
} from './icons';

export interface MiniAppProps {
  onCloseWindow: () => void;
}

function MiniTransfer({ batch }: { batch: TransferBatchView }) {
  const out = batch.direction === 'out';
  const percent =
    batch.totalBytes <= 0
      ? batch.status === 'done'
        ? 100
        : 0
      : Math.min(100, Math.floor((batch.transferredBytes / batch.totalBytes) * 100));
  const filesLabel = `${formatCount(batch.files.length, 'file')} · ${formatBytes(batch.totalBytes)}`;

  if (batch.status === 'incoming') {
    return (
      <div class="mini-transfer mini-transfer--incoming">
        <div class="mini-transfer__row">
          <IconArrowDownLeft size={15} />
          <span class="mini-transfer__title">{batch.peerName}</span>
          <span class="mini-transfer__meta">{filesLabel}</span>
        </div>
        <div class="mini-transfer__actions">
          <button
            type="button"
            class="btn btn--primary btn--tiny"
            onClick={() => controller.acceptIncoming(batch.id)}
          >
            Accept
          </button>
          <button
            type="button"
            class="btn btn--ghost btn--tiny"
            onClick={() => controller.declineIncoming(batch.id)}
          >
            Decline
          </button>
        </div>
      </div>
    );
  }

  if (batch.status === 'done') {
    const inbound = !out;
    return (
      <div class="mini-transfer mini-transfer--done">
        <div class="mini-transfer__row">
          <span class="mini-transfer__ok">
            <IconCheck size={13} />
          </span>
          <span class="mini-transfer__title">{out ? `Delivered to ${batch.peerName}` : `From ${batch.peerName}`}</span>
        </div>
        <div class="mini-transfer__actions">
          {inbound && (
            <button
              type="button"
              class="btn btn--ghost btn--tiny"
              onClick={() => controller.saveTransferFiles(batch.id)}
            >
              <IconDownload size={13} /> Save
            </button>
          )}
          <button
            type="button"
            class="btn btn--quiet btn--tiny"
            onClick={() => controller.dismissTransfer(batch.id)}
          >
            Dismiss
          </button>
        </div>
      </div>
    );
  }

  if (batch.status === 'queued' || batch.status === 'asking' || batch.status === 'confirming') {
    return (
      <div class="mini-transfer mini-transfer--waiting">
        <div class="mini-transfer__row">
          {out ? <IconArrowUpRight size={15} /> : <IconArrowDownLeft size={15} />}
          <span class="mini-transfer__title">{out ? `To ${batch.peerName}` : `From ${batch.peerName}`}</span>
          <span class="mini-transfer__meta">{filesLabel}</span>
        </div>
        <div class="mini-transfer__foot">
          <span class="mini-transfer__status">
            {batch.status === 'asking'
              ? 'Waiting for them to accept…'
              : batch.status === 'confirming'
                ? 'Checking the last bytes…'
                : 'Queued'}
          </span>
          <button
            type="button"
            class="mini-link"
            onClick={() => controller.cancelTransfer(batch.id)}
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  if (batch.status === 'transferring') {
    return (
      <div class="mini-transfer mini-transfer--active">
        <div class="mini-transfer__row">
          {out ? <IconArrowUpRight size={15} /> : <IconArrowDownLeft size={15} />}
          <span class="mini-transfer__title">{out ? `To ${batch.peerName}` : `From ${batch.peerName}`}</span>
          <span class="mini-transfer__meta">
            {percent}%{batch.bytesPerSec > 0 ? ` · ${formatSpeed(batch.bytesPerSec)}` : ''}
          </span>
        </div>
        <div class="progress progress--accent mini-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <span class="progress__fill" style={{ width: `${percent}%` }} />
        </div>
        <div class="mini-transfer__foot">
          <span class="mini-transfer__meta">{filesLabel}</span>
          <button type="button" class="mini-link" onClick={() => controller.cancelTransfer(batch.id)}>
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <div class="mini-transfer mini-transfer--final">
      <div class="mini-transfer__row">
        <IconX size={14} />
        <span class="mini-transfer__title">
          {batch.status === 'failed'
            ? `Failed · ${batch.peerName}`
            : batch.status === 'declined'
              ? out
                ? `${batch.peerName} declined`
                : 'You declined'
              : 'Canceled'}
        </span>
        <button type="button" class="mini-link" onClick={() => controller.dismissTransfer(batch.id)}>
          Dismiss
        </button>
      </div>
    </div>
  );
}

export function MiniApp({ onCloseWindow }: MiniAppProps) {
  const room = useAppState((state) => state.room);
  const peers = useAppState((state) => state.peers);
  const selectedPeerId = useAppState((state) => state.selectedPeerId);
  const staged = useAppState((state) => state.staged);
  const transfers = useAppState((state) => state.transfers);
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const connected = peers.filter((peer) => peer.state === 'connected' && peer.auth === 'verified');
  const selected = connected.find((peer) => peer.id === selectedPeerId) ?? null;
  const stagedBytes = staged.reduce((sum, entry) => sum + entry.file.size, 0);

  const handleInput = (event: Event) => {
    const input = event.currentTarget as HTMLInputElement;
    if (input.files && input.files.length > 0) controller.stageFiles(Array.from(input.files));
    input.value = '';
  };

  const handleDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    const files = event.dataTransfer?.files;
    if (files && files.length > 0) controller.stageFiles(Array.from(files));
  };

  return (
    <div
      class="mini"
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
    >
      <header class="mini__head">
        <div class="mini__brand">
          <Logo size={22} />
          <span>Wireless Move</span>
        </div>
        <button type="button" class="icon-btn icon-btn--small" aria-label="Close corner window" onClick={onCloseWindow}>
          <IconX size={16} />
        </button>
      </header>

      <div class="mini__room">
        <span class={`dot dot--${room.status}`} aria-hidden="true" />
        <span>
          {room.mode === 'nearby'
            ? 'Nearby room'
            : room.short && room.code
              ? `Code ${formatShortCode(room.code)}`
              : `Room ${room.code}`}
        </span>
        <span class="mini__room-state">
          {room.status === 'online' ? 'live' : room.status === 'connecting' ? 'connecting…' : 'relay offline'}
        </span>
      </div>

      <div class="mini__body">
        <section class="mini__devices" aria-label="Devices on this line">
          {connected.map((peer) => {
            const active = peer.id === selectedPeerId;
            return (
              <button
                key={peer.id}
                type="button"
                class={`mini-peer ${active ? 'is-selected' : ''}`}
                aria-pressed={active}
                onClick={() => controller.selectPeer(peer.id)}
              >
                <DeviceIcon kind={peer.kind} size={15} />
                <span class="mini-peer__name">{peer.name}</span>
                {active && <IconCheck size={13} />}
              </button>
            );
          })}
          {connected.length === 0 && (
            <p class="mini__hint">
              {peers.some((peer) => peer.state === 'connected')
                ? 'Verifying device identity…'
                : peers.length > 0
                  ? 'Knocking on a device…'
                  : 'Waiting for the other device to show up…'}
            </p>
          )}
        </section>

        <section class="mini__tray" aria-label="Files to send">
          <input
            ref={inputRef}
            type="file"
            multiple
            hidden
            tabIndex={-1}
            aria-hidden="true"
            onChange={handleInput}
          />
          {staged.length === 0 ? (
            <button type="button" class="mini-drop" onClick={() => inputRef.current?.click()}>
              <IconUpload size={17} />
              <span>Drop or choose files</span>
            </button>
          ) : (
            <div class="mini-tray__filled">
              <div class="mini-tray__meta">
                <span>
                  {formatCount(staged.length, 'file')} · {formatBytes(stagedBytes)}
                </span>
                <span class="mini-tray__links">
                  <button type="button" class="mini-link" onClick={() => inputRef.current?.click()}>
                    + Add
                  </button>
                  <button type="button" class="mini-link" onClick={() => controller.clearStaged()}>
                    Clear
                  </button>
                </span>
              </div>
              <div class="mini-tray__files">
                {staged.slice(0, 3).map((entry) => (
                  <span class="mini-file" key={entry.id} title={entry.file.name}>
                    <span class="file-badge file-badge--tiny" aria-hidden="true">
                      {fileBadge(entry.file.name)}
                    </span>
                    <span class="mini-file__name">{entry.file.name}</span>
                  </span>
                ))}
                {staged.length > 3 && <span class="mini-file mini-file--more">+{staged.length - 3} more</span>}
              </div>
            </div>
          )}
          <button
            type="button"
            class="btn btn--primary btn--small mini-send"
            disabled={!selected || selected.auth !== 'verified' || staged.length === 0}
            onClick={() => controller.sendStaged()}
          >
            <IconArrowRight size={15} />
            {selected ? `Send to ${selected.name}` : 'Pick a device above'}
          </button>
        </section>

        <section class="mini__transfers" aria-label="Transfers">
          {transfers.length === 0 ? (
            <p class="mini__hint mini__hint--center">Transfers show up here.</p>
          ) : (
            transfers.slice(0, 4).map((batch) => <MiniTransfer key={batch.id} batch={batch} />)
          )}
        </section>
      </div>

      {dragging && (
        <div class="tray__veil mini__veil" aria-hidden="true">
          <IconUpload size={26} />
          <span>Drop to add</span>
        </div>
      )}
    </div>
  );
}
