import { useEffect, useState } from 'preact/hooks';
import { controller } from '../../app/controller';
import { useAppState } from '../../app/store';
import { normalizeRoomCode } from '../../core/ids';
import { copyText } from '../../features/clipboard';
import { IconCheck, IconCopy, IconLink, IconQr, IconRefresh } from '../icons';
import { QrCode } from '../QrCode';
import { Modal } from './Modal';

const COPIED_RESET_MS = 1_800;

export function RoomModal() {
  const room = useAppState((state) => state.room);
  const [codeInput, setCodeInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<'code' | 'link' | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);

  const shareLink = room.code
    ? `${window.location.origin}${window.location.pathname}${window.location.search}#room=${room.code}`
    : '';

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(null), COPIED_RESET_MS);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copy = async (kind: 'code' | 'link') => {
    if (!room.code) return;
    const value = kind === 'code' ? room.code : shareLink;
    const ok = await copyText(value);
    if (ok) setCopied(kind);
    else controller.toast('Copying was blocked. Select the text and copy it by hand.', 'error');
  };

  const submitJoin = async (event: Event) => {
    event.preventDefault();
    const code = normalizeRoomCode(codeInput);
    if (!code) {
      setJoinError('Room codes are six letters and numbers, like K7Q2M9.');
      return;
    }
    setJoinError(null);
    setBusy(true);
    const joined = await controller.joinCodeRoom(code);
    setBusy(false);
    if (joined) {
      setCodeInput('');
      controller.toast(`Joined room ${code}.`, 'success');
    }
  };

  return (
    <Modal title="The room" eyebrow="Your line" onClose={() => controller.closeModal()}>
      {room.mode === 'nearby' ? (
        <>
          <p class="modal__lede">
            You’re in the <strong>Nearby</strong> room — anyone on this same network who opens Wireless Move
            lands here automatically.
          </p>
          <div class="room-panel">
            <div class="room-panel__text">
              <p class="room-panel__kicker">Want a line of your own?</p>
              <p class="modal__text">
                A private room gives you a six-character code, a link and a QR code to hand to the people you
                want on it.
              </p>
            </div>
            <button type="button" class="btn btn--primary" onClick={() => void controller.createPrivateRoom()}>
              <IconQr size={17} /> Open a private room
            </button>
          </div>
          {room.notice && <p class="form-note">{room.notice}</p>}
        </>
      ) : (
        <>
          <p class="modal__lede">Share this code, link or QR with the other device.</p>
          <div class="room-code">
            <div class="room-code__digits" aria-label={`Room code ${room.code ?? ''}`}>
              <span class="room-code__half">{room.code?.slice(0, 3)}</span>
              <span class="room-code__gap" aria-hidden="true">
                ·
              </span>
              <span class="room-code__half">{room.code?.slice(3)}</span>
            </div>
            <div class="room-code__actions">
              <button type="button" class="btn btn--small btn--ghost" onClick={() => void copy('code')}>
                {copied === 'code' ? <IconCheck size={15} /> : <IconCopy size={15} />}{' '}
                {copied === 'code' ? 'Copied' : 'Copy code'}
              </button>
              <button type="button" class="btn btn--small btn--ghost" onClick={() => void copy('link')}>
                {copied === 'link' ? <IconCheck size={15} /> : <IconLink size={15} />}{' '}
                {copied === 'link' ? 'Copied' : 'Copy link'}
              </button>
              <button
                type="button"
                class="btn btn--small btn--quiet"
                onClick={() => void controller.createPrivateRoom()}
              >
                <IconRefresh size={15} /> New code
              </button>
            </div>
          </div>

          <div class="room-share">
            <div class="qr-frame">
              <QrCode value={shareLink} label={`QR code to join room ${room.code ?? ''}`} />
            </div>
            <div class="room-share__side">
              <p class="modal__text">Scan with a phone camera, or open the link on the other device.</p>
              <p class="mono room-share__link">{shareLink}</p>
              <p class={`relay-line relay-line--${room.status}`}>
                <span class={`dot dot--${room.status}`} aria-hidden="true" />
                {room.status === 'online'
                  ? 'Relay connected — ready for other devices.'
                  : room.status === 'connecting'
                    ? 'Connecting to the relay…'
                    : 'Relay unreachable. Devices may still connect directly.'}
              </p>
              <button type="button" class="btn btn--small btn--quiet" onClick={() => void controller.goNearby()}>
                Back to Nearby
              </button>
              {room.notice && <p class="form-note">{room.notice}</p>}
            </div>
          </div>
        </>
      )}

      <hr class="rule" />

      <form class="join-form" onSubmit={submitJoin}>
        <label class="field">
          <span class="field__label">Join with a room code</span>
          <div class="field__row">
            <input
              class="input input--code"
              type="text"
              autoCapitalize="characters"
              autoComplete="off"
              spellcheck={false}
              placeholder="K7Q2M9"
              maxLength={10}
              value={codeInput}
              onInput={(event) => {
                setCodeInput((event.currentTarget as HTMLInputElement).value);
                setJoinError(null);
              }}
              aria-invalid={joinError ? 'true' : undefined}
              aria-describedby={joinError ? 'join-error' : undefined}
            />
            <button class="btn btn--ghost" type="submit" disabled={busy || codeInput.trim().length === 0}>
              {busy ? 'Joining…' : 'Join'}
            </button>
          </div>
          {joinError && (
            <span class="field__error" id="join-error" role="alert">
              {joinError}
            </span>
          )}
        </label>
      </form>

      <div class="offline-cta">
        <div>
          <p class="offline-cta__title">No internet at all?</p>
          <p class="modal__text">Skip the relays and pair the two devices with a QR code or a pasted code.</p>
        </div>
        <button type="button" class="btn btn--ghost btn--small" onClick={() => controller.openModal('offline')}>
          Pair offline
        </button>
      </div>
    </Modal>
  );
}
