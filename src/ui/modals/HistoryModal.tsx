import { controller } from '../../app/controller';
import { useAppState } from '../../app/store';
import { formatBytes, formatCount } from '../../core/format';
import type { TransferHistoryEntry } from '../../transfer/history';
import { IconArrowDownLeft, IconArrowUpRight, IconHistory } from '../icons';
import { Modal } from './Modal';

function statusLabel(entry: TransferHistoryEntry): string {
  switch (entry.status) {
    case 'done':
      return entry.direction === 'in' ? 'Received' : 'Delivered';
    case 'declined':
      return entry.direction === 'out' ? 'Declined' : 'You declined';
    case 'canceled':
      return 'Canceled';
    case 'failed':
      return 'Failed';
  }
}

function formatWhen(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return new Date(timestamp).toISOString();
  }
}

function filePreview(entry: TransferHistoryEntry): string {
  const names = entry.files.map((file) => file.name);
  const remaining = entry.fileCount - names.length;
  if (names.length === 0) return '';
  return `${names.join(' · ')}${remaining > 0 ? ` · +${remaining} more` : ''}`;
}

export function HistoryModal() {
  const history = useAppState((state) => state.history);

  return (
    <Modal title="Transfer history" eyebrow="Delivery log" onClose={() => controller.closeModal()} wide>
      {history.length === 0 ? (
        <div class="history-empty">
          <span class="history-empty__icon" aria-hidden="true">
            <IconHistory size={26} />
          </span>
          <p class="history-empty__title">No finished transfers yet.</p>
          <p class="modal__text">
            Delivered, received, declined, and canceled transfers will appear here. File contents are never
            saved — only names, sizes, and who was on the other end.
          </p>
        </div>
      ) : (
        <>
          <p class="modal__lede">
            The last {formatCount(history.length, 'finished transfer')} on this device. Only file names, sizes, and
            delivery details are stored — never the files themselves.
          </p>
          <ul class="history-list">
            {history.map((entry) => {
              const preview = filePreview(entry);
              return (
                <li class="history-item" key={entry.id} data-history-id={entry.id}>
                  <span class={`history-item__icon history-item__icon--${entry.direction}`} aria-hidden="true">
                    {entry.direction === 'in' ? <IconArrowDownLeft size={18} /> : <IconArrowUpRight size={18} />}
                  </span>
                  <div class="history-item__body">
                    <div class="history-item__top">
                      <span class={`history-item__status history-item__status--${entry.status}`}>
                        {statusLabel(entry)}
                      </span>
                      <span class="history-item__when">{formatWhen(entry.finishedAt)}</span>
                    </div>
                    <p class="history-item__title">
                      {entry.direction === 'in' ? `From ${entry.peerName}` : `To ${entry.peerName}`}
                    </p>
                    <p class="history-item__meta">
                      {formatCount(entry.fileCount, 'file')} · {formatBytes(entry.totalBytes)}
                      {entry.peerTrusted ? ' · Trusted device' : ''}
                    </p>
                    {preview && <p class="history-item__files">{preview}</p>}
                    {entry.error && <p class="history-item__error">{entry.error}</p>}
                  </div>
                </li>
              );
            })}
          </ul>
          <div class="history-actions">
            <button
              type="button"
              class="btn btn--ghost btn--small"
              onClick={() => void controller.clearHistory()}
            >
              Clear history
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
