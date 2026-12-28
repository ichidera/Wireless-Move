import type { BrowserContext } from '@playwright/test';

/**
 * Makes every signaling relay unreachable while leaving the page itself,
 * localhost tooling, and WebRTC data channels alone. That is the realistic
 * "connected to Wi-Fi, no internet" situation offline pairing is built for.
 */
export async function blockSignaling(context: BrowserContext): Promise<void> {
  await context.routeWebSocket(/^wss:\/\//, (route) => {
    void route.close();
  });
}
