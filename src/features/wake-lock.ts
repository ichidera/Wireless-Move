/**
 * Keeps the screen awake while the page is visible and the user wants it.
 * Browsers release wake locks when a tab is hidden, so this re-acquires on
 * visibility changes and on the first user gesture if the initial request
 * was refused.
 */
export class WakeLockKeeper {
  private sentinel: WakeLockSentinel | null = null;
  private enabled = true;
  private attached = false;

  constructor(private readonly onActiveChange: (active: boolean) => void) {}

  get supported(): boolean {
    return typeof navigator !== 'undefined' && 'wakeLock' in navigator;
  }

  attach(enabled: boolean): void {
    this.enabled = enabled;
    if (this.attached) return;
    this.attached = true;
    document.addEventListener('visibilitychange', this.handleVisibility);
    window.addEventListener('pageshow', this.handleVisibility);
    window.addEventListener('pointerdown', this.handleGesture, { passive: true });
    window.addEventListener('keydown', this.handleGesture);
    void this.sync();
  }

  detach(): void {
    if (!this.attached) return;
    this.attached = false;
    document.removeEventListener('visibilitychange', this.handleVisibility);
    window.removeEventListener('pageshow', this.handleVisibility);
    window.removeEventListener('pointerdown', this.handleGesture);
    window.removeEventListener('keydown', this.handleGesture);
    void this.release();
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    void this.sync();
  }

  private readonly handleVisibility = (): void => {
    if (document.visibilityState === 'visible') void this.sync();
  };

  private readonly handleGesture = (): void => {
    if (this.enabled && !this.sentinel) void this.sync();
  };

  private async sync(): Promise<void> {
    if (!this.supported) {
      this.onActiveChange(false);
      return;
    }
    if (!this.enabled || document.visibilityState !== 'visible') {
      await this.release();
      return;
    }
    if (this.sentinel || !this.attached) return;

    try {
      const sentinel = await navigator.wakeLock.request('screen');
      if (!this.enabled || document.visibilityState !== 'visible' || !this.attached) {
        void sentinel.release().catch(() => {});
        return;
      }
      this.sentinel = sentinel;
      sentinel.addEventListener('release', () => {
        if (this.sentinel === sentinel) {
          this.sentinel = null;
          this.onActiveChange(false);
        }
      });
      this.onActiveChange(true);
    } catch {
      // Refused (for example, no user activation yet or low battery mode).
      this.onActiveChange(false);
    }
  }

  private async release(): Promise<void> {
    const sentinel = this.sentinel;
    this.sentinel = null;
    this.onActiveChange(false);
    if (sentinel) {
      try {
        await sentinel.release();
      } catch {
        // Already released by the browser.
      }
    }
  }
}
