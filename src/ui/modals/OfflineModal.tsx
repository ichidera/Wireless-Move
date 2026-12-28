import { useEffect, useRef, useState } from 'preact/hooks';
import { controller } from '../../app/controller';
import { useAppState } from '../../app/store';
import { copyText } from '../../features/clipboard';
import { IconArrowRight, IconCamera, IconCheck, IconCopy } from '../icons';
import { QrCode } from '../QrCode';
import { QrScanner } from '../QrScanner';
import { Modal } from './Modal';

type Role = 'host' | 'guest';

const AUTO_CLOSE_MS = 1_200;
const COPIED_RESET_MS = 1_800;

export function OfflineModal() {
  const peers = useAppState((state) => state.peers);
  const [role, setRole] = useState<Role | null>(null);
  const [hostCode, setHostCode] = useState<string | null>(null);
  const [guestReply, setGuestReply] = useState<string | null>(null);
  const [pasteValue, setPasteValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [paired, setPaired] = useState(false);
  const [copied, setCopied] = useState(false);

  const baselineOffline = useRef(0);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const offlineConnected = peers.filter((peer) => peer.source === 'offline' && peer.state === 'connected').length;

  useEffect(() => {
    baselineOffline.current = offlineConnected;
    // Baseline is only captured when the modal opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (role && !paired && offlineConnected > baselineOffline.current) {
      setPaired(true);
      setScanning(false);
      closeTimer.current = setTimeout(() => controller.closeModal(), AUTO_CLOSE_MS);
    }
  }, [offlineConnected, role, paired]);

  useEffect(
    () => () => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), COPIED_RESET_MS);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const reset = () => {
    controller.cancelOfflinePairing();
    setRole(null);
    setHostCode(null);
    setGuestReply(null);
    setPasteValue('');
    setError(null);
    setBusy(false);
    setScanning(false);
    setPaired(false);
  };

  const startHost = async () => {
    reset();
    setRole('host');
    setBusy(true);
    try {
      const code = await controller.createOfflineInvite();
      setHostCode(code);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not create an invite.');
      setRole(null);
    } finally {
      setBusy(false);
    }
  };

  const submitHostReply = async (reply?: string) => {
    const code = (reply ?? pasteValue).trim();
    if (!code) {
      setError('Paste the reply code from the other device first.');
      return;
    }
    setError(null);
    setScanning(false);
    setBusy(true);
    try {
      await controller.submitOfflineReply(code);
    } catch (caught) {
      if (!paired) setError(caught instanceof Error ? caught.message : 'The devices did not connect.');
    } finally {
      setBusy(false);
    }
  };

  const startGuest = () => {
    reset();
    setRole('guest');
  };

  const submitInvite = async (invite?: string) => {
    const code = (invite ?? pasteValue).trim();
    if (!code) {
      setError('Paste the invite code or scan its QR first.');
      return;
    }
    setError(null);
    setScanning(false);
    setBusy(true);
    try {
      const reply = await controller.acceptOfflineInvite(code);
      setGuestReply(reply);
      setPasteValue('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'That code could not be used.');
    } finally {
      setBusy(false);
    }
  };

  const restartGuest = () => {
    controller.cancelOfflinePairing();
    setGuestReply(null);
    setPasteValue('');
    setError(null);
  };

  const handleScan = (text: string) => {
    setScanning(false);
    if (role === 'host' && hostCode) void submitHostReply(text);
    else if (role === 'guest' && !guestReply) void submitInvite(text);
  };

  const copy = async (text: string) => {
    const ok = await copyText(text);
    if (ok) setCopied(true);
    else setError('Copying was blocked. Select the code and copy it by hand.');
  };

  const title = paired
    ? 'Paired!'
    : role === 'host'
      ? 'Invite from this device'
      : role === 'guest'
        ? 'Join an invite'
        : 'Pair without internet';
  const eyebrow = paired
    ? 'Direct line'
    : role === 'host'
      ? 'First device · step by step'
      : role === 'guest'
        ? 'Second device · step by step'
        : 'No relays needed';

  return (
    <Modal title={title} eyebrow={eyebrow} onClose={() => controller.closeModal()} wide>
      {paired ? (
        <div class="paired">
          <span class="paired__mark">
            <IconCheck size={34} />
          </span>
          <p class="paired__title">The devices are talking directly.</p>
          <p class="modal__text">
            Nothing touched the internet. Close this and drop some files in the tray to send.
          </p>
          <button type="button" class="btn btn--primary" onClick={() => controller.closeModal()}>
            Start sending
          </button>
        </div>
      ) : !role ? (
        <>
          <p class="modal__lede">
            No Wi-Fi with internet? No problem. One device shows a code, the other answers, and the two
            connect straight over the local network.
          </p>
          {error && (
            <p class="form-error" role="alert">
              {error}
            </p>
          )}
          <div class="pair-choices">
            <button type="button" class="pair-choice" onClick={() => void startHost()} disabled={busy}>
              <span class="pair-choice__num">A</span>
              <span class="pair-choice__title">Start on this device</span>
              <span class="pair-choice__text">Show an invite code or QR for the other device to scan.</span>
              <span class="pair-choice__go">
                Create an invite <IconArrowRight size={16} />
              </span>
            </button>
            <button type="button" class="pair-choice" onClick={startGuest} disabled={busy}>
              <span class="pair-choice__num">B</span>
              <span class="pair-choice__title">I have an invite</span>
              <span class="pair-choice__text">Scan the invite from the first device, then show your reply back.</span>
              <span class="pair-choice__go">
                Join an invite <IconArrowRight size={16} />
              </span>
            </button>
          </div>
          <p class="form-note">
            Both devices need to be on the same Wi-Fi or hotspot. Nothing leaves your local network.
          </p>
        </>
      ) : role === 'host' ? (
        hostCode ? (
          <>
            <div class="pair-step">
              <span class="pair-step__num">1</span>
              <div>
                <p class="pair-step__title">Let the other device scan this invite</p>
                <p class="modal__text">
                  On the other device choose <strong>Pair offline → I have an invite</strong>, then scan this QR
                  or paste the code.
                </p>
              </div>
            </div>
            <div class="pair-share">
              <div class="qr-frame">
                <QrCode value={hostCode} label="Offline pairing invite QR code" errorCorrection="L" />
              </div>
              <div class="pair-share__code">
                <p class="mono pair-code" title={hostCode}>
                  {hostCode}
                </p>
                <button type="button" class="btn btn--small btn--ghost" onClick={() => void copy(hostCode)}>
                  {copied ? <IconCheck size={15} /> : <IconCopy size={15} />}{' '}
                  {copied ? 'Copied' : 'Copy invite code'}
                </button>
              </div>
            </div>

            <div class="pair-step">
              <span class="pair-step__num">2</span>
              <div>
                <p class="pair-step__title">Bring their reply back here</p>
                <p class="modal__text">Paste the reply code they show you, or scan their reply QR.</p>
              </div>
            </div>
            <textarea
              class="input textarea"
              rows={3}
              placeholder="WM1… reply code"
              spellcheck={false}
              autoComplete="off"
              value={pasteValue}
              aria-label="Reply code from the other device"
              onInput={(event) => setPasteValue((event.currentTarget as HTMLTextAreaElement).value)}
            />
            {error && (
              <p class="form-error" role="alert">
                {error}
              </p>
            )}
            <div class="button-row">
              <button
                type="button"
                class="btn btn--primary"
                disabled={busy || !pasteValue.trim()}
                onClick={() => void submitHostReply()}
              >
                {busy ? 'Connecting…' : 'Pair devices'}
              </button>
              <button type="button" class="btn btn--ghost" disabled={busy} onClick={() => setScanning(true)}>
                <IconCamera size={16} /> Scan reply QR
              </button>
              <button type="button" class="btn btn--quiet" disabled={busy} onClick={reset}>
                Start over
              </button>
            </div>
          </>
        ) : (
          <div class="pair-loading" role="status">
            <span class="spinner" aria-hidden="true" /> Preparing an invite…
          </div>
        )
      ) : guestReply ? (
        <>
          <div class="pair-step">
            <span class="pair-step__num">1</span>
            <div>
              <p class="pair-step__title">Show this reply to the first device</p>
              <p class="modal__text">
                On the device that created the invite, scan this QR or paste the code. You’ll connect the moment
                they do.
              </p>
            </div>
          </div>
          <div class="pair-share">
            <div class="qr-frame">
              <QrCode value={guestReply} label="Offline pairing reply QR code" errorCorrection="L" />
            </div>
            <div class="pair-share__code">
              <p class="mono pair-code" title={guestReply}>
                {guestReply}
              </p>
              <button type="button" class="btn btn--small btn--ghost" onClick={() => void copy(guestReply)}>
                {copied ? <IconCheck size={15} /> : <IconCopy size={15} />}{' '}
                {copied ? 'Copied' : 'Copy reply code'}
              </button>
            </div>
          </div>
          <div class="pair-waiting" role="status">
            <span class="spinner" aria-hidden="true" /> Waiting for the other device to finish…
          </div>
          <div class="button-row">
            <button type="button" class="btn btn--quiet" onClick={restartGuest}>
              Start over
            </button>
          </div>
        </>
      ) : (
        <>
          <div class="pair-step">
            <span class="pair-step__num">1</span>
            <div>
              <p class="pair-step__title">Feed me the invite from the first device</p>
              <p class="modal__text">Scan its QR with your camera, or paste the invite code below.</p>
            </div>
          </div>
          <textarea
            class="input textarea"
            rows={3}
            placeholder="WM1… invite code"
            spellcheck={false}
            autoComplete="off"
            value={pasteValue}
            data-autofocus
            aria-label="Invite code from the first device"
            onInput={(event) => setPasteValue((event.currentTarget as HTMLTextAreaElement).value)}
          />
          {error && (
            <p class="form-error" role="alert">
              {error}
            </p>
          )}
          <div class="button-row">
            <button
              type="button"
              class="btn btn--primary"
              disabled={busy || !pasteValue.trim()}
              onClick={() => void submitInvite()}
            >
              {busy ? 'Building your reply…' : 'Create reply'}
            </button>
            <button type="button" class="btn btn--ghost" disabled={busy} onClick={() => setScanning(true)}>
              <IconCamera size={16} /> Scan invite QR
            </button>
            <button type="button" class="btn btn--quiet" disabled={busy} onClick={reset}>
              Back
            </button>
          </div>
        </>
      )}

      {scanning && <QrScanner onResult={handleScan} onClose={() => setScanning(false)} />}
    </Modal>
  );
}
