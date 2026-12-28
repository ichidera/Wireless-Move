// Generates the PWA icons and favicon from one vector source.
// Output is generated at build/dev time and kept out of version control.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = join(ROOT, 'public');

const BRAND = '#D9542B';
const PAPER = '#FBF6EC';

/** The mark: two opposing arrows, the top one pointing right, the bottom one left. */
function markSvg({ rounded = true, scale = 1 } = {}) {
  const radius = rounded ? 15 : 0;
  const offset = 32 * (1 - scale);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="${radius}" fill="${BRAND}"/>
  <g transform="translate(${offset.toFixed(2)} ${offset.toFixed(2)}) scale(${scale})" fill="none" stroke="${PAPER}" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round">
    <path d="M15 24h30M35 14l10 10-10 10"/>
    <path d="M49 40H19M29 30 19 40l10 10"/>
  </g>
</svg>
`;
}

const PNG_TARGETS = [
  { file: 'icons/icon-192.png', size: 192, options: {} },
  { file: 'icons/icon-512.png', size: 512, options: {} },
  { file: 'icons/icon-maskable-512.png', size: 512, options: { rounded: false, scale: 0.78 } },
  { file: 'icons/apple-touch-icon.png', size: 180, options: { rounded: false, scale: 0.86 } },
  { file: 'icons/favicon-32.png', size: 32, options: {} },
];

async function main() {
  await mkdir(join(PUBLIC_DIR, 'icons'), { recursive: true });

  await writeFile(join(PUBLIC_DIR, 'favicon.svg'), markSvg(), 'utf8');

  for (const target of PNG_TARGETS) {
    const svg = Buffer.from(markSvg(target.options));
    const png = await sharp(svg, { density: 384 })
      .resize(target.size, target.size, { fit: 'cover' })
      .png({ compressionLevel: 9 })
      .toBuffer();
    await writeFile(join(PUBLIC_DIR, target.file), png);
  }

  console.log(`Generated favicon and ${PNG_TARGETS.length} icons in public/.`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
