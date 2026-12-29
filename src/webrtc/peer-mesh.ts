import type { DeviceKind } from '../core/device';
import { randomId } from '../core/ids';
import { defaultIceServers } from '../signaling/nearby';
import type { SignalMessage } from '../signaling/protocol';
import { PeerLink, type PeerLinkState } from './peer-link';

export const HEARTBEAT_INTERVAL_MS = 10_000;
export const PEER_TTL_MS = 36_000;
export const SWEEP_INTERVAL_MS = 4_000;
export const LINK_TIMEOUT_MS = 13_000;
export const DISCONNECT_GRACE_MS = 4_000;
export const ICE_RESTART_DELAY_MS = 1_200;
export const ICE_RESTART_RETRY_MS = 2_500;
export const ICE_RESTART_MAX_ATTEMPTS = 3;
export const ICE_RECOVERY_GRACE_MS = 20_000;
export const RETRY_BASE_MS = 1_200;
export const RETRY_MAX_MS = 8_000;
export const CANDIDATE_TTL_MS = 15_000;
export const MAX_PENDING_CANDIDATES = 64;
export const HELLO_REPLY_DEBOUNCE_MS = 80;
const HELLO_REPLY_JITTER_MS = 160;
const HELLO_REPLY_MIN_INTERVAL_MS = 2_500;

export interface PeerIdentity {
  id: string;
  name: string;
  kind: DeviceKind;
}

export type PeerSource = 'online' | 'offline';
export type PeerConnState = 'discovered' | 'connecting' | 'connected' | 'disconnected';

export interface PeerSnapshot {
  id: string;
  name: string;
  kind: DeviceKind;
  source: PeerSource;
  state: PeerConnState;
}

/** Transport-agnostic view of the room signaling used by the mesh. */
export interface SignalSender {
  send(message: SignalMessage): Promise<boolean>;
  isOnline(): boolean;
}

export interface PeerMeshEvents {
  onPeersChanged: (peers: PeerSnapshot[]) => void;
  onChannelOpen: (peerId: string, channel: RTCDataChannel) => void;
  onChannelClose: (peerId: string, channel: RTCDataChannel) => void;
}

interface PendingCandidate {
  candidate: RTCIceCandidateInit;
  at: number;
}

interface PeerRecord {
  id: string;
  name: string;
  kind: DeviceKind;
  source: PeerSource;
  state: PeerConnState;
  lastSeen: number;
  link: PeerLink | null;
  linkSid: string | null;
  channel: RTCDataChannel | null;
  pendingCandidates: Map<string, PendingCandidate[]>;
  retryAttempt: number;
  retryTimer: ReturnType<typeof setTimeout> | null;
  linkTimer: ReturnType<typeof setTimeout> | null;
  disconnectTimer: ReturnType<typeof setTimeout> | null;
  iceRestartTimer: ReturnType<typeof setTimeout> | null;
  iceRecoveryTimer: ReturnType<typeof setTimeout> | null;
  iceRestartAttempts: number;
}

export interface PeerMeshOptions {
  identity: PeerIdentity;
  events: PeerMeshEvents;
  /** Resolved ICE servers for new links; called for each new PeerLink. */
  iceServers?: () => RTCIceServer[];
}

const STATE_ORDER: Record<PeerConnState, number> = {
  connected: 0,
  connecting: 1,
  disconnected: 2,
  discovered: 3,
};

/**
 * Discovers peers in a room and keeps a data channel open to each of them.
 * The peer with the lexicographically smaller id offers; that single rule
 * avoids offer glare. Existing connections survive signaling outages, and
 * retries back off while the room is unreachable.
 */
export class PeerMesh {
  private readonly identity: PeerIdentity;
  private readonly events: PeerMeshEvents;
  private readonly iceServersProvider: () => RTCIceServer[];
  private readonly peers = new Map<string, PeerRecord>();
  private transport: SignalSender | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private sweepTimer: ReturnType<typeof setInterval> | null = null;
  private replyTimer: ReturnType<typeof setTimeout> | null = null;
  private lastAnnounceAt = 0;
  private lastEmittedSignature = '';

  constructor(options: PeerMeshOptions) {
    this.identity = { ...options.identity };
    this.events = options.events;
    this.iceServersProvider = options.iceServers ?? defaultIceServers;
  }

  get peerId(): string {
    return this.identity.id;
  }

  /** Switches to the transport for a (new) room, replacing any previous one. */
  attachTransport(transport: SignalSender): void {
    this.transport = transport;
    this.startTimers();
    this.announce();
  }

