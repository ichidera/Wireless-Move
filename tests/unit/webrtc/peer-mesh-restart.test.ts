import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SignalMessage } from '../../../src/signaling/protocol';
import {
  ICE_RECOVERY_GRACE_MS,
  ICE_RESTART_DELAY_MS,
  ICE_RESTART_MAX_ATTEMPTS,
  ICE_RESTART_RETRY_MS,
  PEER_TTL_MS,
  type PeerSnapshot,
  type SignalSender,
} from '../../../src/webrtc/peer-mesh';

const mocks = vi.hoisted(() => {
  class FakePeerLink {
    readonly initiator: boolean;
    readonly callbacks: {
      onLocalDescription?: (type: 'offer' | 'answer', sdp: string, restart?: boolean) => void;
      onLocalCandidate?: (candidate: RTCIceCandidateInit | null) => void;
      onChannelOpened?: (channel: RTCDataChannel) => void;
      onChannelClosed?: (channel: RTCDataChannel) => void;
      onStateChange?: (state: RTCPeerConnectionState) => void;
    };
    state: RTCPeerConnectionState = 'new';
    channel: RTCDataChannel | null = null;
    restartCalls = 0;
    acceptRestartCalls = 0;
    closed = false;
    readonly restartOffers: string[] = [];
    readonly acceptedOffers: string[] = [];

    constructor(
      options: { initiator: boolean },
      callbacks: FakePeerLink['callbacks'] = {},
    ) {
      this.initiator = options.initiator;
      this.callbacks = callbacks;
      mocks.instances.push(this);
    }

    start(): Promise<void> {
      return Promise.resolve();
    }

    acceptOffer(sdp: string): Promise<void> {
      this.acceptedOffers.push(sdp);
      return Promise.resolve();
    }

    acceptAnswer(_sdp: string): Promise<void> {
      return Promise.resolve();
    }

    restartIce(): Promise<boolean> {
      this.restartCalls += 1;
      this.restartOffers.push(`restart-${this.restartCalls}`);
      return Promise.resolve(true);
    }

    acceptRestartOffer(_sdp: string): Promise<boolean> {
      this.acceptRestartCalls += 1;
      return Promise.resolve(this.channel !== null);
    }

    addRemoteCandidate(_candidate: RTCIceCandidateInit): Promise<void> {
      return Promise.resolve();
    }

    close(): void {
      this.closed = true;
    }

    open(channel: RTCDataChannel): void {
      this.channel = channel;
      this.callbacks.onChannelOpened?.(channel);
    }

    setState(state: RTCPeerConnectionState): void {
      this.state = state;
      this.callbacks.onStateChange?.(state);
    }
  }

  return {
    FakePeerLink,
    instances: [] as FakePeerLink[],
  };
});

vi.mock('../../../src/webrtc/peer-link', () => ({ PeerLink: mocks.FakePeerLink }));

import { PeerMesh } from '../../../src/webrtc/peer-mesh';

function fakeChannel(): RTCDataChannel {
  return {
    readyState: 'open',
    close(this: { readyState: RTCDataChannelState }) {
      this.readyState = 'closed';
    },
  } as unknown as RTCDataChannel;
}

function makeTransport(): SignalSender & { send: ReturnType<typeof vi.fn> } {
  return {
    send: vi.fn(async (_message: SignalMessage) => true),
    isOnline: () => true,
  };
}

function createMesh(
  id: string,
  events?: Partial<{
    onPeersChanged: (peers: PeerSnapshot[]) => void;
    onChannelOpen: (peerId: string, channel: RTCDataChannel) => void;
    onChannelClose: (peerId: string, channel: RTCDataChannel) => void;
  }>,
): PeerMesh {
  return new PeerMesh({
    identity: { id, name: 'Desk', kind: 'computer' },
    events: {
      onPeersChanged: events?.onPeersChanged ?? (() => {}),
      onChannelOpen: events?.onChannelOpen ?? (() => {}),
      onChannelClose: events?.onChannelClose ?? (() => {}),
    },
  });
}

