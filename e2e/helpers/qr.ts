import type { Locator } from '@playwright/test';
import jsQR from 'jsqr';

const PIXELS_PER_MODULE = 6;
const DARK = [28, 24, 19, 255] as const;
const LIGHT = [255, 255, 255, 255] as const;

interface SvgMatrix {
  viewBox: string;
  d: string;
  transform: string;
}

/**
 * Rasterises the SVG matrix drawn by QrCode into an RGBA bitmap and decodes
 * it with jsQR, proving the rendered symbol is readable rather than merely an
 * empty or malformed SVG. Rasterising in JS keeps native image libraries out
 * of the Playwright worker.
 */
export async function decodeQr(locator: Locator): Promise<string> {
  const svg = await locator.evaluate((root): SvgMatrix | null => {
    const element = root.querySelector('svg');
    const path = element?.querySelector('path');
    if (!element || !path) return null;
    return {
      viewBox: element.getAttribute('viewBox') ?? '',
      d: path.getAttribute('d') ?? '',
      transform: path.getAttribute('transform') ?? '',
    };
  });
  if (!svg) throw new Error('QR element has no rendered SVG');

  const span = Number(svg.viewBox.trim().split(/\s+/)[2]);
  if (!Number.isFinite(span) || span <= 0) throw new Error(`Invalid QR viewBox: ${svg.viewBox}`);
  const translate = /translate\((\d+(?:\.\d+)?)[ ,]+(\d+(?:\.\d+)?)\)/.exec(svg.transform);
  const offsetX = translate ? Number(translate[1]) : 0;
  const offsetY = translate ? Number(translate[2]) : 0;

  const size = Math.ceil(span) * PIXELS_PER_MODULE;
  const pixels = new Uint8ClampedArray(size * size * 4);
  for (let index = 0; index < pixels.length; index += 4) {
    pixels[index] = LIGHT[0];
    pixels[index + 1] = LIGHT[1];
    pixels[index + 2] = LIGHT[2];
    pixels[index + 3] = LIGHT[3];
  }

  const modulePattern = /M(\d+(?:\.\d+)?) (\d+(?:\.\d+)?)h1v1h-1z/g;
  let modules = 0;
  for (const match of svg.d.matchAll(modulePattern)) {
    modules += 1;
    const startX = Math.round((Number(match[1]) + offsetX) * PIXELS_PER_MODULE);
    const startY = Math.round((Number(match[2]) + offsetY) * PIXELS_PER_MODULE);
    for (let y = startY; y < startY + PIXELS_PER_MODULE && y < size; y += 1) {
      for (let x = startX; x < startX + PIXELS_PER_MODULE && x < size; x += 1) {
        if (x < 0 || y < 0) continue;
        const index = (y * size + x) * 4;
        pixels[index] = DARK[0];
        pixels[index + 1] = DARK[1];
        pixels[index + 2] = DARK[2];
        pixels[index + 3] = DARK[3];
      }
    }
  }
  if (modules === 0) throw new Error('QR path contains no modules');

  const decoded = jsQR(pixels, size, size);
  if (!decoded) throw new Error('QR code could not be decoded');
  return decoded.data;
}