  /** Sends a goodbye best-effort and removes every online peer. */
  async detachTransport(): Promise<void> {
    const transport = this.transport;
    this.transport = null;
    this.stopTimers();
    if (transport?.isOnline()) {
      try {
        await transport.send({ t: 'bye', from: this.identity.id });
      } catch {
        // Best effort only; peers also expire on their own.
      }
    }
    for (const peer of [...this.peers.values()]) {
      if (peer.source === 'online') this.removeRecord(peer.id);
    }
  }

  /** Called by the owner when the room transport comes online or gains brokers. */
  notifyTransportOnline(): void {
    this.announce();
    for (const peer of this.peers.values()) {
      this.maybeInitiate(peer);
      if (
        peer.source === 'online' &&
        peer.link?.initiator &&
        peer.channel &&
        peer.link.state !== 'connected' &&
        peer.link.state !== 'closed'
      ) {
        // Signaling returned while an active channel is still trying to
        // recover: allow another round of ICE restarts.
        peer.iceRestartAttempts = 0;
        this.beginActiveLinkRecovery(peer, peer.link, false);
      }
    }
  }

  updateIdentity(patch: Partial<Pick<PeerIdentity, 'name' | 'kind'>>): void {
    if (patch.name) this.identity.name = patch.name;
    if (patch.kind) this.identity.kind = patch.kind;
    this.announce();
  }