describe('PeerMesh active-link ICE recovery', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mocks.instances.length = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('restarts ICE on an active initiator link and keeps its channel open', async () => {
    const mesh = createMesh('a');
    mesh.attachTransport(makeTransport());
    mesh.handleMessage({ t: 'hello', from: 'b', name: 'Phone', kind: 'phone' });
    const link = mocks.instances[0];
    expect(link?.initiator).toBe(true);

    const channel = fakeChannel();
    link!.open(channel);
    link!.setState('connected');
    link!.setState('disconnected');
    expect(link!.restartCalls).toBe(0);

    await vi.advanceTimersByTimeAsync(ICE_RESTART_DELAY_MS);
    expect(link!.restartCalls).toBe(1);

    link!.setState('connected');
    await vi.advanceTimersByTimeAsync(ICE_RECOVERY_GRACE_MS);
    // Recovery stops after the link returns, and the data channel was never replaced.
    expect(link!.restartCalls).toBe(1);
    expect(link!.channel).toBe(channel);
    expect(channel.readyState).toBe('open');
    expect(mesh.getPeers().find((peer) => peer.id === 'b')?.state).toBe('connected');
    mesh.shutdown();
  });

  it('retries three times, then falls back to a full reconnect after the grace window', async () => {
    const peerStates: PeerSnapshot[] = [];
    const mesh = createMesh('a', {
      onPeersChanged: (peers) => peerStates.push(...peers.filter((peer) => peer.id === 'b')),
    });
    mesh.attachTransport(makeTransport());
    mesh.handleMessage({ t: 'hello', from: 'b', name: 'Phone', kind: 'phone' });
    const link = mocks.instances[0]!;
    link.open(fakeChannel());
    link.setState('connected');
    link.setState('failed');

    const restartSpacing = ICE_RESTART_DELAY_MS + 2 * ICE_RESTART_RETRY_MS;
    await vi.advanceTimersByTimeAsync(ICE_RESTART_DELAY_MS);
    expect(link.restartCalls).toBe(1);
    await vi.advanceTimersByTimeAsync(ICE_RESTART_RETRY_MS);
    expect(link.restartCalls).toBe(2);
    await vi.advanceTimersByTimeAsync(ICE_RESTART_RETRY_MS);
    expect(link.restartCalls).toBe(3);
    // The attempt budget is exhausted before the grace timer expires.
    await vi.advanceTimersByTimeAsync(ICE_RECOVERY_GRACE_MS - restartSpacing - 1);
    expect(link.restartCalls).toBe(ICE_RESTART_MAX_ATTEMPTS);
    expect(link.closed).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    expect(link.closed).toBe(true);
    expect(peerStates.at(-1)?.state).toBe('disconnected');
    mesh.shutdown();
  });

  it('lets a responder accept restart offers on the live channel without creating a new link', async () => {
    const closedChannels: RTCDataChannel[] = [];
    const mesh = createMesh('z', {
      onChannelClose: (_peerId, channel) => closedChannels.push(channel),
    });
    mesh.attachTransport(makeTransport());
    mesh.handleMessage({ t: 'hello', from: 'a', name: 'Desk', kind: 'computer' });
    mesh.handleMessage({ t: 'offer', from: 'a', to: 'z', sid: 'sid-1', sdp: 'initial-offer' });
    const link = mocks.instances[0];
    expect(link?.initiator).toBe(false);
    const channel = fakeChannel();
    link!.open(channel);

    mesh.handleMessage({
      t: 'offer',
      from: 'a',
      to: 'z',
      sid: 'sid-1',
      sdp: 'restart-offer',
      restart: true,
    });
    expect(mocks.instances).toHaveLength(1);
    expect(link!.acceptRestartCalls).toBe(1);
    expect(link!.channel).toBe(channel);
    expect(link!.closed).toBe(false);
    expect(closedChannels).toHaveLength(0);
    expect(mesh.getPeers().find((peer) => peer.id === 'a')?.state).toBe('connected');
    mesh.shutdown();
  });

  it('keeps TTL cleanup below the recovery window so a recovering peer is not expired early', () => {
    expect(PEER_TTL_MS).toBeGreaterThan(ICE_RECOVERY_GRACE_MS);
  });
});
