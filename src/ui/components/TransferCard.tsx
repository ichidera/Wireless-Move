import { controller } from '../../app/controller';
import { useAppState } from '../../app/store';
import { formatBytes, formatCount, formatDuration, formatSpeed } from '../../core/format';
import {
  isFinalTransferStatus,
  type TransferBatchView,
  type TransferFileView,
  type TransferStatus,
} from '../../transfer/transfer-manager';
import {
  IconArrowDownLeft,
  IconArrowUpRight,
  IconCheck,
  IconDownload,
  IconShare,
  IconX,
} from '../icons';

type Tone = 'accent' | 'neutral' | 'success' | 'warn' | 'danger';

const STATUS_LABEL: Record<TransferStatus, { label: string; tone: Tone }> = {
  queued: { label: 'Queued', tone: 'neutral' },
  asking: { label: 'Knocking', tone: 'warn' },
  incoming: { label: 'For you', tone: 'accent' },
  transferring: { label: 'In transit', tone: 'accent' },
  confirming: { label: 'Checking', tone: 'warn' },
  done: { label: 'Delivered', tone: 'success' },
  declined: { label: 'Declined', tone: 'neutral' },
  canceled: { label: 'Canceled', tone: 'neutral' },
  failed: { label: 'Not delivered', tone: 'danger' },
};

const ACTIVE_STATUSES: ReadonlySet<TransferStatus> = new Set(['queued', 'asking', 'transferring', 'confirming']);

function percentOf(batch: TransferBatchView): number {
  if (batch.totalBytes <= 0) return batch.status === 'done' ? 100 : 0;
  return Math.min(100, Math.floor((batch.transferredBytes / batch.totalBytes) * 100));
}

function etaSeconds(batch: TransferBatchView): number | null {
  if (batch.bytesPerSec <= 0) return null;
  const remaining = Math.max(0, batch.totalBytes - batch.transferredBytes);
  return Math.ceil(remaining / batch.bytesPerSec);
}

function stampFor(batch: TransferBatchView): { label: string; tone: Tone } {
  if (batch.status === 'done' && batch.direction === 'in') return { label: 'Arrived', tone: 'success' };
  if (batch.status === 'declined' && batch.direction === 'in') return { label: 'Declined', tone: 'neutral' };
  return STATUS_LABEL[batch.status];
}

function FileLine({ file }: { file: TransferFileView }) {
  const state = file.status;
  return (
    <li class={`transfer-file transfer-file--${state}`}>
      <span class="transfer-file__mark" aria-hidden="true">
        {state === 'done' ? (
          <IconCheck size={13} />
        ) : state === 'failed' || state === 'canceled' ? (
          <IconX size={13} />
        ) : state === 'transferring' ? (
          <span class="transfer-file__pulse" />
        ) : (
          <span class="transfer-file__dash" />
        )}
      </span>
      <span class="transfer-file__name" title={file.name}>
        {file.name}
      </span>
      <span class="transfer-file__size">{formatBytes(file.size)}</span>
    </li>
  );
}

