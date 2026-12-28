/**
 * Contract exposed by the Android WebView wrapper (android/). The wrapper
 * bundles the built site, so it performs downloads through this bridge instead
 * of relying on browser download handling.
 */
export interface NativeDownloadBridge {
  beginSave(name: string, mimeType: string): string;
  appendSave(token: string, base64: string): boolean;
  finishSave(token: string): string;
  cancelSave(token: string): void;
}

interface AndroidWindow extends Window {
  WirelessMoveAndroid?: Partial<NativeDownloadBridge>;
}

export function getNativeDownloadBridge(): NativeDownloadBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as AndroidWindow).WirelessMoveAndroid;
  if (
    !bridge ||
    typeof bridge.beginSave !== 'function' ||
    typeof bridge.appendSave !== 'function' ||
    typeof bridge.finishSave !== 'function' ||
    typeof bridge.cancelSave !== 'function'
  ) {
    return null;
  }
  return bridge as NativeDownloadBridge;
}

/** True inside the bundled Android app rather than a browser tab. */
export function isNativeShell(): boolean {
  return getNativeDownloadBridge() !== null;
}