  getPeers(): PeerSnapshot[] {
    return [...this.peers.values()]
      .map((peer) => ({
        id: peer.id,
        name: peer.name,
        kind: peer.kind,
        source: peer.source,
        state: peer.state,
      }))
      .sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state]);
  }

  /** Registers a channel established outside signaling (offline pairing). */
  addOfflinePeer(peer: PeerIdentity, channel: RTCDataChannel): void {
    if (peer.id === this.identity.id) return;
    if (this.peers.has(peer.id)) this.removeRecord(peer.id);

    const record = this.createRecord(peer.id, peer.name, peer.kind, 'offline');
    record.state = 'connected';
    record.channel = channel;
    this.peers.set(record.id, record);

    channel.addEventListener('close', () => {
      if (record.channel === channel) this.removeRecord(record.id);
    });

    this.emitPeers();
    this.events.onChannelOpen(record.id, channel);
  }

  handleMessage(message: SignalMessage): void {
    if (message.from === this.identity.id) return;

    switch (message.t) {
      case 'hello':
        this.handleHello(message.from, message.name, message.kind);
        return;
      case 'bye':
        this.handleBye(message.from);
        return;
      case 'offer':
        if (message.to === this.identity.id) {
          this.handleOffer(message.from, message.sid, message.sdp, message.restart === true);
        }
        return;
      case 'answer':
        if (message.to === this.identity.id) {
          this.handleAnswer(message.from, message.sid, message.sdp, message.restart === true);
        }
        return;
      case 'ice':
        if (message.to === this.identity.id) this.handleIce(message.from, message.sid, message.candidate);
        return;
    }
  }

  /** Tears everything down; used when the page is going away. */
  shutdown(): void {
    const transport = this.transport;
    this.transport = null;
    this.stopTimers();
    if (transport?.isOnline()) {
      void transport.send({ t: 'bye', from: this.identity.id });
    }
    for (const peer of [...this.peers.values()]) this.removeRecord(peer.id);
  }

  // ---------------------------------------------------------------------------
  // Presence

  private handleHello(from: string, name: string, kind: DeviceKind): void {
    const now = Date.now();
    let peer = this.peers.get(from);
    let changed = false;

    if (!peer) {
      peer = this.createRecord(from, name, kind, 'online');
      this.peers.set(peer.id, peer);
      changed = true;
    } else {
      if (peer.name !== name || peer.kind !== kind) {
        peer.name = name;
        peer.kind = kind;
        changed = true;
      }
      if (peer.source === 'offline' && !peer.channel) {
        peer.source = 'online';
        changed = true;
      }
      peer.lastSeen = now;
    }

    if (changed) this.emitPeers();
    this.scheduleHelloReply();
    this.maybeInitiate(peer);
  }

  private handleBye(from: string): void {
    const peer = this.peers.get(from);
    if (!peer || peer.source === 'offline') return;
    this.removeRecord(from);
  }

  private announce(): void {
    if (!this.transport?.isOnline()) return;
    this.lastAnnounceAt = Date.now();
    void this.transport.send({
      t: 'hello',
      from: this.identity.id,
      name: this.identity.name,
      kind: this.identity.kind,
    });
  }

  private scheduleHelloReply(): void {
    if (this.replyTimer) return;
    if (Date.now() - this.lastAnnounceAt < HELLO_REPLY_MIN_INTERVAL_MS) return;
    const delay = HELLO_REPLY_DEBOUNCE_MS + Math.random() * HELLO_REPLY_JITTER_MS;
    this.replyTimer = setTimeout(() => {
      this.replyTimer = null;
      if (Date.now() - this.lastAnnounceAt >= HELLO_REPLY_MIN_INTERVAL_MS) this.announce();
    }, delay);
  }

  private startTimers(): void {
    this.stopTimers();
    this.heartbeatTimer = setInterval(() => this.announce(), HEARTBEAT_INTERVAL_MS);
    this.sweepTimer = setInterval(() => this.sweep(), SWEEP_INTERVAL_MS);
  }

  private stopTimers(): void {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    if (this.replyTimer) clearTimeout(this.replyTimer);
    this.heartbeatTimer = null;
    this.sweepTimer = null;
    this.replyTimer = null;
  }

  private sweep(): void {
    const now = Date.now();
    for (const peer of [...this.peers.values()]) {
      if (peer.source === 'online' && !peer.channel && now - peer.lastSeen > PEER_TTL_MS) {
        this.removeRecord(peer.id);
        continue;
      }
      for (const [sid, list] of peer.pendingCandidates) {
        const fresh = list.filter((item) => now - item.at <= CANDIDATE_TTL_MS);
        if (fresh.length === 0) peer.pendingCandidates.delete(sid);
        else if (fresh.length !== list.length) peer.pendingCandidates.set(sid, fresh);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Connections

  private maybeInitiate(peer: PeerRecord): void {
    if (peer.source !== 'online' || !this.transport?.isOnline()) return;
    if (this.identity.id > peer.id) return; // the smaller id offers
    if (peer.link || peer.channel || peer.retryTimer) return;
    this.initiateLink(peer);
  }

  private initiateLink(peer: PeerRecord): void {
    this.clearRetry(peer);
    const sid = randomId(8);
    const link = this.createLink(peer, sid, true);
    peer.link = link;
    peer.linkSid = sid;
    peer.state = 'connecting';
    this.clearLinkTimer(peer);
    peer.linkTimer = setTimeout(() => {
      if (peer.link === link && !peer.channel) this.failLink(peer, link);
    }, LINK_TIMEOUT_MS);
    this.emitPeers();
    link.start().catch(() => this.failLink(peer, link));
  }

  private scheduleRetry(peer: PeerRecord): void {
    if (peer.retryTimer || peer.source !== 'online' || !this.transport?.isOnline()) return;
    const delay = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** Math.min(peer.retryAttempt, 4));
    const jittered = delay + Math.floor(Math.random() * 300);
    peer.retryAttempt += 1;
    peer.retryTimer = setTimeout(() => {
      peer.retryTimer = null;
      if (!this.peers.has(peer.id)) return;
      if (!this.transport?.isOnline()) return;
      this.maybeInitiate(peer);
    }, jittered);
  }

  private createLink(peer: PeerRecord, sid: string, initiator: boolean): PeerLink {
    const to = peer.id;
    const from = this.identity.id;
    let iceServers: RTCIceServer[];
    try {
      iceServers = this.iceServersProvider();
    } catch {
      iceServers = defaultIceServers();
    }
    return new PeerLink({ initiator, iceServers, trickle: true }, {
      onLocalDescription: (type, sdp, restart) => {
        const message: SignalMessage = restart
          ? { t: type, from, to, sid, sdp, restart: true }
          : { t: type, from, to, sid, sdp };
        void this.transport?.send(message);
      },
      onLocalCandidate: (candidate) => {
        void this.transport?.send({ t: 'ice', from, to, sid, candidate });
      },
      onChannelOpened: (channel) => {
        const link = peer.link;
        if (peer.linkSid === sid && link) this.handleChannelOpened(peer, link, channel);
      },
      onChannelClosed: (channel) => {
        const link = peer.link;
        if (peer.linkSid === sid && link) this.handleChannelClosed(peer, link, channel);
      },
      onStateChange: (state) => {
        const link = peer.link;
        if (peer.linkSid === sid && link) this.handleLinkState(peer, link, state);
      },
    });
  }

  private handleOffer(from: string, sid: string, sdp: string, restart = false): void {
    const peer = this.getOrCreatePeer(from);
    if (peer.linkSid === sid && peer.link) {
      if (restart) {
        peer.lastSeen = Date.now();
        // Renegotiation on the live link: keep the data channel and transfer
        // state intact. Duplicate deliveries safely return false.
        void peer.link.acceptRestartOffer(sdp).catch(() => {});
      }
      return;
    }
    peer.lastSeen = Date.now();
    this.teardownLink(peer);
    this.clearRetry(peer);

    const link = this.createLink(peer, sid, false);
    peer.link = link;
    peer.linkSid = sid;
    peer.state = 'connecting';
    const queued = peer.pendingCandidates.get(sid) ?? [];
    peer.pendingCandidates.delete(sid);
    this.emitPeers();

    for (const item of queued) void link.addRemoteCandidate(item.candidate);
    link.acceptOffer(sdp).catch(() => this.failLink(peer, link));
  }

  private handleAnswer(from: string, sid: string, sdp: string, restart = false): void {
    const peer = this.peers.get(from);
    if (!peer || peer.linkSid !== sid || !peer.link || !peer.link.initiator) return;
    const link = peer.link;
    if (restart) {
      // A stale/duplicate restart answer must not tear down a healthy channel.
      void link.acceptAnswer(sdp).catch(() => {});
      return;
    }
    link.acceptAnswer(sdp).catch(() => this.failLink(peer, link));
  }

  private handleIce(from: string, sid: string, candidate: RTCIceCandidateInit | null): void {
    if (!candidate) return;
    const peer = this.getOrCreatePeer(from);
    if (peer.linkSid === sid && peer.link) {
      void peer.link.addRemoteCandidate(candidate);
      return;
    }
    let list = peer.pendingCandidates.get(sid);
    if (!list) {
      list = [];
      peer.pendingCandidates.set(sid, list);
    }
    if (list.length < MAX_PENDING_CANDIDATES) list.push({ candidate, at: Date.now() });
  }

  private handleChannelOpened(peer: PeerRecord, link: PeerLink, channel: RTCDataChannel): void {
    if (peer.link !== link || peer.channel === channel) return;
    peer.channel = channel;
    peer.state = 'connected';
    peer.lastSeen = Date.now();
    peer.retryAttempt = 0;
    peer.iceRestartAttempts = 0;
    this.clearLinkTimer(peer);
    this.clearDisconnectTimer(peer);
    this.clearIceTimers(peer);
    this.clearRetry(peer);
    this.emitPeers();
    this.events.onChannelOpen(peer.id, channel);
  }

  private handleChannelClosed(peer: PeerRecord, link: PeerLink, channel: RTCDataChannel): void {
    if (peer.channel !== channel) return;
    const wasInitiator = link.initiator;
    this.teardownLink(peer);
    if (peer.source === 'offline') {
      this.removeRecord(peer.id);
      return;
    }
    peer.state = 'disconnected';
    this.emitPeers();
    if (wasInitiator) this.scheduleRetry(peer);
  }

  private handleLinkState(peer: PeerRecord, link: PeerLink, state: PeerLinkState): void {
    if (peer.link !== link) return;
    switch (state) {
      case 'connected':
        this.clearDisconnectTimer(peer);
        this.clearIceTimers(peer);
        peer.iceRestartAttempts = 0;
        return;
      case 'disconnected':
        if (this.hasActiveChannel(peer)) {
          this.beginActiveLinkRecovery(peer, link, false);
          return;
        }
        if (!peer.disconnectTimer) {
          peer.disconnectTimer = setTimeout(() => {
            peer.disconnectTimer = null;
            if (peer.link === link && !this.hasActiveChannel(peer)) this.failLink(peer, link);
          }, DISCONNECT_GRACE_MS);
        }
        return;
      case 'failed':
        if (this.hasActiveChannel(peer)) {
          this.beginActiveLinkRecovery(peer, link, true);
          return;
        }
        this.failLink(peer, link);
        return;
      default:
        return;
    }
  }

  private hasActiveChannel(peer: PeerRecord): boolean {
    return peer.channel !== null && peer.channel.readyState !== 'closed';
  }

  /**
   * An established channel lost its network path. Keep the link and channel,
   * try an ICE restart from the offering side, and only fall back to a full
   * reconnect once the recovery grace window expires.
   */
  private beginActiveLinkRecovery(peer: PeerRecord, link: PeerLink, immediate: boolean): void {
    if (peer.link !== link || !this.hasActiveChannel(peer)) return;
    if (!peer.iceRecoveryTimer) {
      peer.iceRecoveryTimer = setTimeout(() => {
        peer.iceRecoveryTimer = null;
        if (peer.link === link && this.hasActiveChannel(peer)) this.failLink(peer, link);
      }, ICE_RECOVERY_GRACE_MS);
    }
    this.scheduleIceRestart(peer, link, immediate);
  }

  private scheduleIceRestart(peer: PeerRecord, link: PeerLink, immediate: boolean): void {
    if (peer.link !== link || peer.source !== 'online' || !link.initiator) return;
    if (!this.hasActiveChannel(peer) || !this.transport?.isOnline()) return;
    if (peer.iceRestartTimer) return;
    if (peer.iceRestartAttempts >= ICE_RESTART_MAX_ATTEMPTS) return;

    const delay = immediate
      ? 0
      : peer.iceRestartAttempts === 0
        ? ICE_RESTART_DELAY_MS
        : ICE_RESTART_RETRY_MS;
    peer.iceRestartTimer = setTimeout(() => {
      peer.iceRestartTimer = null;
      if (peer.link !== link || !this.hasActiveChannel(peer) || !this.transport?.isOnline()) return;
      if (peer.iceRestartAttempts >= ICE_RESTART_MAX_ATTEMPTS) return;
      void link
        .restartIce()
        .then((started) => {
          if (peer.link !== link) return;
          if (started) peer.iceRestartAttempts += 1;
          if (link.state === 'connected' || !this.hasActiveChannel(peer)) return;
          if (peer.iceRestartAttempts < ICE_RESTART_MAX_ATTEMPTS) {
            this.scheduleIceRestart(peer, link, false);
          }
        })
        .catch(() => {
          if (peer.link !== link) return;
          if (this.hasActiveChannel(peer) && peer.iceRestartAttempts < ICE_RESTART_MAX_ATTEMPTS) {
            this.scheduleIceRestart(peer, link, false);
          }
        });
    }, delay);
  }

  private failLink(peer: PeerRecord, link: PeerLink): void {
    if (peer.link !== link) return;
    const wasInitiator = link.initiator;
    this.teardownLink(peer);
    if (peer.source === 'offline') {
      this.removeRecord(peer.id);
      return;
    }
    peer.state = 'disconnected';
    this.emitPeers();
    if (wasInitiator) this.scheduleRetry(peer);
  }

  /** Closes any link and channel for a peer, notifying listeners once. */
  private teardownLink(peer: PeerRecord): void {
    const link = peer.link;
    const channel = peer.channel;
    peer.link = null;
    peer.linkSid = null;
    peer.channel = null;
    peer.iceRestartAttempts = 0;
    this.clearLinkTimer(peer);
    this.clearDisconnectTimer(peer);
    this.clearIceTimers(peer);
    if (channel) this.events.onChannelClose(peer.id, channel);
    if (link) link.close();
  }

  private removeRecord(id: string): void {
    const peer = this.peers.get(id);
    if (!peer) return;
    this.clearRetry(peer);
    this.teardownLink(peer);
    this.peers.delete(id);
    this.emitPeers();
  }

  private getOrCreatePeer(id: string): PeerRecord {
    let peer = this.peers.get(id);
    if (!peer) {
      peer = this.createRecord(id, 'Nearby device', 'computer', 'online');
      this.peers.set(id, peer);
    }
    return peer;
  }

  private createRecord(id: string, name: string, kind: DeviceKind, source: PeerSource): PeerRecord {
    return {
      id,
      name,
      kind,
      source,
      state: 'discovered',
      lastSeen: Date.now(),
      link: null,
      linkSid: null,
      channel: null,
      pendingCandidates: new Map(),
      retryAttempt: 0,
      retryTimer: null,
      linkTimer: null,
      disconnectTimer: null,
      iceRestartTimer: null,
      iceRecoveryTimer: null,
      iceRestartAttempts: 0,
    };
  }

  private clearRetry(peer: PeerRecord): void {
    if (peer.retryTimer) clearTimeout(peer.retryTimer);
    peer.retryTimer = null;
  }

  private clearLinkTimer(peer: PeerRecord): void {
    if (peer.linkTimer) clearTimeout(peer.linkTimer);
    peer.linkTimer = null;
  }

  private clearDisconnectTimer(peer: PeerRecord): void {
    if (peer.disconnectTimer) clearTimeout(peer.disconnectTimer);
    peer.disconnectTimer = null;
  }

  private clearIceTimers(peer: PeerRecord): void {
    if (peer.iceRestartTimer) clearTimeout(peer.iceRestartTimer);
    if (peer.iceRecoveryTimer) clearTimeout(peer.iceRecoveryTimer);
    peer.iceRestartTimer = null;
    peer.iceRecoveryTimer = null;
  }

  private emitPeers(): void {
    const peers = this.getPeers();
    const signature = peers
      .map((peer) => `${peer.id}:${peer.name}:${peer.kind}:${peer.source}:${peer.state}`)
      .join('|');
    if (signature === this.lastEmittedSignature) return;
    this.lastEmittedSignature = signature;
    this.events.onPeersChanged(peers);
  }
}
