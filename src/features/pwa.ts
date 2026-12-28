export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function isBeforeInstallPromptEvent(event: Event): event is BeforeInstallPromptEvent {
  return 'prompt' in event && typeof (event as BeforeInstallPromptEvent).prompt === 'function';
}

/**
 * Registers the precache service worker in production builds. In development
 * it instead removes any worker left over from testing a production build.
 */
export function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator)) return;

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
