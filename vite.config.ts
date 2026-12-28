import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';
import { serviceWorkerPlugin } from './scripts/vite-plugin-sw.ts';

export default defineConfig({
  // Relative base so the build works at any GitHub Pages path (user site,
  // project site, or a custom domain) without configuration.
  base: './',
  plugins: [preact(), serviceWorkerPlugin()],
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
});
