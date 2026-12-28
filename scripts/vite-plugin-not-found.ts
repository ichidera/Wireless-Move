import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import type { Plugin } from 'vite';

const HTML_CONTENT_TYPE = 'text/html; charset=utf-8';
const TEXT_CONTENT_TYPE = 'text/plain; charset=utf-8';

function isFileInside(rootDir: string, candidate: string): boolean {
  if (!candidate.startsWith(rootDir + sep)) return false;
  try {
    return existsSync(candidate) && statSync(candidate).isFile();
  } catch {
    return false;
  }
}

/**
 * Makes `vite preview` behave like GitHub Pages: unknown paths return the
 * generated 404.html with a real 404 status instead of the SPA fallback.
 */
export function notFoundPreviewPlugin(): Plugin {
  let outDir = 'dist';

  return {
    name: 'wireless-move-not-found-preview',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    configurePreviewServer(server) {
      const distDir = outDir;
      const notFoundPath = resolve(distDir, '404.html');

      server.middlewares.use((req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') return next();
        if (!req.url) return next();

        let pathname: string;
        try {
          pathname = decodeURIComponent(req.url.split('?')[0]);
        } catch {
          return next();
        }
        if (!pathname.startsWith('/')) return next();
        if (pathname === '/' || pathname === '/index.html' || pathname === '/404.html') {
          return next();
        }

        const target = resolve(distDir, `.${pathname}`);
        if (isFileInside(distDir, target)) return next();

        if (existsSync(notFoundPath)) {
          const html = readFileSync(notFoundPath);
          res.statusCode = 404;
          res.setHeader('Content-Type', HTML_CONTENT_TYPE);
          res.setHeader('Content-Length', Buffer.byteLength(html));
          res.end(req.method === 'HEAD' ? undefined : html);
          return;
        }

        res.statusCode = 404;
        res.setHeader('Content-Type', TEXT_CONTENT_TYPE);
        res.end(req.method === 'HEAD' ? undefined : 'Not Found');
      });
    },
  };
}
