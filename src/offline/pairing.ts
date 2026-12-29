import type { PeerIdentity, PeerMesh } from '../webrtc/peer-mesh';
import { PeerLink } from '../webrtc/peer-link';
import {
  minifySdp,
  packPairingCode,
  unpackPairingCode,
  PAIRING_VERSION,
  type PairingPayload,
} from './codec';

const ICE_GATHERING_TIMEOUT_MS = 3_000;
const CHANNEL_OPEN_TIMEOUT_MS = 15_000;
const PENDING_LIFETIME_MS = 5 * 60_000;

interface PairingSession {
  link: PeerLink;
  own: PeerIdentity;
  remote: PeerIdentity | null;
  channel: RTCDataChannel | null;
  settled: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  resolveOpened: ((channel: RTCDataChannel) => void) | null;
  rejectOpened: ((error: Error) => void) | null;
}

/**
 * Offline pairing: two devices trade WebRTC offer and answer codes as text or
 * QR codes, with no broker or internet involved. Both sides only use host
 * candidates so the codes stay small and the connection stays on the local
 * network.
 */
export class OfflinePairingService {
  private invite: PairingSession | null = null;
  private answer: PairingSession | null = null;
  private readonly activeLinks = new Set<PeerLink>();

  constructor(private readonly deps: { identity: () => PeerIdentity; mesh: PeerMesh }) {}

  /** Device A, step 1: produces the invite code that starts pairing. */
  async createInvite(): Promise<string> {
    this.cancelPending();
    const ownPeer = this.ownPeer();
    const session = this.startSession(true, ownPeer, null);
    this.invite = session;
    try {
      await session.link.start();
      await session.link.waitForIceGathering(ICE_GATHERING_TIMEOUT_MS);
      const payload: PairingPayload = {
        v: PAIRING_VERSION,
        role: 'offer',
        pid: ownPeer.id,
        name: ownPeer.name,
        kind: ownPeer.kind,
        sdp: minifySdp(session.link.localSdp),
      };
      session.timer = setTimeout(() => this.expire('invite', session), PENDING_LIFETIME_MS);
      return await packPairingCode(payload);
    } catch {
      this.cancelPending();
      throw new Error('Could not create an invite on this device.');
    }
  }

  /** Device B: reads an invite code and produces the reply code. */
  async acceptInvite(code: string): Promise<string> {
    const payload = await unpackPairingCode(code);
    if (!payload) throw new Error("That doesn't look like a Wireless Move invite code.");
    if (payload.role !== 'offer') {
      throw new Error('That is a reply code. Start with "Create an invite" on the first device.');
    }

    this.cancelPending();
    const ownPeer = this.ownPeer();
    const remote: PeerIdentity = { id: payload.pid, name: payload.name, kind: payload.kind };
    const session = this.startSession(false, ownPeer, remote);
    this.answer = session;
    try {
      await session.link.acceptOffer(payload.sdp);
      await session.link.waitForIceGathering(ICE_GATHERING_TIMEOUT_MS);
      const reply: PairingPayload = {
        v: PAIRING_VERSION,
        role: 'answer',
        pid: ownPeer.id,
        name: ownPeer.name,
        kind: ownPeer.kind,
        sdp: minifySdp(session.link.localSdp),
      };
      session.timer = setTimeout(() => this.expire('answer', session), PENDING_LIFETIME_MS);
      return await packPairingCode(reply);
    } catch {
      this.cancelPending();
      throw new Error('Could not read that invite code.');
    }
  }

  /** Device A, step 2: applies the reply code and waits for the channel to open. */
  async submitReply(code: string): Promise<void> {
    const session = this.invite;
    if (!session) throw new Error('Create an invite first.');
    const payload = await unpackPairingCode(code);
    if (!payload) throw new Error("That doesn't look like a Wireless Move reply code.");
    if (payload.role !== 'answer') {
      throw new Error('That is an invite code. On the other device, choose "Join an invite" and send back the reply.');
    }
    if (session.remote) throw new Error('This invite already has a reply.');
    session.remote = { id: payload.pid, name: payload.name, kind: payload.kind };

    try {
      await session.link.acceptAnswer(payload.sdp);
      await this.waitForOpen(session, CHANNEL_OPEN_TIMEOUT_MS);
    } catch (error) {
      this.cancelPending();
      throw error instanceof Error ? error : new Error('The devices did not connect.');
    }
  }

  /** Closes any pairing attempt that has not connected yet. */
  cancelPending(): void {
    if (this.invite) {
      this.closeSession(this.invite);
      this.invite = null;
    }
    if (this.answer) {
      this.closeSession(this.answer);
      this.answer = null;
    }
  }

  private ownPeer(): PeerIdentity {
    // Keep the offline pairing id aligned with the mesh identity id so the
    // signed channel-authentication transcript matches on both devices.
    const identity = this.deps.identity();
    return { id: identity.id, name: identity.name, kind: identity.kind };
  }

  private startSession(initiator: boolean, own: PeerIdentity, remote: PeerIdentity | null): PairingSession {
    const session: PairingSession = {
      link: null as unknown as PeerLink,
      own,
      remote,
      channel: null,
      settled: false,
      timer: null,
      resolveOpened: null,
      rejectOpened: null,
    };
    const link = new PeerLink({ initiator, iceServers: [], trickle: false }, {
      onChannelOpened: (channel) => this.handleOpened(session, channel),
      onStateChange: (state) => {
        if ((state === 'failed' || state === 'closed') && !session.settled) {
          session.settled = true;
          session.rejectOpened?.(new Error('The connection could not be established.'));
        }
      },
    });
    session.link = link;
    return session;
  }

  private handleOpened(session: PairingSession, channel: RTCDataChannel): void {
    if (session.settled) return;
    session.settled = true;
    if (session.timer) clearTimeout(session.timer);
    session.timer = null;
    session.channel = channel;

    if (this.invite === session) this.invite = null;
    if (this.answer === session) this.answer = null;

    const remote = session.remote;
    if (remote) {
      this.deps.mesh.addOfflinePeer(remote, channel);
      this.activeLinks.add(session.link);
      channel.addEventListener('close', () => {
        this.activeLinks.delete(session.link);
        session.link.close();
      });
    }
    session.resolveOpened?.(channel);
  }

  private waitForOpen(session: PairingSession, timeoutMs: number): Promise<RTCDataChannel> {
    const opened = new Promise<RTCDataChannel>((resolve, reject) => {
      session.resolveOpened = resolve;
      session.rejectOpened = reject;
    });
    // Avoid unhandled rejections if the caller gives up first.
    void opened.catch(() => {});
    return new Promise<RTCDataChannel>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('The devices did not connect in time. Check that both are on the same network and try again.'));
      }, timeoutMs);
      opened.then(
        (channel) => {
          clearTimeout(timer);
          resolve(channel);
        },
        (error: unknown) => {
          clearTimeout(timer);
          reject(error instanceof Error ? error : new Error('The devices did not connect.'));
        },
      );
    });
  }

  private expire(slot: 'invite' | 'answer', session: PairingSession): void {
    const current = slot === 'invite' ? this.invite : this.answer;
    if (current !== session) return;
    this.closeSession(session);
    if (slot === 'invite') this.invite = null;
    else this.answer = null;
  }

  private closeSession(session: PairingSession): void {
    if (session.timer) clearTimeout(session.timer);
    session.timer = null;
    if (session.settled) return;
    session.settled = true;
    session.rejectOpened?.(new Error('Pairing was canceled.'));
    try {
      session.link.close();
    } catch {
      // Already closed.
    }
  }
}
