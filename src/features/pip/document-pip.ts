export interface DocumentPictureInPictureApi {
  readonly window: Window | null;
  requestWindow(options?: {
    width?: number;
    height?: number;
    disallowReturnToOpener?: boolean;
    preferInitialWindowPlacement?: boolean;
  }): Promise<Window>;
}

declare global {
  interface Window {
    documentPictureInPicture?: DocumentPictureInPictureApi;
  }
}

export const PIP_WINDOW_SIZE = { width: 344, height: 520 } as const;

/**
 * Where the corner mini window lives:
 * - `document-pip`: a real always-on-top browser window (Chrome/Edge desktop).
 * - `popup`: a compact popup window (other desktop browsers).
 * - `overlay`: a fixed panel inside the page (phones, tablets, narrow or blocked popups).
 */
export type CornerWindowMode = 'document-pip' | 'popup' | 'overlay';

// Keep in sync with the narrow-screen masthead rules in layout.css.
const OVERLAY_MAX_WIDTH_QUERY = '(max-width: 760px)';

export function isDocumentPiPSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.documentPictureInPicture?.requestWindow === 'function';
}

function matchesMedia(query: string): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
}

/** Touch devices and narrow windows get the in-page corner overlay instead of a popup tab. */
export function prefersOverlayCornerWindow(): boolean {
  if (typeof window === 'undefined') return true;
  if (typeof window.open !== 'function') return true;
  return matchesMedia('(pointer: coarse)') || matchesMedia(OVERLAY_MAX_WIDTH_QUERY);
}

export function getCornerWindowMode(): CornerWindowMode {
  if (prefersOverlayCornerWindow()) return 'overlay';
  if (isDocumentPiPSupported()) return 'document-pip';
  return 'popup';
}

/** The corner window is available everywhere; only its presentation changes. */
export function isCornerWindowSupported(): boolean {
  return typeof window !== 'undefined';
}

/** Small popup placed in the bottom-right corner, used when Document PiP is unavailable. */
export function openFallbackWindow(): Window | null {
  const { width, height } = PIP_WINDOW_SIZE;
  const margin = 24;
  const left = Math.max(0, (window.screen.availWidth || width + margin) - width - margin);
  const top = Math.max(0, (window.screen.availHeight || height + margin) - height - margin);
  const features = [
    'popup=yes',
    `width=${width}`,
    `height=${height}`,
    `left=${Math.round(left)}`,
    `top=${Math.round(top)}`,
  ].join(',');
  return window.open('', 'wireless-move-mini', features);
}

/** Copies the page's stylesheets into the picture-in-picture window. */
export function copyStylesTo(target: Window): void {
  const nodes = document.querySelectorAll('link[rel="stylesheet"], style');
  for (const node of Array.from(nodes)) {
    if (node instanceof HTMLLinkElement) {
      const link = target.document.createElement('link');
      link.rel = 'stylesheet';
      link.href = node.href;
      target.document.head.appendChild(link);
    } else if (node instanceof HTMLStyleElement) {
      const style = target.document.createElement('style');
      style.textContent = node.textContent;
      target.document.head.appendChild(style);
    }
  }
}

export async function requestPipWindow(): Promise<Window> {
  const api = window.documentPictureInPicture;
  if (!api) throw new Error('Picture-in-picture is not supported in this browser.');
  return api.requestWindow({ ...PIP_WINDOW_SIZE });
}
