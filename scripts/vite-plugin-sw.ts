import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

const TEMPLATE_PATH = fileURLToPath(new URL('./pwa/sw-template.js', import.meta.url));
const SW_FILENAME = 'sw.js';

function listFiles(dir: string): string[] {
  const entries = readdirSync(dir, { withFileTypes: true });
  return entries.flatMap((entry) => {
    const full = join(dir, entry.name);
    return entry.isDirectory() ? listFiles(full) : [full];
  });
}

/**
 * Builds `sw.js` after the bundle is written, embedding a precache manifest
 * of every emitted file and a hash of their contents as the cache version.
 */
export function serviceWorkerPlugin(): Plugin {
  let outDir = 'dist';

  return {
    name: 'wireless-move-sw',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    closeBundle() {
      const files = listFiles(outDir)
        .map((full) => relative(outDir, full).split(sep).join('/'))
        .filter((file) => file !== SW_FILENAME && !file.endsWith('.map'))
        .sort();

      const hash = createHash('sha256');
      for (const file of files) {
        hash.update(file);
        hash.update(readFileSync(join(outDir, file)));
      }
      const version = hash.digest('hex').slice(0, 12);

      const precache = ['./', ...files.map((file) => `./${file}`)];
      const template = readFileSync(TEMPLATE_PATH, 'utf8');
      const sw = template
        .replace("'__VERSION__'", JSON.stringify(version))
        .replace('__PRECACHE__', JSON.stringify(precache));

      writeFileSync(join(outDir, SW_FILENAME), sw);
    },
  };
}
