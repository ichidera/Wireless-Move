import { afterEach, describe, expect, it, vi } from 'vitest';
import { PeerLink, type PeerLinkCallbacks } from '../../../src/webrtc/peer-link';

class FakePeerConnection {
  static latest: FakePeerConnection | null = null;

  signalingState: RTCSignalingState = 'stable';
  connectionState: RTCPeerConnectionState = 'new';
  iceGatheringState: RTCIceGatheringState = 'new';
  localDescription: RTCSessionDescriptionInit | null = null;
  readonly remoteDescriptions: RTCSessionDescriptionInit[] = [];
  offerGate: { promise: Promise<void> } | null = null;

  onicecandidate: ((event: RTCPeerConnectionIceEvent) => void) | null = null;
  ondatachannel: ((event: RTCDataChannelEvent) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;

  offerCalls = 0;
  answerCalls = 0;
  closed = false;

  constructor(_config?: RTCConfiguration) {
    FakePeerConnection.latest = this;
  }

  async createOffer(options?: RTCOfferOptions): Promise<RTCSessionDescriptionInit> {
    this.offerCalls += 1;
    if (this.offerGate && options?.iceRestart) await this.offerGate.promise;
    // The gate simulates a slow browser offer so overlap can be tested.
    return {
      type: 'offer',
      sdp: `${options?.iceRestart ? 'restart' : 'initial'}-${this.offerCalls}`,
    };
  }

  async createAnswer(): Promise<RTCSessionDescriptionInit> {
    this.answerCalls += 1;
    return { type: 'answer', sdp: `answer-${this.answerCalls}` };
  }

  async setLocalDescription(description: RTCSessionDescriptionInit): Promise<void> {
    this.localDescription = description;
    if (description.type === 'offer') this.signalingState = 'have-local-offer';
    else this.signalingState = 'stable';
  }

  async setRemoteDescription(description: RTCSessionDescriptionInit): Promise<void> {
    this.remoteDescriptions.push(description);
    if (description.type === 'offer') this.signalingState = 'have-remote-offer';
    else this.signalingState = 'stable';
  }

  async addIceCandidate(_candidate: RTCIceCandidateInit): Promise<void> {}

  addEventListener(): void {}

  removeEventListener(): void {}

  close(): void {
    this.closed = true;
    this.connectionState = 'closed';
  }
}

function latestPc(): FakePeerConnection {
  if (!FakePeerConnection.latest) throw new Error('No peer connection was created');
  return FakePeerConnection.latest;
}

describe('PeerLink ICE restart negotiation', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('emits one restart offer at a time and refuses overlap', async () => {
    vi.stubGlobal('RTCPeerConnection', FakePeerConnection);
    let releaseGate: (() => void) | null = null;
    const gate = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });
    const callbackDescriptions: Array<{ type: string; restart?: boolean; sdp: string }> = [];
    const callbacks: PeerLinkCallbacks = {
      onLocalDescription: (type, sdp, restart) => callbackDescriptions.push({ type, sdp, restart }),
    };

    const link = new PeerLink({ initiator: true }, callbacks);
    const pc = latestPc();
    pc.offerGate = { promise: gate };

    const first = link.restartIce();
    await expect(link.restartIce()).resolves.toBe(false);
    expect(pc.offerCalls).toBe(1);

    releaseGate!();
    await expect(first).resolves.toBe(true);
    expect(callbackDescriptions).toEqual([{ type: 'offer', sdp: 'restart-1', restart: true }]);
    // Once an offer is outstanding, another restart waits for the answer.
    await expect(link.restartIce()).resolves.toBe(false);
    expect(pc.signalingState).toBe('have-local-offer');
  });

  it('accepts a restart offer once, keeping the same connection and channel', async () => {
    vi.stubGlobal('RTCPeerConnection', FakePeerConnection);
    const callbackDescriptions: Array<{ type: string; restart?: boolean; sdp: string }> = [];
    const link = new PeerLink(
      { initiator: false },
      { onLocalDescription: (type, sdp, restart) => callbackDescriptions.push({ type, sdp, restart }) },
    );
    const pc = latestPc();

    const first = link.acceptRestartOffer('restart-offer-1');
    // A duplicate delivered before the first negotiation finishes is ignored.
    await expect(link.acceptRestartOffer('restart-offer-1')).resolves.toBe(false);
    await expect(first).resolves.toBe(true);
    // A duplicate delivered after completion is also ignored.
    await expect(link.acceptRestartOffer('restart-offer-1')).resolves.toBe(false);
    expect(pc.remoteDescriptions).toHaveLength(1);
    expect(callbackDescriptions).toEqual([{ type: 'answer', sdp: 'answer-1', restart: true }]);

    // A genuinely new restart offer is accepted on the same link.
    await expect(link.acceptRestartOffer('restart-offer-2')).resolves.toBe(true);
    expect(pc.remoteDescriptions).toHaveLength(2);
    expect(pc.closed).toBe(false);
  });
});
