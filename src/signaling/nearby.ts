/**
 * Public-IP discovery over STUN. Devices behind the same router learn the
 * same public IPv4 address, which lets them meet in a shared "Nearby" room
 * without any account or server of our own.
 */

export const STUN_SERVERS: readonly string[] = [
  'stun:stun.cloudflare.com:3478',
  'stun:stun.l.google.com:19302',
  'stun:global.stun.twilio.com:3478',
];

const PUBLIC_IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
const DEFAULT_PROBE_TIMEOUT_MS = 5_000;

export function defaultIceServers(): RTCIceServer[] {
  return STUN_SERVERS.map((urls) => ({ urls }));
}

/** True for addresses that only make sense inside a private network. */
export function isPrivateIPv4(ip: string): boolean {
  const [a, b] = ip.split('.').map(Number);
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // carrier-grade NAT
  return false;
}

/**
 * Pulls the server-reflexive IPv4 address out of an ICE candidate. Works with
 * both RTCIceCandidate objects and plain candidate strings; IPv6 and private
 * addresses are ignored on purpose (they do not identify a shared network).
 */
export function extractSrflxIPv4(candidate: { candidate?: string } | null | undefined): string | null {
  const line = candidate?.candidate;
  if (!line) return null;
  // candidate:<foundation> <component> <transport> <priority> <address> <port> typ <type> ...
  const parts = line.split(/\s+/);
  if (parts.length < 8 || parts[6] !== 'typ' || parts[7] !== 'srflx') return null;
  const address = parts[4];
  if (!PUBLIC_IPV4.test(address) || isPrivateIPv4(address)) return null;
  return address;
}

export interface PublicIpv4Probe {
  promise: Promise<string | null>;
  cancel: () => void;
}

/**
 * Asks STUN servers for our public IPv4 address. Resolves with null when the
 * network blocks STUN or only offers IPv6.
 */
export function probePublicIPv4(
  timeoutMs = DEFAULT_PROBE_TIMEOUT_MS,
  iceServers: RTCIceServer[] = defaultIceServers(),
): PublicIpv4Probe {
  let pc: RTCPeerConnection | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let finished = false;
  let settle: (ip: string | null) => void = () => {};

  const cleanup = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (pc) {
      pc.onicecandidate = null;
      try {
        pc.close();
      } catch {
        // Already closed.
      }
      pc = null;
    }
  };

  const promise = new Promise<string | null>((resolve) => {
    settle = (ip) => {
      if (finished) return;
      finished = true;
      cleanup();
      resolve(ip);
    };

    try {
      pc = new RTCPeerConnection({ iceServers });
    } catch {
      settle(null);
      return;
    }

    timer = setTimeout(() => settle(null), timeoutMs);

    pc.onicecandidate = (event) => {
      if (!event.candidate) {
        settle(null); // gathering finished without a usable IPv4 srflx candidate
        return;
      }
      const ip = extractSrflxIPv4(event.candidate);
      if (ip) settle(ip);
    };

    pc.createDataChannel('probe');
    pc.createOffer()
      .then((offer) => pc?.setLocalDescription(offer))
      .catch(() => settle(null));
  });

  return {
    promise,
    cancel: () => settle(null),
  };
}

export async function detectPublicIPv4(
  timeoutMs = DEFAULT_PROBE_TIMEOUT_MS,
  iceServers: RTCIceServer[] = defaultIceServers(),
): Promise<string | null> {
  return probePublicIPv4(timeoutMs, iceServers).promise;
}
