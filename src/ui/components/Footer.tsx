import { controller } from '../../app/controller';
import { useAppState } from '../../app/store';
import { IconHistory, Logo } from '../icons';

export function Footer() {
  const version = useAppState((state) => state.version);
  const installAvailable = useAppState((state) => state.installPromptAvailable);

  return (
    <footer class="footer">
      <div class="footer__brand">
        <Logo size={22} />
        <span>
          Wireless Move <span class="mono footer__version">v{version}</span>
        </span>
      </div>
      <p class="footer__note">
        Files travel directly between browsers. No upload, no account, no copy left on a server.
      </p>
      <div class="footer__links">
        {installAvailable && (
          <button type="button" class="btn btn--quiet btn--small" onClick={() => void controller.promptInstall()}>
            Install app
          </button>
        )}
        <button type="button" class="btn btn--quiet btn--small" onClick={() => controller.openModal('offline')}>
          Pair offline
        </button>
        <button type="button" class="btn btn--quiet btn--small" onClick={() => controller.openModal('room')}>
          Room &amp; QR
        </button>
        <button type="button" class="btn btn--quiet btn--small" onClick={() => controller.openModal('history')}>
          <IconHistory size={15} /> History
        </button>
      </div>
    </footer>
  );
}
