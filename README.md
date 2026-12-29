# <img src="docs/assets/logo.svg" width="44" height="44" alt="Wireless Move logo" align="middle" /> Wireless Move

**Send files straight from one device to another — over your own network.**

![Wireless Move in the Paper theme, showing a completed transfer from Desk to Phone](docs/screenshots/app-paper.png)

Wireless Move is a small, installable app for moving multiple files between phones, tablets, laptops, and desktops. It runs as a static PWA in any modern browser and can also be packaged as a self-contained Android APK. Open it on both devices, pick a recipient, drop your files, and they travel directly over your local network. No accounts, no uploads, no cloud storage in the middle. Shipped features and future plans are tracked in [docs/ROADMAP.md](docs/ROADMAP.md).

## What it does

- **Direct device-to-device transfers.** Files move over a WebRTC data channel, encrypted end to end with DTLS. Nothing is stored on a server.
- **Verified devices you can trust.** Each browser keeps a persistent device key and shows a short fingerprint in Settings. Peers prove their identity on the data channel before you can select them; trust a device for 30 days with one click and forget it any time from Settings.
- **Works on your local network.** Two devices on the same Wi-Fi usually find each other automatically ("Nearby") and the bytes stay on your LAN, even though the initial introduction uses a public signaling broker.
- **Keeps working when the internet doesn't.** Once two devices are connected, transfers keep going if the internet drops, and an active link tries ICE restart before falling back to a full reconnect. For a cold start with no internet at all, "Pair offline" exchanges a QR code or text code (typed, copied, or scanned with the camera) to set up the connection entirely offline. The Android APK bundles the whole interface on-device, so it opens with no network at all.
- **Multiple files at once.** Queue a batch of files, follow overall progress, speed, and each file's status, and cancel a request or transfer without reloading. Received batches can be saved automatically, saved by hand, or sent to the system share sheet where available.
- **Private and temporary rooms.** Prefer a code? Create a private room, share the link or QR, and only devices with that code meet. For a quick handoff, a six-digit temporary code opens a room that expires after ten minutes on the creating device; numeric joins accept spaces and are throttled after repeated attempts.
- **Local transfer history.** Finished, declined, canceled, and failed batches are recorded with file names, sizes, peer name, and trust status in this browser only. Open History in the footer to review up to 100 entries or clear them; file contents are never kept.
- **Bring your own STUN/TURN relays.** Settings lets you add or clear STUN and TURN URLs and credentials, with validation and build-time defaults, so devices behind strict NATs can connect through a relay you control. Leaving them blank keeps the built-in STUN servers.
- **Distinct automatic names.** Unexplained "Windows PC" labels are gone. Each browser window gets an automatic name such as `Windows 2EY5`, built from the device label and a short per-window tag, while your own edited name is remembered in every window.
- **Six themes.** Pick Auto (follows your device), Paper, Dusk, Airmail, Field Notes, or Night Mail in Settings. The palette is applied before the first paint, carries into the corner window, and follows you to the 404 page. The dark Dusk and Night Mail palettes keep secondary text, borders, and disabled controls readable.
- **Stay-awake screen.** While the tab is visible and the preference is on, the app holds a Screen Wake Lock so transfers don't get interrupted by a sleeping phone.
- **Floats in the corner — on every screen.** The corner button opens a compact mini window with the same live transfers. On desktop Chrome and Edge it is an always-on-top Document Picture-in-Picture window; other desktop browsers get a small popup. On phones, tablets, and narrow windows it opens as a fixed in-page overlay, with the same controls for picking a device, sending files, and accepting or declining incoming batches.
- **Installable as a PWA or an Android APK.** A service worker precaches the app shell, so the web app opens from the home screen and reloads without a connection. On Android, you can instead install the optional APK that embeds the entire app and saves received files natively.
- **A 404 that arrives offline.** A wrong turn still gets a designed, self-contained "Return to sender" notice with its puzzled postmouse mascot. The page is cached with the app, includes inline favicons so nested wrong turns never lose the icon, matches your saved theme, and works with or without a connection.
- **Works on phones, tablets, laptops, and desktops.** One responsive, keyboard-friendly interface in six paper-and-ink palettes.

