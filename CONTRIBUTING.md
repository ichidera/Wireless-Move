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
npm run test:e2e   # end-to-end browser tests (first run: npx playwright install chromium)
```

Let's keep the project healthy:

- **Keep changes small and focused.** One concern per pull request is easier to review and revert.
- **Follow the existing structure.** Logic belongs in `src/core`, `src/signaling`, `src/webrtc`, `src/transfer`, `src/offline`, or `src/features`; UI lives in `src/ui`. Build helpers go in `scripts/`.
- **No new runtime dependencies without a reason.** Check whether the platform already provides the capability, and say why a package is needed in the PR description.
- **Comment the why, not the what.** Keep functions doing one thing and replace magic numbers with named constants or config.
- **Keep the UI warm and calm.** The visual language is paper, ink, and persimmon — avoid gradients, glass effects, and noise. Components should work on a 360 px phone screen and with a keyboard.
- **Test real transfers.** Changes to signaling, WebRTC, or transfers should be verified between two browser tabs (or a phone and a computer) in addition to tests.

## Commit and branch conventions

- Branch from `main` using a short name like `feat/folder-send` or `fix/ios-download`.
- Write commit subjects in the imperative mood, optionally prefixed with a type: `feat:`, `fix:`, `docs:`, `test:`, `chore:`, `perf:`, `refactor:`.
- Rebase on `main` before merging; keep the history linear and readable.
- Releases are tagged on `main` (`v0.1.0`, `v0.2.0`, …).

## Never commit

- Secrets, tokens, broker credentials, or private keys
- `.env` files (use `.env.example` for documented settings)
- Real personal files, screenshots with private data, or local paths
- Build output, caches, `node_modules`, or generated icons

Generated files and local scratch space are covered by `.gitignore`. If you add a new kind of local artifact, add it there first.

## Reporting bugs and ideas

Use the issue templates. For bugs, include what you expected, what happened, the device and browser on each side, and how the devices were networked (same Wi-Fi, hotspot, different networks, offline). For security-sensitive reports, please use GitHub's private vulnerability reporting on the repository instead of a public issue.
