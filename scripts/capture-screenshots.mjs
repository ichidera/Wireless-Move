// Refreshes the curated README screenshots: Playwright captures raw states,
// then sharp compresses them into docs/screenshots for version control.
import { spawn } from 'node:child_process';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PLAYWRIGHT_CLI = join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js');
const RAW_DIR = join(ROOT, 'test-results', 'readme-raw');
const OUTPUT_DIR = join(ROOT, 'docs', 'screenshots');

const SHOTS = [
  'app-paper',
  'app-dusk',
  'app-airmail',
  'app-field-notes',
  'app-night-mail',
  'settings-themes',
  'offline-pairing',
  'mobile-home',
  'mobile-incoming',
  'mobile-corner',
  'not-found',
];

const PNG_OPTIONS = {
  compressionLevel: 9,
  palette: true,
  quality: 92,
  colours: 256,
  effort: 10,
  dither: 0.5,
};

function run(args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [PLAYWRIGHT_CLI, ...args], {
      cwd: ROOT,
      env: { ...process.env, ...env },
      stdio: 'inherit',
    });
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`Playwright capture exited with ${signal ?? `code ${code}`}.`));
    });
  });
}

async function main() {
  await rm(RAW_DIR, { recursive: true, force: true });
  await mkdir(RAW_DIR, { recursive: true });
  await mkdir(OUTPUT_DIR, { recursive: true });

  await run(['test', 'e2e/readme-screenshots.spec.ts'], {
    CAPTURE_README: '1',
    README_SCREENSHOT_DIR: RAW_DIR,
  });

  let rawTotal = 0;
  let outputTotal = 0;
  for (const name of SHOTS) {
    const raw = await readFile(join(RAW_DIR, `${name}.png`));
    rawTotal += raw.length;
    const optimized = await sharp(raw).png(PNG_OPTIONS).toBuffer();
    const destination = join(OUTPUT_DIR, `${name}.png`);
    await writeFile(destination, optimized);
    outputTotal += (await stat(destination)).size;
    console.log(`${relative(ROOT, destination)} — ${Math.round(raw.length / 1024)} KB → ${Math.round(optimized.length / 1024)} KB`);
  }

  console.log(
    `Wrote ${SHOTS.length} README screenshots (${Math.round(rawTotal / 1024)} KB raw → ${Math.round(outputTotal / 1024)} KB optimized).`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
