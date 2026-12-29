# Wireless Move roadmap

This is the working feature roadmap for Wireless Move, inspired by
[PairDrop](https://github.com/schlagmichdoch/PairDrop),
[LocalSend](https://github.com/localsend/localsend), and PeerDrop. It is a
living checklist: a feature stays unchecked until the web/PWA behaviour and,
where relevant, the Android APK behaviour are both tested and documented.

**Status legend**

- `[x]` Shipped and covered by tests or documented verification.
- `[~]` Partially shipped, or shipped with a documented platform limitation.
- `[ ]` Planned.

**Release lanes**

- **v0.3.0** — shipped: offline pairing, private rooms, six themes, automatic
  per-window names, mobile corner overlay, bundled Android APK.
- **v0.4.0 — Connection and reliability core** — shipped: persistent verified
  device identity, 30-day trusted devices, six-digit temporary rooms with
  expiry and join throttling, configurable STUN/TURN relays, ICE restart
  recovery, and IndexedDB-backed trust and transfer history.
- **v0.5.0 — Transfer engine**: resilient, resumable, verifiable transfers.
- **v0.6.0 — Storage and file management**: direct folder saving, previews,
  history tools, cleanup.
- **v0.7.0 — Mobile and desktop integration**: share sheet, clipboard,
  notifications, background support, deeper Android storage.
- **v0.8.0 — Multi-device capabilities**: groups, broadcast, shared library,
  swarm downloads, dashboard, bandwidth controls.

**Platform rule:** features that a browser cannot provide land in the Android
APK first, behind a capability-detected bridge so the web/PWA experience
degrades gracefully. Windows and Linux context-menu helpers and a native iOS
share extension are separate native-companion efforts and are not part of the
APK-only phase.

## 1. Connection and device discovery

Priority: high. Primarily inspired by PairDrop and LocalSend.

| Feature | Source | First target | Status | Notes |
| --- | --- | --- | --- | --- |
| Persistent device pairing — remember trusted devices across sessions | PairDrop | v0.4.0 | `[x]` | Persistent non-extractable ECDSA P-256 identity in IndexedDB, signed channel authentication, 30-day trust records with explicit trust and forget actions, and in-memory fallback when storage is unavailable. |
| Six-digit pairing codes — easier manual device pairing | PairDrop | v0.4.0 | `[x]` | Numeric quick codes (`#pair=`) in temporary rooms; 10-minute host-enforced lifetime, reload-safe host timer, spacing-tolerant input, and five-attempts-per-minute join throttling. Lower entropy than the six-character room code, so use a private room code or QR for higher secrecy. |
| QR-code pairing — instant device-to-device connection | PairDrop | v0.3.0 | `[x]` | Online room/quick-room QR plus offline invite/reply QR codes and camera scanning. |
| Temporary rooms — connect devices across different networks | PairDrop | v0.4.0 | `[~]` | Private rooms signal across networks through encrypted MQTT, and v0.4.0 adds expiring six-digit temporary rooms. Restrictive NATs still need a reachable user-configured TURN relay; no relay service is bundled. |
| Automatic LAN discovery — discover nearby devices without a code | LocalSend | v0.3.0 | `[~]` | "Nearby" groups devices by public IPv4 via STUN. This is not multicast; CGNAT/IPv6-only networks fall back to a private room. |
| UDP multicast discovery — local network discovery | LocalSend | v0.7.0 (Android first) | `[ ]` | Browsers cannot open multicast sockets. Android can use `NsdManager`/multicast behind a native bridge; desktop needs separate helpers. |
| Device identity management — custom names, identification and unpairing | PairDrop | v0.4.0 | `[x]` | Custom names and automatic per-window names (v0.3.0), persistent identity fingerprint in Settings, and forgetting trusted devices. |
| STUN/TURN configuration — improve restrictive NAT connectivity | PairDrop | v0.4.0 | `[x]` | Build variables (`VITE_STUN_URLS`, `VITE_TURN_URLS`, `VITE_TURN_USERNAME`, `VITE_TURN_CREDENTIAL`) with per-user Settings overrides, URL validation and normalization, and clear/restore defaults. Settings apply to new connections; TURN works only with a reachable relay and credentials. |
| Automatic connection recovery — recover after temporary network failures | PairDrop | v0.4.0 | `[~]` | Mesh retries full connections with backoff, and v0.4.0 adds initiator ICE restart (up to three attempts within a 20-second grace window) that keeps an established data channel alive without replacing it. Transfers interrupted longer than recovery are not resumed until v0.5.0. |

## 2. Transfer engine

Priority: highest. Primarily inspired by PeerDrop and LocalSend.

| Feature | Source | First target | Status | Notes |
| --- | --- | --- | --- | --- |
| Direct-to-disk streaming — write incoming chunks directly to storage | PeerDrop | v0.5.0 | `[ ]` | Browser: Chromium File System Access API with OPFS/IndexedDB strategy for other browsers; Android: native file sink behind the bridge. |
| Configurable chunk sizes — adapt to device and network conditions | PeerDrop | v0.5.0 | `[ ]` | Fixed 64 KiB chunks today; negotiate chunk size during the transfer handshake. |
| Backpressure management — keep sender buffers bounded | PeerDrop | v0.3.0 | `[x]` | `bufferedAmount` low-water flow control in `src/transfer/streamer.ts`. |
| Per-file acknowledgements — confirm each receiver completed each file | PeerDrop | v0.4.0 / v0.5.0 | `[~]` | Receiver checks byte counts per file and confirms the batch. v0.5.0 upgrades this to per-file acknowledgements with SHA-256 integrity results. |
| Multiple simultaneous receivers — several devices from one sender | PeerDrop | v0.5.0 | `[ ]` | Mesh is already multi-peer; needs a fan-out coordinate UI and per-receiver batch tracking. |
| Parallel file transfers — multiple files with combined progress | PairDrop | v0.5.0 | `[ ]` | Today files within a batch stream sequentially and queues are per peer. |
| Transfer queues — manage multiple pending transfers | LocalSend-inspired | v0.3.0 | `[~]` | Per-peer send queue exists. v0.5.0 adds a global queue with pause, reorder, retry and priority. |
| File integrity verification — SHA-256 after transfer | New enhancement | v0.5.0 | `[ ]` | Incremental SHA-256 in sender and receiver; compare in per-file acknowledgement. |
| Resumable transfers — continue interrupted transfers | New enhancement | v0.5.0 | `[ ]` | Requires persistent partial file store, offset negotiation and checkpointed chunk ranges. |
| Transfer cancellation — cancel individual files or whole batches | PairDrop-inspired | v0.3.0 | `[~]` | Whole-batch cancel works. Per-file cancellation lands with v0.5.0. |
| Automatic retry — retry failed chunks or transfers safely | New enhancement | v0.5.0 | `[ ]` | Build on resumable offsets, retry budgets and idempotent acknowledgements. |
| ZIP batch downloads — download multiple received files together | PairDrop | v0.5.0 | `[ ]` | Generate a ZIP stream, or use the Android native bridge for large batches. |

## 3. Storage and file management

Priority: high. Primarily inspired by LocalSend, PeerDrop and PairDrop.

| Feature | Source | First target | Status | Notes |
| --- | --- | --- | --- | --- |
| Direct folder saving — choose a destination before receiving | PeerDrop | v0.6.0 | `[ ]` | File System Access directory picker on Chromium; Android SAF tree picker behind the bridge. |
| Browser storage integration — IndexedDB where appropriate | PairDrop | v0.4.0 | `[~]` | IndexedDB stores device identity, trust records and transfer history in v0.4.0, with an in-memory fallback when storage is blocked. Partial file storage arrives with v0.5.0. |
| Native Android storage — better Android storage integration | Existing APK + enhancement | v0.6.0 | `[~]` | Existing MediaStore Downloads saving via the bridge. Add SAF folder picker and expanded storage choices. |
| File previews — preview images, video and audio | PairDrop | v0.6.0 | `[ ]` | Object URL previews in the transfer card; native share/open intents on Android. |
| File library — browse files shared by connected devices | PeerDrop | v0.8.0 | `[ ]` | Requires opt-in file listing protocol and authorization. |
| Download history — record of completed transfers | New enhancement | v0.4.0 | `[x]` | IndexedDB-backed metadata history for final batches (done, declined, canceled, failed): direction, peer name/identity/trust snapshot, up to 12 file names, total bytes, timestamps and error. Keeps 100 entries; clear from the History dialog; no file contents are stored. |
| Duplicate detection — identify files already received | New enhancement | v0.6.0 | `[ ]` | SHA-256 from v0.5.0 plus local history/optional folder scan. |
| Storage-space checks — check space before accepting | New enhancement | v0.6.0 | `[ ]` | `navigator.storage.estimate()` quota in browsers; Android `StatFs` for real free space. |
| Automatic cleanup — manage temporary transfer files | New enhancement | v0.6.0 | `[ ]` | TTL and size budget for cached blobs, partial files and previews; manual clear in settings. |

## 4. Mobile and desktop integration

Priority: high. Primarily inspired by PairDrop.

| Feature | Source | First target | Status | Notes |
| --- | --- | --- | --- | --- |
| Android share-sheet integration — share files from other apps | PairDrop | v0.7.0 | `[ ]` | Android `ACTION_SEND` / `ACTION_SEND_MULTIPLE` intent filters feeding the WebView bridge; PWA Web Share Target where supported. |
| Windows context-menu integration — send from File Explorer | PairDrop | Post-APK native companion | `[ ]` | Not possible from a static PWA; requires a native helper/installer. |
| Linux context-menu integration — send from file managers | PairDrop | Post-APK native companion | `[ ]` | Requires a desktop helper or file-manager extension. |
| iOS share-sheet integration — share files from iOS | PairDrop | Post-APK native companion | `[ ]` | Web Share Target receiving is not reliable across iOS versions; a native share extension is required for full support. |
| Clipboard transfer — share copied text and files | PairDrop | v0.7.0 | `[ ]` | Text/links via Clipboard API; paste images where browser support allows; Android clipboard bridge. |
| Background transfer support — continue while not foregrounded | Native enhancement | v0.7.0 (Android first) | `[ ]` | Service workers cannot host WebRTC. Android foreground service holding the WebView/transfer process first; desktop PWA relies on wake lock and foreground tab. |
| Wake-lock support — reduce sleep interruptions | PairDrop | v0.3.0 | `[x]` | Screen Wake Lock with visibility re-acquisition; Android WebView support depends on installed version. |
| PWA installation — improve install and offline experience | Existing + enhancement | v0.3.0 | `[x]` | Installable manifest, offline service-worker shell, self-contained offline 404 with inline favicons, and Android APK. Future polish tracked under OS integration work. |
| Native notifications — completion and failure alerts | New enhancement | v0.7.0 | `[ ]` | Page Notification API for foreground workers; Android notification channel for native/background events. |

## 5. Multi-device capabilities

Beyond copying the reference projects.

| Feature | What it adds | First target | Status |
| --- | --- | --- | --- |
| Device groups | Organize devices into named groups | v0.8.0 | `[ ]` |
| One-to-many broadcasting | Send a file to multiple selected devices | v0.5.0 / v0.8.0 | `[ ]` |
| Many-to-one transfers | Several devices send files to one receiver | v0.8.0 | `[~]` Mesh accepts multiple peers; needs an explicit receive queue and coordination UX. |
| Multi-source downloads | Receive different portions from multiple sources (requires chunk-range protocol and source verification) | v0.8.0 | `[ ]` |
| Shared file library | Make selected files available to connected devices | v0.8.0 | `[ ]` |
| Live device status | Show connection quality and availability | v0.8.0 | `[~]` Connection state and trust state are shown; RTT/health metrics land with the dashboard. |
| Transfer dashboard | Monitor every active transfer | v0.8.0 | `[~]` The main screen and corner window show active batches; global queue/dashboard lands with v0.5.0–v0.8.0. |
| Bandwidth management | Set transfer limits and priorities | v0.8.0 | `[ ]` |

## 6. Security and reliability

Fundamental engineering requirements, tracked alongside every release.

| Feature | Purpose | Status | Notes |
| --- | --- | --- | --- |
| End-to-end peer encryption | Protect file contents during transmission | `[x]` | WebRTC DTLS data channels; file bytes never touch signaling relays. |
| Device authentication | Prevent unauthorized devices from sending or silently joining | `[x]` | v0.4.0 verifies persistent non-extractable ECDSA P-256 device keys over every data channel with signed challenge transcripts. Peers stay disabled and visibly labeled New device until verified; trust is explicit, revocable and expires after 30 days. An optional strict trusted-only admission toggle remains future hardening. |
| Expiring pairing tokens | Reduce stale credentials | `[x]` | Six-digit temporary rooms expire after 10 minutes on the creating device, and trusted-device records expire after 30 days unless renewed or forgotten. Authentication refreshes last-seen metadata without extending trust. |
| SHA-256 verification | Detect corrupted or incomplete files | `[ ]` | Scheduled v0.5.0 with per-file acknowledgements. |
| Transfer authorization | Require receiver approval | `[x]` | Receiver approves each batch unless the user turns off "Ask before receiving"; trust status is shown before accepting. |
| Secure signaling | Protect pairing and connection metadata | `[x]` | AES-GCM room signaling keys derived from the room secret; WebRTC DTLS fingerprints bound in signaling. Short numeric codes carry lower entropy and are time-limited and throttled. |
| Connection health monitoring | Detect dead or degraded connections | `[~]` | WebRTC connection state, heartbeat-based presence and active-link ICE recovery; RTT/quality metrics planned for v0.8.0. |
| Automatic reconnection | Recover from temporary network failures | `[~]` | v0.4.0 adds ICE restart on active links plus existing backoff retries. In-flight transfer resume lands in v0.5.0. |
| Browser compatibility testing | Catch device-specific failures | `[~]` | Playwright suite runs Chromium today; Firefox and WebKit projects and a compatibility matrix are planned. |
| Automated integration testing | Validate complete transfers rather than units | `[x]` | Unit tests (Vitest) plus Playwright E2E cover real transfers, pairing, offline flows, PWA, APK bridge, trust/identity persistence, quick rooms, relay settings, history persistence and mobile layouts. |

## Android-first backlog

These items are queued for the existing `android/` WebView wrapper before any
desktop/native companion:

- UDP multicast / mDNS discovery through Android `NsdManager` with a web bridge.
- Android share-target (`ACTION_SEND`/`ACTION_SEND_MULTIPLE`) and native
  outgoing share.
- SAF destination folder picker and real free-space checks.
- Foreground service for background transfer continuity and native
  notifications.

## Deliberate limits

- Windows and Linux context-menu sending, iOS share-extension receiving and
  true multicast discovery on all desktop browsers require native software
  outside the static PWA/APK boundary.
- Multi-source/swarm downloads are a protocol redesign, not an incremental
  patch, and come after the reliable single-peer engine.
- TURN relays only work when configured with a reachable server and valid
  credentials. Build-time credentials are compiled into the client bundle; use
  short-lived or per-user credentials in Settings for anything sensitive.
