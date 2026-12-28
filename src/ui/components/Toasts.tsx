import { controller } from '../../app/controller';
import { useAppState } from '../../app/store';
import { IconX } from '../icons';

export function Toasts() {
  const toasts = useAppState((state) => state.toasts);
  if (toasts.length === 0) return null;

  return (
    <div class="toasts" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} class={`toast toast--${toast.tone}`}>
          <span class="toast__dot" aria-hidden="true" />
          <p class="toast__message">{toast.message}</p>
          <button
            type="button"
            class="icon-btn icon-btn--small toast__close"
            aria-label="Dismiss notification"
            onClick={() => controller.dismissToast(toast.id)}
          >
            <IconX size={15} />
          </button>
        </div>
      ))}
    </div>
  );
}
