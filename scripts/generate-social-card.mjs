// Generates the 1200x630 open-graph / link-preview card from brand SVG.
// Output is generated at build/dev time and kept out of version control.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = join(ROOT, 'public');
const OUTPUT = join(PUBLIC_DIR, 'social-card.png');

const WIDTH = 1200;
const HEIGHT = 630;

const BRAND = '#D9542B';
const MARK_PAPER = '#FBF6EC';
const PAPER = '#F4EFE4';
const PAPER_RAISED = '#FBF8F0';
const INK = '#221B14';
const INK_SOFT = '#6A5F51';
const INK_FAINT = '#756959';
const RULE = '#D7CEBC';
const RULE_STRONG = '#B6AA94';
const RULE_INK = '#2F261D';
const ACCENT = '#BD431F';

const DISPLAY_FONT = "Georgia, 'Times New Roman', 'Liberation Serif', serif";
const SANS_FONT = "'Segoe UI', 'Helvetica Neue', Arial, 'Liberation Sans', sans-serif";
const MONO_FONT = "Consolas, 'Courier New', 'Liberation Mono', monospace";

/** Two opposing arrows, the same mark used by the app icons and README logo. */
function markArrows(stroke) {
  return `<g fill="none" stroke="${stroke}" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round">
    <path d="M15 24h30M35 14l10 10-10 10" />
    <path d="M49 40H19M29 30 19 40l10 10" />
  </g>`;
}

function mark(x, y, size, { radius = 15 } = {}) {
  const scale = (size / 64).toFixed(4);
  return `<g transform="translate(${x} ${y})">
    <rect width="${size}" height="${size}" rx="${(radius * size) / 64}" fill="${BRAND}" />
    <g transform="scale(${scale})">${markArrows(MARK_PAPER)}</g>
  </g>`;
}

function cardSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
    <rect width="${WIDTH}" height="${HEIGHT}" fill="${PAPER}" />
    <rect x="26" y="26" width="${WIDTH - 52}" height="${HEIGHT - 52}" rx="22" fill="none" stroke="${RULE}" stroke-width="2" />

    <g transform="translate(72 64)">
      ${mark(0, 0, 58, { radius: 14 })}
      <text x="76" y="28" font-family="${DISPLAY_FONT}" font-size="33" font-weight="700" fill="${INK}">Wireless Move</text>
      <text x="77" y="51" font-family="${MONO_FONT}" font-size="12" font-weight="700" letter-spacing="2.2" fill="${INK_SOFT}">DIRECT DISPATCH</text>
    </g>

    <text x="68" y="278" font-family="${DISPLAY_FONT}" font-size="108" font-weight="700" letter-spacing="-3" fill="${INK}">Send it</text>
    <text x="68" y="386" font-family="${DISPLAY_FONT}" font-size="108" font-style="italic" font-weight="700" letter-spacing="-2" fill="${ACCENT}">across the room.</text>

    <rect x="72" y="432" width="52" height="4" rx="2" fill="${ACCENT}" />
    <text x="72" y="478" font-family="${SANS_FONT}" font-size="27" fill="${INK_SOFT}">Files go straight from browser to browser over your own network.</text>
    <text x="72" y="516" font-family="${SANS_FONT}" font-size="26" font-weight="700" fill="${INK}">No accounts. No uploads. No cloud.</text>

    <line x1="72" y1="554" x2="1128" y2="554" stroke="${RULE}" stroke-width="1.5" />
    <text x="72" y="586" font-family="${MONO_FONT}" font-size="14" font-weight="700" letter-spacing="1.6" fill="${INK_FAINT}">WIRELESS-MOVE · INSTALLABLE PWA · WORKS OFFLINE</text>
    <text x="1128" y="586" text-anchor="end" font-family="${MONO_FONT}" font-size="14" font-weight="700" letter-spacing="1.2" fill="${ACCENT}">NO SERVER STORAGE</text>

    <g transform="translate(976 154)" fill="none" stroke="${INK_SOFT}" opacity="0.38">
      <circle r="38" stroke-width="1.5" />
      <circle r="30" stroke-width="1" />
      <path d="M-62 0h28M-68 8h32M-62 -8h28" stroke-width="1.5" />
    </g>

    <g transform="translate(1068 128) rotate(4)">
      <rect x="-66" y="-82" width="132" height="164" rx="5" fill="${PAPER_RAISED}" stroke="${RULE_INK}" stroke-width="2" />
      <rect x="-56" y="-72" width="112" height="144" rx="2" fill="none" stroke="${RULE_STRONG}" stroke-width="1.5" stroke-dasharray="5 4" />
      ${mark(-21, -54, 42, { radius: 10 })}
      <text x="0" y="14" text-anchor="middle" font-family="${DISPLAY_FONT}" font-size="21" font-weight="700" fill="${INK}">Local Post</text>
      <text x="0" y="35" text-anchor="middle" font-family="${MONO_FONT}" font-size="9.5" font-weight="700" letter-spacing="2.4" fill="${INK_SOFT}">DIRECT MAIL</text>
      <text x="0" y="62" text-anchor="middle" font-family="${MONO_FONT}" font-size="13" font-weight="700" letter-spacing="1.5" fill="${ACCENT}">NO. 05</text>
    </g>
  </svg>
`;
}

async function main() {
  await mkdir(PUBLIC_DIR, { recursive: true });
  const png = await sharp(Buffer.from(cardSvg()))
    .resize(WIDTH, HEIGHT, { fit: 'cover' })
    .png({ compressionLevel: 9 })
    .toBuffer();
  await writeFile(OUTPUT, png);
  console.log(`Generated social-card.png (${WIDTH}x${HEIGHT}, ${Math.round(png.length / 1024)} KB) in public/.`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
