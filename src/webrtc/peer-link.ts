export const DATA_CHANNEL_LABEL = 'wireless-move';
const ICE_GATHERING_TIMEOUT_MS = 3_000;

export type PeerLinkState = RTCPeerConnectionState;

export interface PeerLinkOptions {
  /** The initiating side creates the data channel and the offer. */
  initiator: boolean;
  iceServers?: RTCIceServer[];
  /**
   * When true (default) ICE candidates are emitted as they are found for
   * trickle signaling. When false the caller reads them from `localSdp` after
   * gathering finishes (used for offline pairing codes).
   */
  trickle?: boolean;
}

export interface PeerLinkCallbacks {
  onLocalDescription?: (type: 'offer' | 'answer', sdp: string, restart?: boolean) => void;
  onLocalCandidate?: (candidate: RTCIceCandidateInit | null) => void;
  onChannelOpened?: (channel: RTCDataChannel) => void;
  onChannelClosed?: (channel: RTCDataChannel) => void;
  onStateChange?: (state: PeerLinkState) => void;
}

/**
 * One RTCPeerConnection carrying a single ordered, reliable data channel.
 * All WebRTC details stay here so the mesh and offline pairing code can share
 * the same transport implementation.
 */
export class PeerLink {
  readonly initiator: boolean;

  private readonly pc: RTCPeerConnection;
  private readonly trickle: boolean;
  private readonly callbacks: PeerLinkCallbacks;
  private dc: RTCDataChannel | null = null;
  private remoteDescriptionSet = false;
  private readonly pendingCandidates: RTCIceCandidateInit[] = [];
  private closed = false;
  private lastState: PeerLinkState = 'new';
  /** Guards against overlapping ICE restarts (for example duplicate signaling copies). */
  private restartNegotiationActive = false;
  private lastRestartOfferSdp: string | null = null;

  constructor(options: PeerLinkOptions, callbacks: PeerLinkCallbacks = {}) {
    this.initiator = options.initiator;
    this.trickle = options.trickle ?? true;
    this.callbacks = callbacks;

    this.pc = new RTCPeerConnection({ iceServers: options.iceServers ?? [] });
    this.pc.onicecandidate = (event) => {
      if (!this.trickle || this.closed) return;
      this.callbacks.onLocalCandidate?.(event.candidate ? event.candidate.toJSON() : null);
    };
    this.pc.ondatachannel = (event) => {
      if (!this.closed) this.bindChannel(event.channel);
    };
    this.pc.onconnectionstatechange = () => this.emitState();
  }

  get channel(): RTCDataChannel | null {
    return this.dc;
  }

  get localSdp(): string {
    return this.pc.localDescription?.sdp ?? '';
  }

  get state(): PeerLinkState {
    return this.pc.connectionState;
  }

  get isClosed(): boolean {
    return this.closed;
  }

  /** Initiator: opens the data channel, creates and applies the offer. */
  async start(): Promise<void> {
    if (!this.initiator) throw new Error('Only the initiating link can start an offer');
    if (this.closed) throw new Error('Link is closed');
    if (this.dc) throw new Error('Link already started');

    this.bindChannel(this.pc.createDataChannel(DATA_CHANNEL_LABEL, { ordered: true }));
    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    this.callbacks.onLocalDescription?.('offer', this.pc.localDescription?.sdp ?? offer.sdp ?? '');
  }

