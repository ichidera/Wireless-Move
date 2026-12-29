# Contributing

Thanks for helping make Wireless Move better. It is a small static site with no backend, so the whole app can be run and tested locally.

## Getting set up

- Node.js 22 (or 20.19+) and npm
- A Chromium-based browser for the fastest testing loop (Firefox and Safari are welcome too)

```bash
npm install
npm run dev
```

Open the app in two browser tabs or on two devices on the same network. For phone testing, use the LAN address Vite prints.

## Before you open a pull request

```bash
npm run check      # typecheck + unit tests + production build
npm run test:e2e   # browser tests against the production preview (first run: npx playwright install chromium)
```

The browser suite starts its own preview server and mocks the MQTT signaling broker in memory, so it works offline and touches no live infrastructure. When adding a browser test, use the shared helpers in `e2e/helpers/` and keep external WebSockets mocked or blocked. A separate, opt-in live check against public brokers is available with `LIVE_MQTT=1 npx vitest run tests/unit/signaling/mqtt-live.test.ts`.

If a change alters the interface, refresh the README images with `npm run screenshots` and review the updated files in `docs/screenshots/`. The script is opt-in and is skipped by the normal end-to-end run. Keep the phone corner-window capture (`mobile-corner`) in sync when the overlay changes.

Shipped features and future plans live in [docs/ROADMAP.md](docs/ROADMAP.md). When a change completes, limits, or changes a roadmap item, update its status (`[x]`, `[~]`, or `[ ]`) and notes in the same pull request.

## Android wrapper

The optional APK lives in `android/` and wraps the production web build in a WebView. There is no separate UI to edit: change the web app, then verify the Android packaging when touching the shell, bridge, manifest, or styles used on phones.

To build locally, install JDK 17+ (CI uses 21), Gradle 9.4.1 (AGP 9.2.1 requires it), and Android SDK Platform 36 with build tools. Point `ANDROID_HOME` / `ANDROID_SDK_ROOT` at the SDK (or use an untracked `android/local.properties`; set `GRADLE_BIN` if Gradle is not on `PATH`).

```bash
npm run android:apk   # production build + copy dist/ into android assets + assembleDebug
```

This produces `dist/wireless-move-android.apk` and a versioned copy. The embedded assets and all Gradle/build output are gitignored; the output APK is debug-signed for sideloading, not a Play Store release. The native download bridge is covered against a fake bridge in `e2e/native.spec.ts`; a real phone/emulator check is still worthwhile for camera, file-picker, and Downloads behavior. The Android GitHub Actions workflow (`.github/workflows/android.yml`) builds every PR and attaches the APK to `v*` tag releases.

Let's keep the project healthy:

- **Keep changes small and focused.** One concern per pull request is easier to review and revert.
- **Follow the existing structure.** Logic belongs in `src/core`, `src/signaling`, `src/webrtc`, `src/transfer`, `src/offline`, `src/trust`, `src/storage`, or `src/features`; UI lives in `src/ui`; the Android shell lives in `android/app/src/main`; roadmap and design notes live in `docs/`. Build helpers go in `scripts/`.
- **No new runtime dependencies without a reason.** Check whether the platform already provides the capability, and say why a package is needed in the PR description.
- **Comment the why, not the what.** Keep functions doing one thing and replace magic numbers with named constants or config.
- **Keep the UI warm and calm.** The visual language is paper, ink, and persimmon — avoid gradients, glass effects, and noise. Themes are defined in `src/ui/styles/themes.css`; update the 404 template or regenerated assets together when a shared palette changes. Check dark-palette contrast and keep the corner window usable on phones as well as desktop. Components should work on a 320 px phone screen and with a keyboard.
- **Test real transfers.** Changes to signaling, WebRTC, or transfers should be verified between two browser tabs (or a phone and a computer) in addition to tests.

## Commit and branch conventions

- Branch from `main` using a short name like `feat/folder-send` or `fix/ios-download`.
- Write commit subjects in the imperative mood, optionally prefixed with a type: `feat:`, `fix:`, `docs:`, `test:`, `chore:`, `perf:`, `refactor:`.
- Rebase on `main` before merging; keep the history linear and readable.
- Releases are tagged on `main` (`v0.1.0`, `v0.2.0`, `v0.3.0`, `v0.4.0`, …). Pushing an annotated version tag also triggers the Android APK workflow to attach the release asset.

## Never commit

- Secrets, tokens, broker credentials, or private keys
- `.env` files (documented build settings live in the README)
- Real personal files, screenshots with private data, or local paths
- Build output, caches, `node_modules`, or generated assets (icons, `404.html`, `social-card.png`, raw screenshot captures)
- Android build output, `android/local.properties`, bundled `android/app/src/main/assets/www/`, or APK files

Generated files and local scratch space are covered by `.gitignore`. If you add a new kind of local artifact, add it there first.

## Reporting bugs and ideas

Use the issue templates. For bugs, include what you expected, what happened, the device and browser on each side, and how the devices were networked (same Wi-Fi, hotspot, different networks, offline). For security-sensitive reports, please use GitHub's private vulnerability reporting on the repository instead of a public issue.
