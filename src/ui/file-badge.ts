const MAX_BADGE_LENGTH = 4;

/** Short uppercase label for a file's extension, e.g. "PDF" or "JPEG". */
export function fileBadge(name: string): string {
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot === name.length - 1) return 'FILE';
  const extension = name
    .slice(dot + 1)
    .replace(/[^a-z0-9]/gi, '')
    .toUpperCase();
  return extension ? extension.slice(0, MAX_BADGE_LENGTH) : 'FILE';
}
