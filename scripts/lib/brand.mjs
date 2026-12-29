// Shared vector mark used by the icon generator and the self-contained 404 page.
export const BRAND = '#D9542B';
export const PAPER = '#FBF6EC';

/** The mark: two opposing arrows, the top one pointing right, the bottom one left. */
export function markSvg({ rounded = true, scale = 1 } = {}) {
  const radius = rounded ? 15 : 0;
  const offset = 32 * (1 - scale);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="${radius}" fill="${BRAND}"/>
  <g transform="translate(${offset.toFixed(2)} ${offset.toFixed(2)}) scale(${scale})" fill="none" stroke="${PAPER}" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round">
    <path d="M15 24h30M35 14l10 10-10 10"/>
    <path d="M49 40H19M29 30 19 40l10 10"/>
  </g>
</svg>
`;
}