export function TransferCard({ batch }: { batch: TransferBatchView }) {
  const autoSave = useAppState((state) => state.prefs.autoSave);
  const out = batch.direction === 'out';
  const stamp = stampFor(batch);
  const percent = percentOf(batch);
  const active = ACTIVE_STATUSES.has(batch.status);
  const finshed = isFinalTransferStatus(batch.status);
  const inboundDone = batch.status === 'done' && !out;

  const fileSummary = `${formatCount(batch.files.length, 'file')} · ${formatBytes(batch.totalBytes)}`;
  const title = out ? `To ${batch.peerName}` : `From ${batch.peerName}`;
  const showProgress = active || batch.status === 'done';
  const progressTone = batch.status === 'done' ? 'success' : 'accent';

  const progressLabel =
    batch.status === 'asking'
      ? `Waiting for ${batch.peerName} to accept…`
      : batch.status === 'queued'
        ? 'Waiting for the batch ahead to finish.'
        : batch.status === 'confirming'
          ? 'Checking that every byte arrived…'
          : batch.status === 'transferring'
            ? [
                `${out ? 'Sending' : 'Receiving'} ${percent}%`,
                batch.bytesPerSec > 0 ? formatSpeed(batch.bytesPerSec) : null,
                etaSeconds(batch) !== null ? `${formatDuration(etaSeconds(batch) ?? 0)} left` : null,
              ]
                .filter(Boolean)
                .join(' · ')
            : out
              ? `Delivered to ${batch.peerName}.`
              : `Arrived from ${batch.peerName}.`;

  return (
    <article
      class={`transfer-card ${batch.status === 'incoming' ? 'transfer-card--incoming' : ''} ${
        finshed ? 'transfer-card--final' : ''
      }`}
    >
      <header class="transfer-card__head">
        <span class={`transfer-glyph ${out ? 'transfer-glyph--out' : 'transfer-glyph--in'}`} aria-hidden="true">
          {out ? <IconArrowUpRight size={18} /> : <IconArrowDownLeft size={18} />}
        </span>
        <div class="transfer-card__title-wrap">
          <h3 class="transfer-card__title">{title}</h3>
          <p class="transfer-card__sub">{fileSummary}</p>
        </div>
        <span class={`stamp stamp--${stamp.tone}`}>{stamp.label}</span>
      </header>

      {batch.status === 'incoming' && (
        <p class="transfer-card__lead">
          <strong>{batch.peerName}</strong> wants to send you {formatCount(batch.files.length, 'file')}.
        </p>
      )}

      {batch.status === 'failed' && batch.error && <p class="transfer-card__error">{batch.error}</p>}

      {batch.status === 'declined' && (
        <p class="transfer-card__note">
          {out ? `${batch.peerName} declined these files.` : 'You declined these files.'}
        </p>
      )}
      {batch.status === 'canceled' && <p class="transfer-card__note">Stopped before the last byte.</p>}

      {showProgress && (
        <div class="transfer-progress">
          <div
            class={`progress progress--${progressTone} ${
              batch.status === 'asking' || batch.status === 'queued' || batch.status === 'confirming'
                ? 'progress--waiting'
                : ''
            }`}
            role="progressbar"
            aria-label={title}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
          >
            <span class="progress__fill" style={{ width: `${percent}%` }} />
          </div>
          <p class="transfer-progress__label">{progressLabel}</p>
        </div>
      )}

      {batch.status !== 'incoming' && batch.files.length > 0 && batch.status !== 'declined' && (
        <ul class="transfer-files">
          {batch.files.map((file) => (
            <FileLine key={file.id} file={file} />
          ))}
        </ul>
      )}

      {batch.status === 'incoming' && (
        <ul class="transfer-files transfer-files--preview">
          {batch.files.map((file) => (
            <FileLine key={file.id} file={file} />
          ))}
        </ul>
      )}

      <footer class="transfer-card__actions">
        {batch.status === 'incoming' && (
          <>
            <button
              type="button"
              class="btn btn--primary btn--small"
              onClick={() => controller.acceptIncoming(batch.id)}
            >
              <IconCheck size={16} /> Accept {formatCount(batch.files.length, 'file')}
            </button>
            <button
              type="button"
              class="btn btn--ghost btn--small"
              onClick={() => controller.declineIncoming(batch.id)}
            >
              Decline
            </button>
          </>
        )}

        {active && (
          <button
            type="button"
            class="btn btn--quiet btn--small"
            onClick={() => controller.cancelTransfer(batch.id)}
          >
            Cancel
          </button>
        )}

        {inboundDone && (
          <>
            <button
              type="button"
              class="btn btn--primary btn--small"
              onClick={() => controller.saveTransferFiles(batch.id)}
            >
              <IconDownload size={16} />{' '}
              {autoSave ? 'Save again' : batch.files.length > 1 ? 'Save files' : 'Save file'}
            </button>
            {controller.canShareTransfer(batch.id) && (
              <button
                type="button"
                class="btn btn--ghost btn--small"
                onClick={() => void controller.shareTransfer(batch.id)}
              >
                <IconShare size={15} /> Share
              </button>
            )}
            <button
              type="button"
              class="btn btn--quiet btn--small transfer-card__dismiss"
              onClick={() => controller.dismissTransfer(batch.id)}
            >
              Dismiss
            </button>
          </>
        )}

        {finshed && !inboundDone && (
          <button
            type="button"
            class="btn btn--quiet btn--small transfer-card__dismiss"
            onClick={() => controller.dismissTransfer(batch.id)}
          >
            Dismiss
          </button>
        )}
      </footer>
    </article>
  );
}
