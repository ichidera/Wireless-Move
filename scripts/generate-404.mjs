// Builds the self-contained public/404.html page from the shared palette tokens,
// a compressed copy of the mascot illustration, and inline favicons so GitHub
// Pages (and nested 404 paths) can serve it online or offline without assets.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { markSvg } from './lib/brand.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TEMPLATE = join(ROOT, 'scripts', 'templates', '404.html');
const THEMES = join(ROOT, 'src', 'ui', 'styles', 'themes.css');
const MASCOT = join(ROOT, 'docs', 'assets', 'not-found-mascot.png');
const OUTPUT = join(ROOT, 'public', '404.html');

const THEME_PLACEHOLDER = '/* __THEME_PALETTES__ */';
const FAVICON_PLACEHOLDER = '<!-- __FAVICON_LINKS__ -->';
const MASCOT_PLACEHOLDER = '__NOT_FOUND_MASCOT__';

const MASCOT_SIZE = 768;
const MASCOT_WEBP_QUALITY = 82;
const FAVICON_PNG_SIZE = 32;
const APPLE_TOUCH_SIZE = 180;

function renderSvg(options) {
  return sharp(Buffer.from(markSvg(options)), { density: 384 });
}

async function pngDataUri(size, options) {
  const png = await renderSvg(options).resize(size, size, { fit: 'cover' }).png({ compressionLevel: 9 }).toBuffer();
  return `data:image/png;base64,${png.toString('base64')}`;
}

async function faviconLinks() {
  const svgHref = `data:image/svg+xml,${encodeURIComponent(markSvg())}`;
  const [pngHref, appleHref] = await Promise.all([
    pngDataUri(FAVICON_PNG_SIZE, {}),
    pngDataUri(APPLE_TOUCH_SIZE, { rounded: false, scale: 0.86 }),
  ]);
  return [
    `<link rel="icon" type="image/svg+xml" href="${svgHref}" />`,
    `<link rel="icon" type="image/png" sizes="${FAVICON_PNG_SIZE}x${FAVICON_PNG_SIZE}" href="${pngHref}" />`,
    `<link rel="apple-touch-icon" sizes="${APPLE_TOUCH_SIZE}x${APPLE_TOUCH_SIZE}" href="${appleHref}" />`,
  ].join('\n    ');
}

async function mascotDataUri() {
  const webp = await sharp(MASCOT)
    .resize(MASCOT_SIZE, MASCOT_SIZE, { fit: 'cover' })
    .webp({ quality: MASCOT_WEBP_QUALITY, effort: 6 })
    .toBuffer();
  return `data:image/webp;base64,${webp.toString('base64')}`;
}

function replaceOnce(source, marker, replacement, label) {
  if (!source.includes(marker)) throw new Error(`404 template is missing ${label}.`);
  return source.replace(marker, () => replacement);
}

async function main() {
  const [template, themes, favicons, mascot] = await Promise.all([
    readFile(TEMPLATE, 'utf8'),
    readFile(THEMES, 'utf8'),
    faviconLinks(),
    mascotDataUri(),
  ]);
  let html = replaceOnce(template, THEME_PLACEHOLDER, themes.trim(), 'the theme placeholder');
  html = replaceOnce(html, FAVICON_PLACEHOLDER, favicons, 'the favicon placeholder');
  html = replaceOnce(html, MASCOT_PLACEHOLDER, mascot, 'the mascot placeholder');
  await mkdir(dirname(OUTPUT), { recursive: true });
  await writeFile(OUTPUT, html, 'utf8');
  const kb = Math.round(Buffer.byteLength(html) / 1024);
  console.log(`Generated 404.html in public/ (${kb} KB, self-contained).`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
