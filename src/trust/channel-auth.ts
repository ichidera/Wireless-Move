import { fromBase64Url, toBase64Url } from '../core/bytes';
import { sanitizeDeviceName } from '../core/device';
import { randomBytes } from '../core/ids';
import {
  deriveIdentityId,
  isValidIdentityPublicKey,
  isValidIdentitySignature,
  signWithIdentity,
  verifyIdentitySignature,
  type DeviceIdentity,
} from './identity';

export const AUTH_MESSAGE_TYPE = 'wm-device-auth';
export const AUTH_PROTOCOL_VERSION = 1;
export const AUTH_TIMEOUT_MS = 6_000;
export const AUTH_RETRY_MS = 250;
export const AUTH_NONCE_BYTES = 32;

const AUTH_CONTEXT = 'wireless-move/device-auth/v1';
const MAX_AUTH_MESSAGE_LENGTH = 4096;
const NONCE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export interface AuthenticatedChannelPeer {
  identityId: string;
  publicKey: string;
  name: string;
}

export interface ChannelAuthOptions {
  channel: RTCDataChannel;
  localPeerId: string;
  remotePeerId: string;
  identity: DeviceIdentity;
  deviceName: string;
  timeoutMs?: number;
}

interface AuthHello {
  t: typeof AUTH_MESSAGE_TYPE;
  v: typeof AUTH_PROTOCOL_VERSION;
  step: 'hello';
  publicKey: string;
  nonce: string;
  name: string;
}

interface AuthProof {
  t: typeof AUTH_MESSAGE_TYPE;
  v: typeof AUTH_PROTOCOL_VERSION;
  step: 'proof';
  signature: string;
}

interface TranscriptParty {
  id: string;
  publicKey: string;
  nonce: string;
  name: string;
}

/**
 * Both sides sign this transcript. Sorting by ephemeral peer id gives both
 * devices the same bytes without assigning an asymmetric challenge role.
 */
export function buildAuthTranscript(
  local: TranscriptParty,
  remote: TranscriptParty,
): string {
  const ordered = [local, remote].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return JSON.stringify({
    v: AUTH_PROTOCOL_VERSION,
    purpose: AUTH_CONTEXT,
    peers: ordered.map((party) => ({
      id: party.id,
      publicKey: party.publicKey,
      nonce: party.nonce,
      name: party.name,
    })),
  });
}

