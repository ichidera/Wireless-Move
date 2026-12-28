import { fromBase64Url, toBase64Url, utf8Decode, utf8Encode } from '../core/bytes';
import { isDeviceKind, sanitizeDeviceName, type DeviceKind } from '../core/device';
import { MAX_SDP_LENGTH } from '../signaling/protocol';

export const PAIRING_CODE_PREFIX = 'WM1.';
export const PAIRING_VERSION = 1;

const MAX_PID_LENGTH = 32;
const MIN_SDP_LENGTH = 16;
const PID_PATTERN = /^[a-z0-9]+$/;

// SDP lines needed to negotiate one data-channel-only connection. Everything
// else (ICE options we do not use, session metadata) only inflates the QR code.
const KEPT_SDP_PREFIXES: readonly string[] = [
  'v=',
  'o=',
  's=',
  't=',
  'm=',
  'c=',
  'a=group:',
  'a=mid:',
  'a=setup:',
  'a=fingerprint:',
  'a=ice-ufrag:',
  'a=ice-pwd:',
  'a=ice-options:',
  'a=candidate:',
  'a=end-of-candidates',
  'a=sctp-port:',
  'a=max-message-size:',
];

export interface PairingPayload {
  v: typeof PAIRING_VERSION;
  role: 'offer' | 'answer';
  pid: string;
  name: string;
  kind: DeviceKind;
  sdp: string;
}

export function minifySdp(sdp: string): string {
  const kept = sdp
    .split(/\r?\n/)
    .filter((line) => KEPT_SDP_PREFIXES.some((prefix) => line.startsWith(prefix)));
  return `${kept.join('\r\n')}\r\n`;
}

async function compressBytes(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function decompressBytes(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Turns a pairing payload into a compact, copyable and QR-friendly string. */
export async function packPairingCode(payload: PairingPayload): Promise<string> {
  const json = utf8Encode(JSON.stringify(payload));
  const packed = await compressBytes(json);
  return PAIRING_CODE_PREFIX + toBase64Url(packed);
}

export function parsePairingPayload(value: unknown): PairingPayload | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.v !== PAIRING_VERSION) return null;
  if (record.role !== 'offer' && record.role !== 'answer') return null;
  if (typeof record.pid !== 'string' || record.pid.length === 0 || record.pid.length > MAX_PID_LENGTH) {
    return null;
  }
  if (!PID_PATTERN.test(record.pid)) return null;
  const name = sanitizeDeviceName(record.name);
  if (!name || !isDeviceKind(record.kind)) return null;
  if (typeof record.sdp !== 'string' || record.sdp.length < MIN_SDP_LENGTH || record.sdp.length > MAX_SDP_LENGTH) {
    return null;
  }
  if (!record.sdp.startsWith('v=0')) return null;
  return { v: PAIRING_VERSION, role: record.role, pid: record.pid, name, kind: record.kind, sdp: record.sdp };
}

export async function unpackPairingCode(input: string): Promise<PairingPayload | null> {
  const compact = input.replace(/\s+/g, '');
  if (!compact.startsWith(PAIRING_CODE_PREFIX)) return null;
  const body = compact.slice(PAIRING_CODE_PREFIX.length);
  if (body.length === 0) return null;
  try {
    const packed = fromBase64Url(body);
    const json = await decompressBytes(packed);
    const value: unknown = JSON.parse(utf8Decode(json));
    return parsePairingPayload(value);
  } catch {
    return null;
  }
}
