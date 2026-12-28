import { render } from 'preact';
import { store } from '../../app/store';
import {
  copyStylesTo,
  isCornerWindowSupported,
  isDocumentPiPSupported,
  openFallbackWindow,
  requestPipWindow,
} from '../../features/pip/document-pip';
import { MiniApp } from '../MiniApp';

let pipWindow: Window | null = null;
let pipRoot: HTMLElement | null = null;
let pipOpening = false;

function syncPipState(): void {
  store.setState({ pip: { supported: isCornerWindowSupported(), open: pipWindow !== null } });
}

function cleanup(): void {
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
  doc.body.classList.add('pip-body');

  const root = doc.createElement('div');
  root.id = 'pip-root';
  root.className = 'pip-root';
  doc.body.appendChild(root);
  return root;
}

/**
 * Opens (or focuses) the floating corner window: Document Picture-in-Picture
 * where available, otherwise a compact popup with the same mini app.
 */
export async function openPipWindow(): Promise<void> {
  if (pipWindow) {
    pipWindow.focus();
    return;
  }
  if (pipOpening) return;
  if (!isCornerWindowSupported()) {
    throw new Error('This browser can’t open a corner window. Try Chrome or Edge on desktop.');
  }

  pipOpening = true;
  let win: Window | null = null;
  try {
    win = isDocumentPiPSupported() ? await requestPipWindow() : openFallbackWindow();
    if (!win) {
      throw new Error('The corner window was blocked. Allow pop-ups for this site and try again.');
    }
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
    syncPipState();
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
  if (!win) return;
  cleanup();
  try {
    win.close();
  } catch {
    // Already closed by the browser.
  }
}

export async function togglePipWindow(): Promise<void> {
  if (pipWindow) closePipWindow();
  else await openPipWindow();
}