function isValidAuthNonce(value: unknown): value is string {
  if (typeof value !== 'string' || !NONCE_PATTERN.test(value)) return false;
  try {
    return fromBase64Url(value).byteLength === AUTH_NONCE_BYTES;
  } catch {
    return false;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseAuthHello(value: Record<string, unknown>): AuthHello | null {
  if (value.t !== AUTH_MESSAGE_TYPE || value.v !== AUTH_PROTOCOL_VERSION || value.step !== 'hello') {
    return null;
  }
  const name = typeof value.name === 'string' ? sanitizeDeviceName(value.name) : null;
  if (
    typeof value.publicKey !== 'string' ||
    !isValidIdentityPublicKey(value.publicKey) ||
    !isValidAuthNonce(value.nonce) ||
    !name
  ) {
    return null;
  }
  return {
    t: AUTH_MESSAGE_TYPE,
    v: AUTH_PROTOCOL_VERSION,
    step: 'hello',
    publicKey: value.publicKey,
    nonce: value.nonce,
    name,
  };
}

function parseAuthProof(value: Record<string, unknown>): AuthProof | null {
  if (value.t !== AUTH_MESSAGE_TYPE || value.v !== AUTH_PROTOCOL_VERSION || value.step !== 'proof') {
    return null;
  }
  if (typeof value.signature !== 'string' || !isValidIdentitySignature(value.signature)) return null;
  return {
    t: AUTH_MESSAGE_TYPE,
    v: AUTH_PROTOCOL_VERSION,
    step: 'proof',
    signature: value.signature,
  };
}

/**
 * Authenticates the peer behind an open data channel with a signed,
 * nonce-bound key exchange before any transfer message is accepted. Resolves
 * only after the remote device has proven possession of its persistent key.
 */
export function authenticateChannel(options: ChannelAuthOptions): Promise<AuthenticatedChannelPeer> {
  const { channel, localPeerId, remotePeerId, identity } = options;
  const timeoutMs = options.timeoutMs ?? AUTH_TIMEOUT_MS;
  const localName = sanitizeDeviceName(options.deviceName) ?? 'Nearby device';
  const localNonce = toBase64Url(randomBytes(AUTH_NONCE_BYTES));

  return new Promise((resolve, reject) => {
    let settled = false;
    let pendingHello: AuthHello | null = null;
    let remoteHello: (AuthHello & { identityId: string }) | null = null;
    let pendingProof: string | null = null;
    let remoteSignature: string | null = null;
    let localSignature: string | null = null;
    let proofInFlight = false;
    let verifying = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let timeoutTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      channel.removeEventListener('message', onMessage);
      channel.removeEventListener('close', onClose);
      if (retryTimer) clearTimeout(retryTimer);
      if (timeoutTimer) clearTimeout(timeoutTimer);
      retryTimer = null;
      timeoutTimer = null;
    };

    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };

    const succeed = (peer: AuthenticatedChannelPeer) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(peer);
    };

    const send = (payload: AuthHello | AuthProof): boolean => {
      if (settled) return false;
      if (channel.readyState !== 'open') {
        fail(new Error('Connection closed before the device was verified.'));
        return false;
      }
      try {
        channel.send(JSON.stringify(payload));
        return true;
      } catch {
        fail(new Error('Could not start device verification.'));
        return false;
      }
    };

    const transcriptFor = (remote: AuthHello): string =>
      buildAuthTranscript(
        { id: localPeerId, publicKey: identity.publicKey, nonce: localNonce, name: localName },
        { id: remotePeerId, publicKey: remote.publicKey, nonce: remote.nonce, name: remote.name },
      );

    const sendProof = async (remote: AuthHello): Promise<void> => {
      if (settled || proofInFlight) return;
      proofInFlight = true;
      try {
        localSignature ??= await signWithIdentity(identity.privateKey, transcriptFor(remote));
        if (settled) return;
        send({ t: AUTH_MESSAGE_TYPE, v: AUTH_PROTOCOL_VERSION, step: 'proof', signature: localSignature });
      } catch {
        fail(new Error('Could not sign this device’s identity.'));
      } finally {
        proofInFlight = false;
      }
    };

    const tryComplete = async (): Promise<void> => {
      if (settled || verifying || !remoteHello || !remoteSignature) return;
      verifying = true;
      const remote = remoteHello;
      const signature = remoteSignature;
      try {
        const valid = await verifyIdentitySignature(remote.publicKey, transcriptFor(remote), signature);
        if (settled) return;
        if (!valid) {
          fail(new Error('The other device’s identity proof was not valid.'));
          return;
        }
        succeed({ identityId: remote.identityId, publicKey: remote.publicKey, name: remote.name });
      } catch {
        fail(new Error('The other device’s identity proof was not valid.'));
      } finally {
        verifying = false;
      }
    };

    const scheduleRetry = () => {
      if (settled || retryTimer) return;
      retryTimer = setTimeout(function retryTick() {
        retryTimer = null;
        if (settled) return;
        if (!remoteHello) {
          send({
            t: AUTH_MESSAGE_TYPE,
            v: AUTH_PROTOCOL_VERSION,
            step: 'hello',
            publicKey: identity.publicKey,
            nonce: localNonce,
            name: localName,
          });
          scheduleRetry();
          return;
        }
        if (!remoteSignature) {
          void sendProof(remoteHello);
          scheduleRetry();
        }
      }, AUTH_RETRY_MS);
    };

    const onClose = () => {
      fail(new Error('Connection closed before the device was verified.'));
    };

    const onMessage = (event: MessageEvent) => {
      if (settled) return;
      if (typeof event.data !== 'string' || event.data.length > MAX_AUTH_MESSAGE_LENGTH) {
        fail(new Error('Unexpected message during device verification.'));
        return;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(event.data);
      } catch {
        fail(new Error('Unexpected message during device verification.'));
        return;
      }
      if (!isRecord(parsed)) {
        fail(new Error('Unexpected message during device verification.'));
        return;
      }

      if (parsed.step === 'hello') {
        const hello = parseAuthHello(parsed);
        if (!hello) {
          fail(new Error('The other device sent an invalid identity.'));
          return;
        }
        // Compare against a hello still being hashed too, so a second identity
        // that arrives before the digest finishes cannot slip through.
        const seen = remoteHello ?? pendingHello;
        if (seen) {
          if (
            seen.publicKey !== hello.publicKey ||
            seen.nonce !== hello.nonce ||
            seen.name !== hello.name
          ) {
            fail(new Error('The other device changed its identity mid-handshake.'));
          }
          return;
        }
        pendingHello = hello;
        void deriveIdentityId(hello.publicKey)
          .then((identityId) => {
            if (settled) return;
            remoteHello = { ...hello, identityId };
            if (pendingProof && !remoteSignature) remoteSignature = pendingProof;
            void sendProof(hello);
            if (remoteSignature) {
              if (retryTimer) {
                clearTimeout(retryTimer);
                retryTimer = null;
              }
              void tryComplete();
            } else {
              scheduleRetry();
            }
          })
          .catch(() => fail(new Error('The other device sent an invalid identity.')));
        return;
      }

      if (parsed.step === 'proof') {
        const proof = parseAuthProof(parsed);
        if (!proof) {
          fail(new Error('Unexpected identity proof from the other device.'));
          return;
        }
        const seenSignature = remoteSignature ?? pendingProof;
        if (seenSignature) {
          if (seenSignature !== proof.signature) {
            fail(new Error('The other device changed its identity proof.'));
          }
          return;
        }
        if (!remoteHello) {
          // Crypto hashing is async; a fast peer can answer before it settles.
          pendingProof = proof.signature;
          return;
        }
        remoteSignature = proof.signature;
        if (retryTimer) {
          clearTimeout(retryTimer);
          retryTimer = null;
        }
        void tryComplete();
        return;
      }

      fail(new Error('Unexpected message during device verification.'));
    };

    timeoutTimer = setTimeout(() => {
      fail(new Error('Timed out while verifying the other device.'));
    }, timeoutMs);

    channel.addEventListener('message', onMessage);
    channel.addEventListener('close', onClose);

    if (
      !send({
        t: AUTH_MESSAGE_TYPE,
        v: AUTH_PROTOCOL_VERSION,
        step: 'hello',
        publicKey: identity.publicKey,
        nonce: localNonce,
        name: localName,
      })
    ) {
      return;
    }
    scheduleRetry();
  });
}
