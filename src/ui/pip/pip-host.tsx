import { render } from 'preact';
import { store } from '../../app/store';
import {
  copyStylesTo,
  getCornerWindowMode,
  isCornerWindowSupported,
  openFallbackWindow,
  requestPipWindow,
} from '../../features/pip/document-pip';
import { MiniApp } from '../MiniApp';

let pipWindow: Window | null = null;
// The mounted root inside either the external window or the in-page overlay.
let pipRoot: HTMLElement | null = null;
let pipOpening = false;
let unsubscribeTheme: (() => void) | null = null;

function isCornerWindowOpen(): boolean {
  return pipWindow !== null || pipRoot !== null;
}

function syncPipState(): void {
  store.setState({
    pip: {
      supported: isCornerWindowSupported(),
      open: isCornerWindowOpen(),
      mode: getCornerWindowMode(),
    },
  });
}

// Module code runs in the opener's realm, so `document` here is the main page;
// reach into the mini window's own document explicitly.
function syncPipTheme(): void {
  if (!pipWindow) return;
  const root = pipWindow.document.documentElement;
  const theme = store.getState().resolvedTheme;
  if (root.dataset.theme !== theme) root.dataset.theme = theme;
}

function cleanup(): void {
  unsubscribeTheme?.();
  unsubscribeTheme = null;
  if (pipRoot) {
    render(null, pipRoot);
    pipRoot.remove();
    pipRoot = null;
  }
  pipWindow = null;
  syncPipState();
}

function prepareWindowDocument(win: Window): HTMLElement {
  const doc = win.document;
  doc.title = 'Wireless Move';
  doc.documentElement.lang = 'en';

  const charset = doc.createElement('meta');
  charset.setAttribute('charset', 'utf-8');
  doc.head.prepend(charset);

  const base = doc.createElement('base');
  base.href = document.baseURI;
  doc.head.appendChild(base);

  copyStylesTo(win);
  doc.documentElement.dataset.theme = store.getState().resolvedTheme;
  doc.body.classList.add('pip-body');

  const root = doc.createElement('div');
  root.id = 'pip-root';
  root.className = 'pip-root';
  doc.body.appendChild(root);
  return root;
}

function attachWindow(win: Window): void {
  pipWindow = win;
  const root = prepareWindowDocument(win);
  pipRoot = root;

  win.addEventListener(
    'pagehide',
    () => {
      if (pipWindow === win) cleanup();
    },
    { once: true },
  );

  render(<MiniApp onCloseWindow={closePipWindow} />, root);
  unsubscribeTheme = store.subscribe(syncPipTheme);
  syncPipState();
}

/** Mounts the mini app as a fixed corner panel for touch and narrow screens. */
function openOverlay(): void {
  const host = document.createElement('div');
  host.className = 'corner-float';
  host.setAttribute('role', 'dialog');
  host.setAttribute('aria-label', 'Corner window');
  document.body.appendChild(host);
  pipRoot = host;
  render(<MiniApp onCloseWindow={closePipWindow} />, host);
  syncPipState();
}

/**
 * Opens (or focuses) the floating corner window: Document Picture-in-Picture
 * where available, a compact popup on desktop, or an in-page overlay on touch
 * and narrow screens. A blocked popup falls back to the overlay.
 */
export async function openPipWindow(): Promise<void> {
  if (pipWindow) {
    pipWindow.focus();
    return;
  }
  if (pipRoot || pipOpening) return;
  if (!isCornerWindowSupported()) {
    throw new Error('This browser can’t open a corner window.');
  }

  pipOpening = true;
  let win: Window | null = null;
  try {
    const mode = getCornerWindowMode();
    if (mode === 'document-pip') {
      win = await requestPipWindow();
      if (!win) {
        throw new Error('The corner window was blocked. Allow pop-ups for this site and try again.');
      }
      attachWindow(win);
    } else if (mode === 'popup') {
      win = openFallbackWindow();
      if (win) attachWindow(win);
      else openOverlay();
    } else {
      openOverlay();
    }
  } catch (error) {
    if (win && pipWindow !== win) {
      try {
        win.close();
      } catch {
        // The window never opened properly.
      }
    }
    throw error;
  } finally {
    pipOpening = false;
  }
}

export function closePipWindow(): void {
  const win = pipWindow;
  if (!win && !pipRoot) return;
  cleanup();
  if (win) {
    try {
      win.close();
    } catch {
      // Already closed by the browser.
    }
  }
}

export async function togglePipWindow(): Promise<void> {
  if (isCornerWindowOpen()) closePipWindow();
  else await openPipWindow();
}
