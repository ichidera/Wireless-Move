import { isNativeShell } from './native-app';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function isBeforeInstallPromptEvent(event: Event): event is BeforeInstallPromptEvent {
  return 'prompt' in event && typeof (event as BeforeInstallPromptEvent).prompt === 'function';
}

/** True once the app runs installed (PWA window or bundled Android shell). */
export function isStandaloneDisplayMode(): boolean {
  if (typeof window === 'undefined') return false;
  if (isNativeShell()) return true;
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const displayStandalone =
    typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches;
  return iosStandalone || displayStandalone;
}

/** Touch-first browsers can install from their menu even without a beforeinstallprompt event. */
export function isTouchFirstDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const coarsePointer =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  return coarsePointer || (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0);
}

/**
 * Registers the precache service worker in production builds. In development
 * it instead removes any worker left over from testing a production build.
 */
export function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator)) return;
  // The Android wrapper already ships the built assets inside the APK, so a
  // cached copy would only risk masking the freshly bundled version.
  if (isNativeShell()) return;

  const base = new URL('./', window.location.href);
  const swUrl = new URL('sw.js', base);

  if (!import.meta.env.PROD) {
    void navigator.serviceWorker
      .getRegistrations()
      .then((registrations) =>
        Promise.all(
          registrations
            .filter((registration) => registration.active?.scriptURL === swUrl.href)
            .map((registration) => registration.unregister()),
        ),
      )
      .catch(() => {});
    return;
  }

  window.addEventListener('load', () => {
    navigator.serviceWorker.register(swUrl, { scope: base.href }).catch(() => {
      // Offline support is an enhancement; the app still works without it.
    });
  });
}
