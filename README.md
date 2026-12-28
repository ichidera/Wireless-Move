# Wireless Move

**Send files straight from one device to another — over your own network.**

Wireless Move is a small, installable web app for moving multiple files between a phone, tablet, laptop, or desktop. Open the page on both devices, pick a recipient, drop your files, and they travel directly over your local network. No accounts, no uploads, no cloud storage in the middle. It is designed to be hosted as a static site on GitHub Pages.

## What it does

- **Direct device-to-device transfers.** Files move over a WebRTC data channel, encrypted end to end with DTLS. Nothing is stored on a server.
- **Works on your local network.** Two devices on the same Wi-Fi usually find each other automatically ("Nearby") and the bytes stay on your LAN, even though the initial introduction uses a public signaling broker.
- **Keeps working when the internet doesn't.** Once two devices are connected, transfers keep going if the internet drops. For a cold start with no internet at all, "Pair without internet" exchanges a QR code or text code to set up the connection entirely offline.
- **Multiple files at once.** Queue any number of files, see per-file progress, overall speed, and cancel or retry without reloading.
- **Private rooms.** Prefer a code? Create a room, share the link or QR, and only devices with that code meet.
- **Stay-awake screen.** While the page is open it asks the browser to keep the screen on, so transfers don't get interrupted by a sleeping phone.
- **Floats in the corner.** In Chrome and Edge on desktop, "Float" puts the app in a compact always-on-top Document Picture-in-Picture window so you can keep using your device while files move.
- **Installable and offline-capable.** A service worker precaches the app shell, so it opens instantly and survives reloads without a connection.
- **Works on phones, tablets, laptops, and desktops.** One responsive, keyboard-friendly interface with light and dark themes.

## How it works

```
Device A ──(encrypted signaling via MQTT broker)──► Device B
Device A ◄════════ WebRTC data channel (LAN / P2P) ════════► Device B
```

1. **Finding each other.** Each device publishes a small encrypted presence message on a room topic hosted by a public MQTT-over-WebSocket broker. Messages are encrypted with AES-GCM using a key derived from the room secret, so brokers only see ciphertext. All configured brokers are used in parallel for redundancy.
2. **Rooms.** On first load, the app asks a STUN server for its public IPv4 address and joins a "Nearby" room derived from it — devices behind the same router land in the same room without typing anything. You can also create or join a private room with a six-character code (stored in the URL hash so the link can be shared as a QR code).
3. **Connecting.** Devices exchange WebRTC offers, answers, and ICE candidates over the room. The data channel is a direct peer-to-peer connection; on the same network it uses local candidates.
4. **Transferring.** Files are streamed in 64 KB chunks with backpressure, so memory stays flat on the sending side and the link stays saturated. The receiver confirms each batch after verifying byte counts.
5. **Receiving.** The receiver accepts a batch in the UI, files are assembled as blobs in the browser, then saved through the browser's download mechanism (or shared through the Web Share API on mobile).

There is no backend in this repository. The only third parties involved are public STUN servers (to discover the public IP and negotiate NAT traversal) and public MQTT brokers (signaling only). You can point the app at your own MQTT broker at build time.

## Browser support

| Feature | Chrome / Edge | Firefox | Safari (macOS / iOS) |
| --- | --- | --- | --- |
| Core transfers (WebRTC data channels) | ✅ | ✅ | ✅ |
| Screen Wake Lock | ✅ | ❌ (ignored) | ✅ (iOS 16.4+, may release in Low Power Mode) |
| Always-on-top corner window (Document Picture-in-Picture) | ✅ desktop | ❌ | ❌ |
| Save files directly to downloads | ✅ | ✅ | ✅ (varies; use Share/Save on iOS) |
| Installable PWA + offline shell | ✅ | ✅ | ✅ (Add to Home Screen) |
| Offline pairing via QR camera scan | ✅ | ✅ (camera permission) | ✅ (HTTPS only) |

**Good to know**

- "Nearby" groups devices by public IPv4 address (the same approach serverless discovery allows). On carrier-grade NAT or IPv6-only networks it falls back to a private room code. Use a private room whenever you want to be explicit about who can join.
- The public MQTT brokers are best-effort infrastructure meant for demos and small tools. If they are blocked or slow on your network, offline pairing still works, or you can build with your own broker via `VITE_SIGNAL_BROKERS`.
- There is no TURN relay, so devices on different networks behind strict NATs may not connect. Same-network transfers are the primary target.
- Received files are held in browser memory until you close the tab, so very large batches are limited by available RAM. The app confirms byte counts per file; it does not hash file contents.
- Mobile operating systems may still suspend background tabs; keeping the screen on and using the floating window on desktop is the supported way to stay active.

## Deploying to GitHub Pages

1. Push this repository to GitHub.
2. In **Settings → Pages**, set **Source** to **GitHub Actions**.
3. Push to `main` (or run the **Deploy to GitHub Pages** workflow manually). The workflow runs `npm run check`, builds the site, and publishes `dist/`.

The build uses relative asset paths, so it works from any repository path (`https://<user>.github.io/<repo>/`) or a custom domain without changes. HTTPS (which Pages provides) is required for screen wake lock, camera access, and service workers.

## Local development

Requires Node.js 22 (or 20.19+) and npm.

```bash
npm install
npm run dev        # http://localhost:5173 — also exposed on your LAN for phone testing
npm run build      # typecheck, build to dist/, generate service worker
npm run preview    # serve dist/ at http://localhost:4173
npm run typecheck  # tsc --noEmit
npm test           # unit tests (Vitest)
npm run test:e2e   # end-to-end transfer tests (Playwright)
npm run check      # typecheck + unit tests + build
```

The service worker is only registered in production builds (`npm run build && npm run preview`), not in `npm run dev`.

## Configuration

Copy `.env.example` to `.env` to override defaults. All values are compiled into the public client bundle.

| Variable | Purpose | Default |
| --- | --- | --- |
| `VITE_SIGNAL_BROKERS` | Comma-separated MQTT-over-WebSocket broker URLs for signaling | EMQX, HiveMQ, and Mosquitto public brokers |

## Project structure

```
.github/            workflows, issue templates, PR template
public/             static files (manifest; icons are generated)
scripts/            build helpers: icon generation, Vite service-worker plugin, SW template
src/
  app/              app controller, state store, preferences, actions
  core/             formatting, device detection, ids, byte/base64 helpers
  signaling/        MQTT codec, MQTT connection, room transport, encryption, STUN probe
  webrtc/           PeerLink (RTCPeerConnection wrapper), PeerMesh (discovery + connections)
  transfer/         transfer protocol, streaming with backpressure, TransferManager
  offline/          offline pairing codes (QR + text), compression
  features/         wake lock, Document Picture-in-Picture, PWA registration, file saving
  ui/               Preact components, styles, icons
tests/unit/         Vitest unit tests
e2e/                Playwright end-to-end tests
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[Apache-2.0](LICENSE)
