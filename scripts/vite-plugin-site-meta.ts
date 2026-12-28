import type { Connect, Plugin } from 'vite';

const DEFAULT_SITE_URL = 'https://ichidera.github.io/Wireless-Move/';

export function resolveSiteUrl(raw: string | undefined): string {
  let candidate: URL;
  try {
    candidate = new URL(raw ?? DEFAULT_SITE_URL);
  } catch {
    throw new Error(`SITE_URL must be an absolute http(s) URL, received "${raw}".`);
  }
  if (candidate.protocol !== 'http:' && candidate.protocol !== 'https:') {
    throw new Error(`SITE_URL must use http or https, received "${raw}".`);
  }
  candidate.search = '';
  candidate.hash = '';
  return candidate.href.endsWith('/') ? candidate.href : `${candidate.href}/`;
}

/**
 * Replaces absolute URLs in index.html, emits robots.txt and sitemap.xml for
 * the built site, and serves those two text files in dev/preview.
 */
export function siteMetaPlugin(rawSiteUrl: string | undefined): Plugin {
  const siteUrl = resolveSiteUrl(rawSiteUrl);
  const imageUrl = new URL('social-card.png', siteUrl).href;
  const robots = `User-agent: *\nAllow: /\n\nSitemap: ${new URL('sitemap.xml', siteUrl).href}\n`;
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url>\n    <loc>${siteUrl}</loc>\n  </url>\n</urlset>\n`;

  const serveText: Connect.NextHandleFunction = (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const pathname = (req.url ?? '').split('?')[0];
    const body =
      pathname === '/robots.txt' ? robots : pathname === '/sitemap.xml' ? sitemap : null;
    if (body === null) return next();
    res.statusCode = 200;
    res.setHeader(
      'Content-Type',
      pathname === '/robots.txt' ? 'text/plain; charset=utf-8' : 'application/xml; charset=utf-8',
    );
    res.setHeader('Content-Length', Buffer.byteLength(body));
    res.end(req.method === 'HEAD' ? undefined : body);
  };

  return {
    name: 'wireless-move-site-meta',
    transformIndexHtml(html) {
      return html
        .replaceAll('__SITE_URL__', siteUrl)
        .replaceAll('__SOCIAL_IMAGE_URL__', imageUrl);
    },
    configureServer(server) {
      server.middlewares.use(serveText);
    },
    configurePreviewServer(server) {
      server.middlewares.use(serveText);
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robots });
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemap });
    },
  };
}