## Install it

### In a browser (PWA)

Open [ichidera.github.io/Wireless-Move](https://ichidera.github.io/Wireless-Move/) in a modern browser.

- **Desktop Chrome or Edge:** click the install icon in the address bar, or choose **Install Wireless Move** from the browser menu.
- **Android Chrome:** open the browser menu and choose **Add to Home screen** or **Install app**. Settings in the app repeats this hint on touch browsers.
- **iOS Safari:** tap **Share** → **Add to Home Screen**.

The installed app needs HTTPS (which GitHub Pages provides) and works offline after its first successful load.

### Android APK

A sideloadable APK is attached to each tagged [GitHub release](https://github.com/ichidera/Wireless-Move/releases/latest) as `wireless-move-android.apk`. Download it on the phone, open it, and allow installing from that browser or file manager when Android asks.

- **Android 8.0 or newer** (minimum SDK 26). The app uses the system Android System WebView (Chromium); keep it up to date through the Play Store.
- **Everything is bundled.** HTML, CSS, JavaScript, fonts, and icons are served from inside the APK on a local secure origin. The interface opens and works with no network at all; for transfers, use **Pair offline** on the same Wi-Fi/hotspot, or go online for Nearby and room discovery.
- **Native saving.** Received files are saved to public **Downloads/Wireless Move** on Android 10+ and to the app's own Downloads folder on older releases. It uses the system file picker for sending and asks for camera permission only when you scan a pairing QR code.
- **Debug-signed build.** The APK is intended for sideloading and testing, not the Play Store. It is signed with the build machine's debug key; if Android reports a signature mismatch when installing a newer build, uninstall the previous copy first.

## Screenshots

### Themes

| **Dusk** | **Airmail** |
| --- | --- |
| ![Wireless Move main screen in the Dusk theme](docs/screenshots/app-dusk.png) | ![Wireless Move main screen in the Airmail theme](docs/screenshots/app-airmail.png) |
| **Field Notes** | **Night Mail** |
| ![Wireless Move main screen in the Field Notes theme](docs/screenshots/app-field-notes.png) | ![Wireless Move main screen in the Night Mail theme](docs/screenshots/app-night-mail.png) |

### Settings, offline pairing, and 404

| **Settings and theme picker** | **Pair without internet** |
| --- | --- |
| ![Settings dialog showing the six theme swatches](docs/screenshots/settings-themes.png) | ![Offline pairing dialog showing an invite QR code and copyable text code](docs/screenshots/offline-pairing.png) |

<p align="center">
  <img src="docs/screenshots/not-found.png" width="720" alt="The offline-ready 404 page with its postmouse mascot: Return to sender — Nothing’s at this address." />
</p>

### On a phone

<p>
  <img src="docs/screenshots/mobile-home.png" width="250" alt="Wireless Move on a phone: the hero, connected devices, and the start of the file tray." />
  <img src="docs/screenshots/mobile-incoming.png" width="250" alt="Wireless Move on a phone: an incoming transfer request from Desk with Accept and Decline buttons." />
  <img src="docs/screenshots/mobile-corner.png" width="250" alt="Wireless Move on a phone with the in-page corner window open over the page, showing the room, connected device, and incoming transfer." />
</p>

## How it works

```
Device A ──(encrypted signaling via MQTT broker)──► Device B
Device A ◄════════ WebRTC data channel (LAN / P2P) ════════► Device B
```

1. **Finding each other.** Each device publishes a small encrypted presence message on a room topic hosted by a public MQTT-over-WebSocket broker. Messages are encrypted with AES-GCM using a key derived from the room secret, so brokers only see ciphertext. All configured brokers are used in parallel for redundancy.
2. **Rooms.** On first load, the app asks a STUN server for its public IPv4 address and joins a "Nearby" room derived from it — devices behind the same router land in the same room without typing anything. If that probe fails, it falls back to a private room and explains why. You can also create or join a private room with a six-character code (stored in the URL hash so the link can be shared as a QR code).
3. **Connecting.** Devices exchange WebRTC offers, answers, and ICE candidates over the room. The data channel is a direct peer-to-peer connection; on the same network it uses local candidates.
4. **Transferring.** Files are streamed in 64 KB chunks with backpressure, so memory stays flat on the sending side and the link stays saturated. The receiver confirms each batch after verifying byte counts.
5. **Receiving.** The receiver accepts a batch in the UI (unless auto-accept is on), files are assembled as blobs in the browser, then saved through the browser's download mechanism automatically or on demand (or shared through the Web Share API where available). Inside the Android APK, saving goes through a native bridge into the public Downloads collection instead.

There is no backend in this repository. The only third parties involved are public STUN servers (to discover the public IP and negotiate NAT traversal) and public MQTT brokers (signaling only). You can point the app at your own MQTT broker at build time.

## Browser support

| Feature | Chrome / Edge | Firefox | Safari (macOS / iOS) |
| --- | --- | --- | --- |
| Core transfers (WebRTC data channels) | ✅ | ✅ | ✅ |
| Screen Wake Lock | ✅ | ❌ (ignored) | ✅ (iOS 16.4+, may release in Low Power Mode) |
| Corner window on desktop | ✅ Document PiP, always on top | ✅ compact popup | ✅ compact popup |
| Corner window on phones / tablets / narrow windows | ✅ in-page overlay | ✅ in-page overlay | ✅ in-page overlay |
| Save files directly to downloads | ✅ | ✅ | ✅ (varies; use Share/Save on iOS) |
| Installable PWA + offline shell + offline 404 | ✅ | ✅ | ✅ (Add to Home Screen) |
| Offline pairing: QR camera scan / code paste | ✅ | ✅ (camera permission) | ✅ (HTTPS only) |

The optional Android APK uses Android System WebView (Chromium), so it supports core transfers, the in-page corner overlay, offline pairing, the system file picker, and native saving to Downloads. Wake Lock and Web Share depend on the installed WebView version.

**Good to know**

- "Nearby" groups devices by public IPv4 address (the same approach serverless discovery allows). On carrier-grade NAT or IPv6-only networks it falls back to a private room code. Use a private room whenever you want to be explicit about who can join.
- The public MQTT brokers are best-effort infrastructure meant for demos and small tools. If they are blocked or slow on your network, offline pairing still works, and the bundled Android app still opens offline. You can build with your own broker via `VITE_SIGNAL_BROKERS`.
- The corner window is available on every screen size. On wide desktop windows it is a Document PiP window where supported, otherwise a compact popup; if a popup is blocked it falls back to the in-page overlay. On touch devices and windows narrower than 760 px it is always the in-page overlay. The overlay floats over Wireless Move itself — it is not a system-wide window over other apps — and closes with the page.
- Automatic device names use a short per-window tag stored in session storage, so two windows on the same computer get different names and a reload keeps the same one. Editing a name in Settings makes it a custom name shared by every window in that browser; **Use automatic name** returns the current window to its generated name.
- Device identity keys are generated locally with WebCrypto (non-extractable ECDSA P-256) and stored in IndexedDB together with trust records and transfer history. Clearing site data resets the identity and removes local history; if IndexedDB is blocked, the app still works with in-memory state for that session.
- Six-digit temporary rooms have only one million possible codes by design, protected by a 10-minute lifetime and join throttling. Use a private six-character room code or QR when you need higher secrecy.
- The darkest palettes, Dusk and Night Mail, use higher-contrast muted text, visible rules and borders, and explicit disabled-control colours instead of fading whole controls. Contrast checks cover these palettes in the unit and browser suites.
- No TURN relay is bundled, so devices behind strict NATs need a reachable TURN server configured in Settings or at build time; values entered in Settings stay in this browser. Same-network transfers are the primary target.
- Received files are held in browser memory until you dismiss the batch or close the tab, so very large batches are limited by available RAM. The app confirms byte counts per file; it does not hash file contents.
- Mobile operating systems may still suspend background tabs or apps; keeping the screen on, keeping the app in the foreground, and using the corner window while the app is open is the supported way to stay active.
- The Android APK is built from the same web sources as the PWA. The embedded assets are regenerated during every APK build, so there is no separate mobile interface to keep in sync.

## Deploying to GitHub Pages

1. Push this repository to GitHub.
2. In **Settings → Pages**, set **Source** to **GitHub Actions**.
3. Push to `main` (or run the **Deploy to GitHub Pages** workflow manually). The workflow runs `npm run check`, builds the site, and publishes `dist/`. Pull requests run `npm run check` plus the browser end-to-end suite.

The build uses relative asset paths, so it works from any repository path (`https://<user>.github.io/<repo>/`) or a custom domain without changes. HTTPS (which Pages provides) is required for screen wake lock, camera access, and service workers.

Each build also emits search and social metadata: canonical, Open Graph, and Twitter tags in `index.html`, a 1200×630 share card (`social-card.png`), `robots.txt`, and `sitemap.xml`. They point at the project's Pages URL by default; set `SITE_URL` to your fork or custom domain before building so shared links and search results use the right address. `dist/404.html` is self-contained so GitHub Pages can serve it from any nested path, and `npm run preview` mirrors that hosting behavior: unknown paths return the custom page with a real 404 status.

The **Android APK** workflow runs on pull requests, pushes to `main`, and tags matching `v*`. It builds the web app, packages the APK, uploads it as a workflow artifact, and — for a version tag — attaches `wireless-move-android.apk` to the GitHub release. To publish one:

```bash
git tag -a v0.4.0 -m "Wireless Move 0.4.0"
git push origin v0.4.0
```

## Local development

Requires Node.js 22 (or 20.19+) and npm. Building the optional APK also requires JDK 17+ (CI uses JDK 21), Gradle 9.4.1, and Android SDK Platform 36 with build tools; point `ANDROID_HOME` (or `ANDROID_SDK_ROOT`) at the SDK or create a local, untracked `android/local.properties`.

```bash
npm install
npm run dev            # http://localhost:5173 — also exposed on your LAN for phone testing
npm run build          # typecheck, build to dist/, generate icons / 404 / social card / service worker
npm run preview        # serve dist/ at http://localhost:4173
npm run typecheck      # tsc --noEmit
npm test               # unit tests (Vitest)
npm run test:e2e       # end-to-end browser tests (Playwright)
npm run check          # typecheck + unit tests + build
npm run screenshots    # refresh docs/screenshots via Playwright + sharp (needs Chromium installed)
npm run android:apk    # build the web app, embed it in android/, and assemble an APK
```

`npm run android:apk` runs the production build first, copies `dist/` into the gitignored `android/app/src/main/assets/www/`, and invokes Gradle (`assembleDebug`, or `GRADLE_BIN` if set) with the app version from `package.json`. It writes `dist/wireless-move-android.apk` and a versioned copy such as `dist/wireless-move-0.4.0.apk`. The Android project uses AGP 9.2.1 and Gradle 9.4.1; no Gradle wrapper is committed. Android's version code is derived from the package version (`major * 10000 + minor * 100 + patch`, so `0.4.0` becomes `400`).

`npm run test:e2e` builds the app, serves the production preview automatically, and drives real Chromium contexts against an in-memory MQTT broker, so no internet connection or live broker is needed. The suite covers multi-file transfers, decline/cancel/auto-accept/manual-save, persistent identity and trust/forget across reloads, channel-verification gating, six-digit temporary rooms (QR, reload-safe expiry, validation, throttling), relay settings persistence, transfer history persistence and clearing, offline code pairing (including decoding the rendered QR codes), the corner window on desktop and its mobile in-page overlay (including accepting a transfer there), popup fallback, rooms, device naming and reset, settings, all six themes plus dark-palette contrast checks, wake lock, install guidance, mobile layouts, the custom 404 page with its mascot and inline favicons, the offline service-worker shell, and the Android shell's native download bridge. Install Chromium once with `npx playwright install chromium`. To reuse an already-running server, set `E2E_BASE_URL` (the service-worker test expects a production build).

The service worker is only registered in production builds (`npm run build && npm run preview`), not in `npm run dev`, and is intentionally skipped inside the Android wrapper because its assets are already bundled. The 404 page, social card, PWA icons, embedded Android assets, and APK files are generated by `scripts/` during `dev`/`build`/`android:apk` and kept out of version control; only the curated `docs/screenshots/` images and `docs/assets/logo.svg` are tracked in the repo.

## Configuration

Set these variables in the shell environment for the build (or in a local `.env`, which stays untracked). Client settings are public and compiled into the bundle; `SITE_URL` is read only by the build metadata scripts. STUN/TURN variables provide build defaults only: values saved in Settings override them per browser, and environment TURN credentials are attached only to environment TURN URLs.

| Variable | Purpose | Default |
| --- | --- | --- |
| `VITE_SIGNAL_BROKERS` | Comma-separated MQTT-over-WebSocket broker URLs for signaling | EMQX, HiveMQ, and Mosquitto public brokers |
| `VITE_STUN_URLS` | Comma-separated STUN `stun:` / `stuns:` URLs used when no local Settings override exists | Built-in public STUN list |
| `VITE_TURN_URLS` | Comma-separated TURN `turn:` / `turns:` relay URLs | Unset (no TURN relay) |
| `VITE_TURN_USERNAME` | Username paired with build-time TURN URLs | Unset |
| `VITE_TURN_CREDENTIAL` | Credential paired with build-time TURN URLs | Unset |
| `SITE_URL` | Public base URL used for canonical / Open Graph URLs, `robots.txt`, and `sitemap.xml` | `https://ichidera.github.io/Wireless-Move/` |

## Project structure

```
.github/            CI, Pages deploy, Android APK workflow, issue templates, PR template
android/            native WebView shell (Gradle project; bundled assets are generated, not tracked)
docs/
  ROADMAP.md        feature roadmap with shipped and partial status
  assets/           tracked brand logo and 404 mascot artwork
  screenshots/      curated README screenshots (npm run screenshots)
public/             static files (manifest; generated icons, 404.html, social-card.png)
scripts/
  lib/              shared brand mark used by generated icons and 404 page
  pwa/              service-worker template
  templates/        self-contained 404 page template
  build-android.mjs copy dist/ into the Android project and assemble the APK
  ...               icon / 404 / social-card generators, screenshot capture, Vite plugins
src/
  app/              app controller, state store, preferences, themes, actions
  core/             formatting, device detection and naming, ids, byte/base64 helpers
  signaling/        MQTT codec, MQTT connection, room transport, encryption, STUN/TURN config
  webrtc/           PeerLink (RTCPeerConnection wrapper), PeerMesh (discovery + connections + ICE recovery)
  transfer/         transfer protocol, streaming with backpressure, TransferManager, history entries
  offline/          offline pairing codes (QR + text), compression
  trust/            persistent device identity, signed channel auth, 30-day trust records
  storage/          IndexedDB wrapper and app persistence with in-memory fallback
  features/         wake lock, corner window (Document PiP, popup, in-page overlay), PWA registration, native Android bridge, file saving
  ui/               Preact components, themes and shared palette CSS, icons
tests/unit/         Vitest unit tests
e2e/                Playwright browser tests, mock MQTT broker, shared helpers
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[Apache-2.0](LICENSE)
