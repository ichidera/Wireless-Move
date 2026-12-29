import { useEffect, useState } from 'preact/hooks';
import { controller } from '../../app/controller';
import { useAppState } from '../../app/store';
import { normalizeRoomCode } from '../../core/ids';
import { looksLikeShortCode, normalizeShortCode, shortCodeTimeLeft } from '../../core/short-code';
import { copyText } from '../../features/clipboard';
import { IconCheck, IconCopy, IconLink, IconQr, IconRefresh } from '../icons';
import { QrCode } from '../QrCode';
import { Modal } from './Modal';

const COPIED_RESET_MS = 1_800;
const ROOM_CODE_ERROR = 'Room codes are six letters and numbers, like K7Q2M9.';
const SHORT_CODE_ERROR = 'Pairing codes are six digits, like 482913.';

export function RoomModal() {
  const room = useAppState((state) => state.room);
  const [codeInput, setCodeInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<'code' | 'link' | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const shareLink = room.code
    ? `${window.location.origin}${window.location.pathname}${window.location.search}#${room.short ? 'pair' : 'room'}=${room.code}`
    : '';

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(null), COPIED_RESET_MS);
    return () => window.clearTimeout(timer);
  }, [copied]);

  useEffect(() => {
    if (!room.short || room.expiresAt === null) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [room.short, room.expiresAt]);

  const copy = async (kind: 'code' | 'link') => {
    if (!room.code) return;
    const value = kind === 'code' ? room.code : shareLink;
    const ok = await copyText(value);
    if (ok) setCopied(kind);
    else controller.toast('Copying was blocked. Select the text and copy it by hand.', 'error');
  };

  const refreshCode = () => {
    if (room.short) void controller.createTemporaryRoom();
    else void controller.createPrivateRoom();
  };

  const submitJoin = async (event: Event) => {
    event.preventDefault();
    const raw = codeInput.trim();
    if (looksLikeShortCode(raw)) {
      if (!normalizeShortCode(raw)) {
        setJoinError(SHORT_CODE_ERROR);
        return;
      }
    } else if (!normalizeRoomCode(raw)) {
      setJoinError(ROOM_CODE_ERROR);
      return;
    }
    setJoinError(null);
    setBusy(true);
    const isShort = normalizeShortCode(raw) !== null;
    const roomCode = isShort ? null : normalizeRoomCode(raw);
    const joined = await controller.joinCodeRoom(raw);
    setBusy(false);
    if (joined) {
      setCodeInput('');
      if (!isShort && roomCode) controller.toast(`Joined room ${roomCode}.`, 'success');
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
                A private room gives you a six-character code, a link and a QR code. Need something quicker? A
                six-digit code opens a temporary room and expires after ten minutes on the device that created
                it.
              </p>
            </div>
            <div class="room-panel__actions">
              <button type="button" class="btn btn--primary" onClick={() => void controller.createPrivateRoom()}>
                <IconQr size={17} /> Open a private room
              </button>
              <button type="button" class="btn btn--ghost" onClick={() => void controller.createTemporaryRoom()}>
                Create a 6-digit room
              </button>
            </div>
          </div>
          {room.notice && <p class="form-note">{room.notice}</p>}
        </>
      ) : (
        <>
          <p class="modal__lede">
            {room.short
              ? 'Temporary room — share this six-digit code, link or QR with the other device.'
              : 'Share this code, link or QR with the other device.'}
          </p>
          <div class={`room-code ${room.short ? 'room-code--short' : ''}`}>
            <div class="room-code__digits" aria-label={`Room code ${room.code ?? ''}`}>
              <span class="room-code__half">{room.code?.slice(0, 3)}</span>
              <span class="room-code__gap" aria-hidden="true">
                ·
              </span>
              <span class="room-code__half">{room.code?.slice(3)}</span>
            </div>
            {room.short && (
              <p class={`short-expiry ${room.expiresAt !== null ? 'short-expiry--host' : ''}`}>
                {room.expiresAt !== null
                  ? shortCodeTimeLeft(room.expiresAt, now)
                  : 'The creating device expires this code after ten minutes.'}
              </p>
            )}
            <div class="room-code__actions">
              <button type="button" class="btn btn--small btn--ghost" onClick={() => void copy('code')}>
                {copied === 'code' ? <IconCheck size={15} /> : <IconCopy size={15} />}{' '}
                {copied === 'code' ? 'Copied' : 'Copy code'}
              </button>
              <button type="button" class="btn btn--small btn--ghost" onClick={() => void copy('link')}>
                {copied === 'link' ? <IconCheck size={15} /> : <IconLink size={15} />}{' '}
                {copied === 'link' ? 'Copied' : 'Copy link'}
              </button>
              <button type="button" class="btn btn--small btn--quiet" onClick={refreshCode}>
                <IconRefresh size={15} /> New code
              </button>
              {!room.short && (
                <button
                  type="button"
                  class="btn btn--small btn--quiet"
                  onClick={() => void controller.createTemporaryRoom()}
                >
                  Create a 6-digit room
                </button>
              )}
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
          <span class="field__label">Join with a room or pairing code</span>
          <div class="field__row">
            <input
              class="input input--code"
              type="text"
              autoCapitalize="characters"
              autoComplete="off"
              spellcheck={false}
              placeholder="K7Q2M9 or 482 913"
              maxLength={12}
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
