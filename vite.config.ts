import { readFileSync } from 'node:fs';
import preact from '@preact/preset-vite';
import { defineConfig, loadEnv } from 'vite';
import { fontPreloadPlugin } from './scripts/vite-plugin-font-preload.ts';
import { notFoundPreviewPlugin } from './scripts/vite-plugin-not-found.ts';
import { siteMetaPlugin } from './scripts/vite-plugin-site-meta.ts';
import { serviceWorkerPlugin } from './scripts/vite-plugin-sw.ts';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};

export default defineConfig(({ mode }) => {
  // SITE_URL affects generated metadata only, so it deliberately skips Vite's
  // VITE_ client bundle prefix while still being readable from `.env`.
  const env = loadEnv(mode, process.cwd(), 'SITE_URL');
  const siteUrl = process.env.SITE_URL ?? env.SITE_URL;

  return {
    // Relative base so the build works at any GitHub Pages path (user site,
    // project site, or a custom domain) without configuration.
    base: './',
    plugins: [
      preact(),
      siteMetaPlugin(siteUrl),
      notFoundPreviewPlugin(),
      fontPreloadPlugin(),
      serviceWorkerPlugin(),
    ],
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
    },
    build: {
      target: 'es2022',
      sourcemap: false,
    },
    server: {
      host: true,
      port: 5173,
    },
    preview: {
      host: true,
    },
  };
});
