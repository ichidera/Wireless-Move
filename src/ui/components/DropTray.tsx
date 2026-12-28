import { useRef, useState } from 'preact/hooks';
import { controller } from '../../app/controller';
import { useAppState } from '../../app/store';
import { formatBytes, formatCount } from '../../core/format';
import { fileBadge } from '../file-badge';
import { IconArrowRight, IconPlus, IconUpload, IconX } from '../icons';

export function DropTray() {
  const staged = useAppState((state) => state.staged);
  const peers = useAppState((state) => state.peers);
  const selectedPeerId = useAppState((state) => state.selectedPeerId);
  const inputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const [dragging, setDragging] = useState(false);

  const connectedPeers = peers.filter((peer) => peer.state === 'connected');
  const selectedPeer = connectedPeers.find((peer) => peer.id === selectedPeerId) ?? null;
  const totalBytes = staged.reduce((sum, entry) => sum + entry.file.size, 0);

  const openPicker = () => inputRef.current?.click();

  const handleInput = (event: Event) => {
    const input = event.currentTarget as HTMLInputElement;
    if (input.files && input.files.length > 0) controller.stageFiles(Array.from(input.files));
    input.value = '';
  };

  const handleDragEnter = (event: DragEvent) => {
    event.preventDefault();
    if (!event.dataTransfer?.types.includes('Files')) return;
    dragDepth.current += 1;
    setDragging(true);
  };

  const handleDragOver = (event: DragEvent) => {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (event: DragEvent) => {
    event.preventDefault();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  };

  const handleDrop = (event: DragEvent) => {
    event.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    const files = event.dataTransfer?.files;
    if (files && files.length > 0) controller.stageFiles(Array.from(files));
  };

  return (
    <section class="section" aria-labelledby="tray-title">
      <div class="section__head">
        <h2 class="section__title" id="tray-title">
          <span class="section__num">02</span> The tray
        </h2>
        {staged.length > 0 && (
          <span class="section__meta">
            {formatCount(staged.length, 'file')} · {formatBytes(totalBytes)}
          </span>
        )}
      </div>

      <div
        class={`tray ${dragging ? 'is-dragging' : ''} ${staged.length > 0 ? 'tray--filled' : ''}`}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <input
          ref={inputRef}
          class="visually-hidden"
          type="file"
          multiple
          tabIndex={-1}
          aria-hidden="true"
          onChange={handleInput}
        />

        {staged.length === 0 ? (
          <div
            class="tray__empty"
            role="button"
            tabIndex={0}
            aria-label="Add files to the tray"
            onClick={openPicker}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                openPicker();
              }
            }}
          >
            <span class="tray__glyph">
              <IconUpload size={30} />
            </span>
            <div class="tray__pitch">
              <p class="tray__title">Drop files here</p>
              <p class="tray__hint">
                Photos, documents, zips — any kind of file. Or <span class="link-look">browse this device</span>.
              </p>
            </div>
          </div>
        ) : (
          <>
            <div class="tray__bar">
              <p class="tray__bar-text">
                <strong>{formatCount(staged.length, 'file')}</strong> staged
                <span class="tray__sep">·</span>
                {formatBytes(totalBytes)}
              </p>
              <div class="tray__bar-actions">
                <button type="button" class="btn btn--small btn--ghost" onClick={openPicker}>
                  <IconPlus size={15} /> Add more
                </button>
                <button type="button" class="btn btn--small btn--quiet" onClick={() => controller.clearStaged()}>
                  Clear
                </button>
              </div>
            </div>
            <ul class="tray__list">
              {staged.map((entry) => (
                <li class="file-row" key={entry.id}>
                  <span class="file-badge" aria-hidden="true">
                    {fileBadge(entry.file.name)}
                  </span>
                  <span class="file-row__info">
                    <span class="file-row__name" title={entry.file.name}>
                      {entry.file.name}
                    </span>
                    <span class="file-row__meta">{formatBytes(entry.file.size)}</span>
                  </span>
                  <button
                    type="button"
                    class="icon-btn icon-btn--small"
                    aria-label={`Remove ${entry.file.name}`}
                    title="Remove"
                    onClick={() => controller.removeStagedFile(entry.id)}
                  >
                    <IconX size={16} />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}

        {dragging && (
          <div class="tray__veil" aria-hidden="true">
            <IconUpload size={28} />
            <span>Let it go</span>
          </div>
        )}
      </div>

      <div class="tray__send">
        <p class="tray__to">
          {selectedPeer ? (
            <>
              To: <strong>{selectedPeer.name}</strong>
              <span class="tray__to-note">over your local network</span>
            </>
          ) : connectedPeers.length > 1 ? (
            'Pick a device above to send to.'
          ) : (
            'Waiting for a device to connect…'
          )}
        </p>
        <button
          type="button"
          class="btn btn--primary btn--send"
          disabled={staged.length === 0 || !selectedPeer}
          onClick={() => controller.sendStaged()}
        >
          {staged.length > 0 ? `Send ${formatCount(staged.length, 'file')}` : 'Send files'}
          <IconArrowRight size={18} />
        </button>
      </div>
    </section>
  );
}
