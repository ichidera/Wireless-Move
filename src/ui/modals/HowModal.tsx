import { controller } from '../../app/controller';
import { IconLock, IconPip, IconQr, IconWifi } from '../icons';
import { Modal } from './Modal';

const STEPS: ReadonlyArray<{ title: string; text: string }> = [
  {
    title: 'Open it on both devices',
    text: 'Keep this page open on the device you’re sending from and the one you’re sending to. On the same Wi-Fi they find each other automatically in the Nearby room.',
  },
  {
    title: 'Pick a device and pile on files',
    text: 'Tap the device you want in the list. Drag files into the tray — photos, folders’ worth of documents, big videos — then hit Send.',
  },
  {
    title: 'Watch them go straight across',
    text: 'Files stream directly from browser to browser over an encrypted WebRTC channel. The other device accepts (unless you’ve turned that off), and that’s it.',
  },
];

export function HowModal() {
  return (
    <Modal title="How it works" eyebrow="A short field guide" onClose={() => controller.closeModal()} wide>
      <p class="modal__lede">
        Wireless Move is a courier that never leaves the building. Everything goes device-to-device across
        your own network.
      </p>

      <ol class="how-steps">
        {STEPS.map((step, index) => (
          <li class="how-step" key={step.title}>
            <span class="how-step__num">{index + 1}</span>
            <div>
              <p class="how-step__title">{step.title}</p>
              <p class="modal__text">{step.text}</p>
            </div>
          </li>
        ))}
      </ol>

      <div class="how-grid">
        <div class="how-card">
          <IconWifi size={20} />
          <p class="how-card__title">Nearby &amp; private rooms</p>
          <p class="modal__text">
            “Nearby” groups devices sharing the same network. A private room gives you a six-character code
            and link. Signaling messages hop through public MQTT relays, sealed with a key derived from the
            room — relays only see ciphertext.
          </p>
        </div>
        <div class="how-card">
          <IconQr size={20} />
          <p class="how-card__title">No internet? Pair offline</p>
          <p class="modal__text">
            One device shows an invite QR, the other shows a reply. The codes carry connection details, and
            the two devices link directly over the local network. No relay is touched.
          </p>
        </div>
        <div class="how-card">
          <IconLock size={20} />
          <p class="how-card__title">Nothing is stored</p>
          <p class="modal__text">
            No accounts, no uploads, no copies on a server. Received files live in this tab until you dismiss
            them, and are saved only when you say so (or automatically, if you prefer).
          </p>
        </div>
        <div class="how-card">
          <IconPip size={20} />
          <p class="how-card__title">Keep it handy</p>
          <p class="modal__text">
            The screen wake lock keeps the tab lit during a transfer. The corner button opens a live mini
            window — always on top in Chrome and Edge, or as a compact popup elsewhere — while you work.
            Install it from the browser menu to use it offline any time.
          </p>
        </div>
      </div>

      <p class="form-note">
        Both devices need to support WebRTC (any current Chrome, Edge, Firefox, or Safari) and be able to
        reach each other on the network. Some corporate or guest Wi-Fi blocks device-to-device traffic.
      </p>
    </Modal>
  );
}
