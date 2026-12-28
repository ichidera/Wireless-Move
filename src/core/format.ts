const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const;
const BYTE_STEP = 1024;
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;

function trimDecimal(value: number, digits: number): string {
  return value.toFixed(digits).replace(/\.0+$/, '');
}

export function formatBytes(bytes: number, digits = 1): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  let value = bytes;
  let unit = 0;
  while (value >= BYTE_STEP && unit < BYTE_UNITS.length - 1) {
    value /= BYTE_STEP;
    unit += 1;
  }
  if (unit === 0) return `${Math.round(value)} B`;
  return `${trimDecimal(value, digits)} ${BYTE_UNITS[unit]}`;
}

export function formatSpeed(bytesPerSecond: number): string {
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return '—';
  return `${formatBytes(bytesPerSecond)}/s`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0s';
  if (seconds < 1) return '<1s';
  const rounded = Math.round(seconds);
  if (rounded < SECONDS_PER_MINUTE) return `${rounded}s`;
  if (rounded < SECONDS_PER_HOUR) {
    const minutes = Math.floor(rounded / SECONDS_PER_MINUTE);
    const rest = rounded % SECONDS_PER_MINUTE;
    return rest === 0 ? `${minutes}m` : `${minutes}m ${rest}s`;
  }
  const hours = Math.floor(rounded / SECONDS_PER_HOUR);
  const minutes = Math.round((rounded % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
  return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`;
}

export function formatCount(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

/** Keeps the file name people will see on disk safe and short. */
export function safeDownloadName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? 'file';
  const cleaned = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '_').trim();
  return cleaned.length > 0 ? cleaned.slice(0, 180) : 'file';
}
