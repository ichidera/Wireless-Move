// Builds the self-contained public/404.html page from the shared palette tokens
// so GitHub Pages can serve it at any nested path, online or offline.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TEMPLATE = join(ROOT, 'scripts', 'templates', '404.html');
const THEMES = join(ROOT, 'src', 'ui', 'styles', 'themes.css');
const OUTPUT = join(ROOT, 'public', '404.html');
const PLACEHOLDER = '/* __THEME_PALETTES__ */';

async function main() {
  const [template, themes] = await Promise.all([
    readFile(TEMPLATE, 'utf8'),
    readFile(THEMES, 'utf8'),
  ]);
  if (!template.includes(PLACEHOLDER)) {
    throw new Error(`404 template is missing the ${PLACEHOLDER} placeholder.`);
  }
  const html = template.replace(PLACEHOLDER, themes.trim());
  await mkdir(dirname(OUTPUT), { recursive: true });
  await writeFile(OUTPUT, html, 'utf8');
  console.log('Generated 404.html in public/.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
