import type { Plugin } from 'vite';

/**
 * Adds preload hints for the bundled web fonts so they arrive before first
 * paint and do not swap in later and shift the layout.
 */
export function fontPreloadPlugin(): Plugin {
  return {
    name: 'wireless-move-font-preload',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const index = bundle['index.html'];
      if (!index || index.type !== 'asset') return;

      const html = typeof index.source === 'string' ? index.source : Buffer.from(index.source).toString('utf8');
      const links = Object.keys(bundle)
        .filter((fileName) => fileName.startsWith('assets/') && fileName.endsWith('.woff2'))
        .sort()
        .map((fileName) => `<link rel="preload" href="./${fileName}" as="font" type="font/woff2" crossorigin />`)
        .join('\n    ');
      if (!links) return;

      const moduleScript = /(\s*)(<script type="module")/;
      index.source = moduleScript.test(html)
        ? html.replace(moduleScript, `\n    ${links}$1$2`)
        : html.replace('</head>', `  ${links}\n  </head>`);
    },
  };
}
