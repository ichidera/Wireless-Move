import { useEffect, useRef } from 'preact/hooks';
import { controller } from '../../app/controller';
import { useAppState } from '../../app/store';
import { isFinalTransferStatus } from '../../transfer/transfer-manager';
import { TransferCard } from './TransferCard';

export function TransferSection() {
  const transfers = useAppState((state) => state.transfers);
  const listRef = useRef<HTMLUListElement>(null);
  const seenIncoming = useRef(new Set<string>());

  // Bring a newly arrived request into view; it may land below the fold.
  useEffect(() => {
    const incoming = transfers.find((batch) => batch.status === 'incoming' && !seenIncoming.current.has(batch.id));
    if (!incoming) return;
    seenIncoming.current.add(incoming.id);
    const card = listRef.current?.querySelector(`[data-batch-id="${incoming.id}"]`);
    if (!(card instanceof HTMLElement)) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    card.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
  }, [transfers]);

  if (transfers.length === 0) return null;

  const hasFinished = transfers.some((batch) => isFinalTransferStatus(batch.status));

  return (
    <section class="section" aria-labelledby="transfers-title">
      <div class="section__head">
        <h2 class="section__title" id="transfers-title">
          <span class="section__num">03</span> In transit
        </h2>
        {hasFinished && (
          <button
            type="button"
            class="btn btn--quiet btn--small"
            onClick={() => controller.clearFinishedTransfers()}
          >
            Clear finished
          </button>
        )}
      </div>
      <ul class="transfers" ref={listRef}>
        {transfers.map((batch) => (
          <li key={batch.id} data-batch-id={batch.id}>
            <TransferCard batch={batch} />
          </li>
        ))}
      </ul>
    </section>
  );
}
