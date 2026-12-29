// Generates the PWA icons and favicon from one vector source.
// Output is generated at build/dev time and kept out of version control.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { markSvg } from './lib/brand.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = join(ROOT, 'public');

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
