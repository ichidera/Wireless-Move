import { IconCheck } from '../icons';

function Postmark() {
  return (
    <svg class="postmark" viewBox="0 0 180 180" aria-hidden="true" focusable="false">
      <defs>
        <path
          id="postmark-ring"
          d="M90,90 m-65,0 a65,65 0 1,1 130,0 a65,65 0 1,1 -130,0"
        />
      </defs>
      <circle cx="90" cy="90" r="84" fill="none" stroke="currentColor" stroke-width="1.75" />
      <circle cx="90" cy="90" r="58" fill="none" stroke="currentColor" stroke-width="1.75" />
      <circle
        cx="90"
        cy="90"
        r="51"
        fill="none"
        stroke="currentColor"
        stroke-width="0.9"
        stroke-dasharray="1.5 4"
      />
      <text class="postmark__ring">
        <textPath href="#postmark-ring" startOffset="0">
          WIRELESS MOVE · LOCAL DESPATCH · NO CLOUDS · NO UPLOADS ·
        </textPath>
      </text>
      <text x="90" y="91" text-anchor="middle" class="postmark__big">
        WM
      </text>
      <text x="90" y="109" text-anchor="middle" class="postmark__small">
        LOCAL POST
      </text>
      <path d="M60 118h60" stroke="currentColor" stroke-width="1.1" />
      <path d="M48 128h84M54 136h72" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" />
    </svg>
  );
}

export function Hero() {
  return (
    <section class="hero" aria-labelledby="hero-title">
      <div class="hero__copy">
        <p class="eyebrow">Private line · no clouds · no accounts</p>
        <h1 class="hero__title" id="hero-title">
          Send it <em>across the room.</em>
        </h1>
      </div>
      <div class="hero__aside">
        <p class="hero__lede">
          Pick a device, pile on the files, and watch them fly straight over your own network. Nothing is
          uploaded, nothing is stored.
        </p>
        <ul class="hero__ticks">
          <li>
            <IconCheck size={15} /> Direct device-to-device
          </li>
          <li>
            <IconCheck size={15} /> No uploads or accounts
          </li>
          <li>
            <IconCheck size={15} /> Pairs offline with a QR code
          </li>
        </ul>
      </div>
      <Postmark />
    </section>
  );
}