  /** Responder: applies the remote offer and produces the answer. */
  async acceptOffer(sdp: string): Promise<void> {
    await this.applyRemote('offer', sdp);
    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);
    this.callbacks.onLocalDescription?.('answer', this.pc.localDescription?.sdp ?? answer.sdp ?? '');
  }

  async acceptAnswer(sdp: string): Promise<void> {
    await this.applyRemote('answer', sdp);
  }

  /**
   * Initiator: renegotiates ICE candidates on the existing peer connection so
   * an open data channel can survive a temporary network path change. Returns
   * false when a previous negotiation is still in flight.
   */
  async restartIce(): Promise<boolean> {
    if (this.closed) throw new Error('Link is closed');
    if (!this.initiator) throw new Error('Only the initiating link can restart ICE');
    if (this.restartNegotiationActive || this.pc.signalingState !== 'stable') return false;
    this.restartNegotiationActive = true;
    try {
      const offer = await this.pc.createOffer({ iceRestart: true });
      if (this.closed) return false;
      await this.pc.setLocalDescription(offer);
      this.callbacks.onLocalDescription?.('offer', this.pc.localDescription?.sdp ?? offer.sdp ?? '', true);
      return true;
    } finally {
      this.restartNegotiationActive = false;
    }
  }

  /** Responder: accepts an ICE restart offer without replacing the data channel. */
  async acceptRestartOffer(sdp: string): Promise<boolean> {
    if (this.closed) throw new Error('Link is closed');
    if (
      this.restartNegotiationActive ||
      this.pc.signalingState !== 'stable' ||
      sdp === this.lastRestartOfferSdp
    ) {
      return false;
    }
    this.restartNegotiationActive = true;
    try {
      await this.applyRemote('offer', sdp);
      if (this.closed) return false;
      this.lastRestartOfferSdp = sdp;
      const answer = await this.pc.createAnswer();
      await this.pc.setLocalDescription(answer);
      this.callbacks.onLocalDescription?.('answer', this.pc.localDescription?.sdp ?? answer.sdp ?? '', true);
      return true;
    } finally {
      this.restartNegotiationActive = false;
    }
  }

  async addRemoteCandidate(candidate: RTCIceCandidateInit): Promise<void> {
    if (this.closed) return;
    if (!this.remoteDescriptionSet) {
      this.pendingCandidates.push(candidate);
      return;
    }
    try {
      await this.pc.addIceCandidate(candidate);
    } catch {
      // Candidates can arrive late or twice when several brokers deliver
      // signaling; a rejected candidate is not fatal.
    }
  }

  /** Resolves once ICE gathering is done (or the timeout passes). */
  async waitForIceGathering(timeoutMs = ICE_GATHERING_TIMEOUT_MS): Promise<void> {
    if (this.pc.iceGatheringState === 'complete') return;
    await new Promise<void>((resolve) => {
      const finish = () => {
        this.pc.removeEventListener('icegatheringstatechange', check);
        clearTimeout(timer);
        resolve();
      };
      const check = () => {
        if (this.pc.iceGatheringState === 'complete') finish();
      };
      const timer = setTimeout(finish, timeoutMs);
      this.pc.addEventListener('icegatheringstatechange', check);
    });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.pc.onicecandidate = null;
    this.pc.ondatachannel = null;
    this.pc.onconnectionstatechange = null;

    const dc = this.dc;
    this.dc = null;
    if (dc) {
      dc.onopen = null;
      dc.onclose = null;
      try {
        dc.close();
      } catch {
        // Already closed.
      }
    }
    try {
      this.pc.close();
    } catch {
      // Already closed.
    }
    if (this.lastState !== 'closed') {
      this.lastState = 'closed';
      this.callbacks.onStateChange?.('closed');
    }
  }

  private async applyRemote(type: 'offer' | 'answer', sdp: string): Promise<void> {
    if (this.closed) throw new Error('Link is closed');
    await this.pc.setRemoteDescription({ type, sdp });
    this.remoteDescriptionSet = true;
    const queued = this.pendingCandidates.splice(0);
    for (const candidate of queued) await this.addRemoteCandidate(candidate);
  }

  private bindChannel(channel: RTCDataChannel): void {
    this.dc = channel;
    channel.binaryType = 'arraybuffer';
    // A responder can receive the channel already open AND still get a queued
    // `open` event, so notify listeners exactly once per channel.
    let opened = false;
    const notifyOpen = (channel: RTCDataChannel) => {
      if (opened || this.closed || this.dc !== channel) return;
      opened = true;
      this.callbacks.onChannelOpened?.(channel);
    };
    channel.onopen = () => {
      if (!this.closed) notifyOpen(channel);
    };
    channel.onclose = () => {
      if (!this.closed) this.callbacks.onChannelClosed?.(channel);
    };
    if (channel.readyState === 'open') notifyOpen(channel);
  }

  private emitState(): void {
    if (this.closed) return;
    const next = this.pc.connectionState;
    if (next === this.lastState) return;
    this.lastState = next;
    this.callbacks.onStateChange?.(next);
  }
}
