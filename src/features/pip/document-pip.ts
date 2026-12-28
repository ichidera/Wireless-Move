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

export function isDocumentPiPSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.documentPictureInPicture?.requestWindow === 'function';
}

/**
 * True when either Document PiP or the compact popup fallback can open. Touch
 * devices keep the app full-screen; a "corner" popup there would just be a tab.
 */
export function isCornerWindowSupported(): boolean {
  if (typeof window === 'undefined') return false;
  if (isDocumentPiPSupported()) return true;
  if (typeof window.open !== 'function') return false;
  const coarsePointer = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  return !coarsePointer;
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
