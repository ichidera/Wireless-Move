import { describe, expect, it } from 'vitest';
import { resolveSiteUrl } from '../../../scripts/vite-plugin-site-meta.ts';

describe('resolveSiteUrl', () => {
  it('defaults to the project GitHub Pages address', () => {
    expect(resolveSiteUrl(undefined)).toBe('https://ichidera.github.io/Wireless-Move/');
  });

  it('normalizes subpaths and drops query strings and fragments', () => {
    expect(resolveSiteUrl('https://example.com/team/tool?preview=1#top')).toBe('https://example.com/team/tool/');
    expect(resolveSiteUrl('https://example.com/')).toBe('https://example.com/');
  });

  it('rejects non-http and malformed URLs', () => {
    expect(() => resolveSiteUrl('ftp://example.com/site')).toThrow(/http or https/);
    expect(() => resolveSiteUrl('not a url')).toThrow(/absolute http\(s\) URL/);
  });
});
