import { sanitizeDeviceName } from '../core/device';
import { formatCount } from '../core/format';
import {
  generateRoomCode,
  normalizeRoomCode,
  randomId,
  readRoomLocationFromHash,
} from '../core/ids';
import {
  generateShortCode,
  looksLikeShortCode,
  normalizeShortCode,
  SHORT_CODE_TTL_MS,
} from '../core/short-code';
import { canShareFiles, saveFiles, shareFiles, type SaveableFile } from '../features/file-save';
import {
  isBeforeInstallPromptEvent,
  registerServiceWorker,
  type BeforeInstallPromptEvent,
} from '../features/pwa';
import { WakeLockKeeper } from '../features/wake-lock';
import { OfflinePairingService } from '../offline/pairing';
import {
  deriveRoomId,
  deriveRoomKey,
  nearbySecret,
  roomSecret,
  shortCodeSecret,
} from '../signaling/crypto';
import {
  buildIceServers,
  buildStunServers,
  normalizeIcePrefs,
  resolveIceSettings,
  type IcePrefs,
} from '../signaling/ice';
import { probePublicIPv4, type PublicIpv4Probe } from '../signaling/nearby';
import { RoomTransport } from '../signaling/signal-transport';
import { AppPersistence } from '../storage/app-store';
import {
  isFinalTransferStatus,
  TransferManager,
  type TransferBatchView,
} from '../transfer/transfer-manager';
import {
  authenticateChannel,
  type AuthenticatedChannelPeer,
} from '../trust/channel-auth';
import {
  identityFingerprint,
  type DeviceIdentity,
} from '../trust/identity';
import {
  createTrustedDeviceRecord,
  touchTrustedDeviceRecord,
  trustStateFor,
} from '../trust/trust';
import { PeerMesh, type PeerIdentity, type PeerSnapshot } from '../webrtc/peer-mesh';
import { LIMITS, resolveSignalBrokers, STORAGE_KEYS } from './config';
import { savePrefs, type Prefs } from './prefs';
import {
  store,
  type ModalKind,
  type PeerView,
  type RoomView,
  type ToastView,
} from './store';
import { applyThemeToDocument, isThemePref } from './themes';

const STUN_TIMEOUT_MS = 4_500;
const TOAST_TTL_MS = 4_200;
const MAX_VISIBLE_TOASTS = 3;
const DEFAULT_TITLE = 'Wireless Move — send files across the room';
const INCOMING_TITLE = '● Files waiting — Wireless Move';
const SHORT_JOIN_MAX_ATTEMPTS = 5;
const SHORT_JOIN_WINDOW_MS = 60_000;

interface RoomParams {
  secret: string;
  mode: 'nearby' | 'code';
  code: string | null;
  notice: string | null;
  short: boolean;
  expiresAt: number | null;
  generation: number;
}

interface PeerSession {
  channel: RTCDataChannel;
  auth: AuthenticatedChannelPeer | null;
  attached: boolean;
}

/**
 * Owns every long-lived service (signaling, peer mesh, transfers, wake lock,
 * offline pairing) and translates their events into app state.
 */
export class AppController {
  private readonly identity: PeerIdentity;
  private prefs: Prefs;
  private readonly mesh: PeerMesh;
  private readonly transfers: TransferManager;
  private readonly pairing: OfflinePairingService;
  private readonly wakeKeeper: WakeLockKeeper;
  private transport: RoomTransport | null = null;
  private pendingProbe: PublicIpv4Probe | null = null;
  private roomGeneration = 0;
  private started = false;
  private colorSchemeQuery: MediaQueryList | null = null;
  private readonly toastTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private installPromptEvent: BeforeInstallPromptEvent | null = null;
  private persistence: AppPersistence | null = null;
  private deviceIdentity: DeviceIdentity | null = null;
  private readonly peerSessions = new Map<string, PeerSession>();
  /** Last verified identity per peer so failures while disconnecting keep metadata. */
  private readonly authenticatedPeers = new Map<string, AuthenticatedChannelPeer>();
  private readonly recordedHistory = new Set<string>();
  private shortExpiryTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly shortJoinAttempts: number[] = [];

  constructor() {
    const initial = store.getState();
    this.identity = { ...initial.identity };
    this.prefs = { ...initial.prefs, ice: { ...initial.prefs.ice } };

    this.mesh = new PeerMesh({
      identity: this.identity,
      iceServers: () => buildIceServers(this.resolvedIce()),
      events: {
        onPeersChanged: (peers) => this.handlePeersChanged(peers),
        onChannelOpen: (peerId, channel) => this.handleChannelOpen(peerId, channel),
        onChannelClose: (peerId, channel) => this.handleChannelClose(peerId, channel),
      },
    });

    this.transfers = new TransferManager({
      autoAccept: () => !this.prefs.askBeforeReceiving,
      onChange: (batches) => this.handleTransfersChanged(batches),
      onBatchReceived: (batch) => this.handleBatchReceived(batch),
    });

    this.pairing = new OfflinePairingService({
      identity: () => this.meshIdentity(),
      mesh: this.mesh,
    });

    this.wakeKeeper = new WakeLockKeeper((active) => {
      store.setState({ wakeLock: { ...store.getState().wakeLock, active } });
    });
  }

  // ---------------------------------------------------------------------------
  // Lifecycle

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;

    this.applyTheme();
    this.watchColorScheme();
    window.addEventListener('hashchange', this.handleHashChange);
    window.addEventListener('pagehide', this.handlePageHide);
    window.addEventListener('beforeinstallprompt', this.handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', this.handleAppInstalled);
    registerServiceWorker();
    this.wakeKeeper.attach(this.prefs.keepAwake);

    await this.initializeStorage();
    await this.enterRoomFromLocation();
    store.setState({ booted: true });
  }

  private async initializeStorage(): Promise<void> {
    try {
      const persistence = await AppPersistence.open();
      this.persistence = persistence;
      this.deviceIdentity = await persistence.loadOrCreateIdentity();
      const identity = this.deviceIdentity;
      const history = persistence.getHistory();
      for (const entry of history) this.recordedHistory.add(entry.id);
      store.setState({
        persistentIdentity: {
          identityId: identity.identityId,
          fingerprint: identity.fingerprint || identityFingerprint(identity.identityId),
        },
        trustedDevices: persistence.getTrustedDevices(),
        history,
      });
    } catch {
      // Without WebCrypto/IndexedDB the app still transfers, but identity
      // verification and persistent trust are unavailable.
      this.persistence = null;
      this.deviceIdentity = null;
    }
  }

  private resolvedIce() {
    return resolveIceSettings(this.prefs.ice);
  }

  private meshIdentity(): PeerIdentity {
    return { id: this.identity.id, name: this.identity.name, kind: this.identity.kind };
  }

  private readonly handleHashChange = (): void => {
    const location = readRoomLocationFromHash(window.location.hash);
    const room = store.getState().room;
    if (location) {
      const same = room.mode === 'code' && room.code === location.code && room.short === (location.kind === 'short');
      if (same) return;
      if (location.kind === 'short') void this.joinShortCodeRoom(location.code);
      else void this.joinCodeRoom(location.code);
    } else if (room.mode !== 'nearby') {
      void this.joinNearbyRoom();
    }
  };

  private readonly handlePageHide = (event: PageTransitionEvent): void => {
    // A persisted page lives on in the back-forward cache and can be restored.
    if (!event.persisted) this.mesh.shutdown();
  };

  private readonly handleColorSchemeChange = (): void => {
    if (this.prefs.theme === 'auto') this.applyTheme();
  };

  private applyTheme(): void {
    const resolvedTheme = applyThemeToDocument(this.prefs.theme);
    store.setState({ resolvedTheme });
  }

  private watchColorScheme(): void {
    if (typeof window.matchMedia !== 'function') return;
    this.colorSchemeQuery = window.matchMedia('(prefers-color-scheme: dark)');
    this.colorSchemeQuery.addEventListener?.('change', this.handleColorSchemeChange);
  }

  private readonly handleBeforeInstallPrompt = (event: Event): void => {
    if (!isBeforeInstallPromptEvent(event)) return;
    event.preventDefault();
    this.installPromptEvent = event;
    store.setState({ installPromptAvailable: true });
  };

  private readonly handleAppInstalled = (): void => {
    this.installPromptEvent = null;
    store.setState({ installPromptAvailable: false });
    this.toast('Installed. Wireless Move now opens like any other app.', 'success');
  };

  // ---------------------------------------------------------------------------
  // Rooms

  private async enterRoomFromLocation(): Promise<void> {
    const location = readRoomLocationFromHash(window.location.hash);
    if (location?.kind === 'short') {
      await this.enterShortCodeRoom(location.code, {
        expiresAt: this.storedShortExpiry(location.code),
        enforceRateLimit: false,
      });
    } else if (location?.kind === 'room') {
      await this.enterCodeRoom(location.code);
    } else {
      await this.joinNearbyRoom();
    }
  }

  async joinNearbyRoom(): Promise<void> {
    const generation = ++this.roomGeneration;
    this.cancelPendingProbe();
    await this.leaveCurrentRoom();
    if (generation !== this.roomGeneration) return;

    store.setState({
      room: { mode: 'nearby', code: null, status: 'connecting', notice: null, short: false, expiresAt: null },
      signaling: { online: false, connected: 0, connecting: 0, total: 0 },
    });

    const probe = probePublicIPv4(STUN_TIMEOUT_MS, buildStunServers(this.resolvedIce()));
    this.pendingProbe = probe;
    const ip = await probe.promise;
    if (this.pendingProbe === probe) this.pendingProbe = null;
    if (generation !== this.roomGeneration) return;

    if (ip) {
      await this.connectRoom({
        secret: nearbySecret(ip),
        mode: 'nearby',
        code: null,
        notice: null,
        short: false,
        expiresAt: null,
        generation,
      });
      return;
    }

    // STUN failed (offline, blocked, or IPv6-only): open a private room so the
    // device still has something shareable instead of sitting there alone.
    const code = generateRoomCode();
    this.setHashRoom(code);
    const notice =
      "We couldn't tell which network you're on, so this device opened a private room. Share the code with your other device — or pair without internet.";
    if (generation !== this.roomGeneration) return;
    await this.connectRoom({
      secret: roomSecret(code),
      mode: 'code',
      code,
      notice,
      short: false,
      expiresAt: null,
      generation,
    });
  }

  async joinCodeRoom(input: string): Promise<boolean> {
    const trimmed = input.trim();
    // Numeric input is always treated as a quick-pairing code so a six-digit
    // PIN is never mistaken for an all-digit private room.
    if (looksLikeShortCode(trimmed)) {
      const short = normalizeShortCode(trimmed);
      if (!short) {
        this.toast("That pairing code doesn't look right. Six-digit codes are six numbers.", 'error');
        return false;
      }
      return this.joinShortCodeRoom(short);
    }
    const code = normalizeRoomCode(trimmed);
    if (!code) {
      this.toast("That code doesn't look right. Room codes are 6 letters and numbers.", 'error');
      return false;
    }
    this.setHashRoom(code);
    await this.enterCodeRoom(code);
    return true;
  }

  private async enterCodeRoom(code: string): Promise<void> {
    const generation = ++this.roomGeneration;
    this.cancelPendingProbe();
    await this.leaveCurrentRoom();
    if (generation !== this.roomGeneration) return;
    await this.connectRoom({
      secret: roomSecret(code),
      mode: 'code',
      code,
      notice: null,
      short: false,
      expiresAt: null,
      generation,
    });
  }

  async createPrivateRoom(): Promise<void> {
    const code = generateRoomCode();
    this.setHashRoom(code);
    await this.enterCodeRoom(code);
  }

  /** Creates a six-digit temporary room that expires after ten minutes on this device. */
  async createTemporaryRoom(): Promise<void> {
    const code = generateShortCode();
    const expiresAt = Date.now() + SHORT_CODE_TTL_MS;
    this.rememberShortExpiry(code, expiresAt);
    this.setHashPair(code);
    await this.enterShortCodeRoom(code, { expiresAt, enforceRateLimit: false });
  }

  private rememberShortExpiry(code: string, expiresAt: number): void {
    try {
      sessionStorage.setItem(STORAGE_KEYS.shortRoom, JSON.stringify({ code, expiresAt }));
    } catch {
      // Session storage can be blocked; the timer still works for this load.
    }
  }

  private storedShortExpiry(code: string): number | null {
    try {
      const raw = sessionStorage.getItem(STORAGE_KEYS.shortRoom);
      if (!raw) return null;
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed !== 'object' || parsed === null) return null;
      const record = parsed as { code?: unknown; expiresAt?: unknown };
      if (record.code === code && typeof record.expiresAt === 'number' && Number.isFinite(record.expiresAt)) {
        return record.expiresAt;
      }
    } catch {
      // Ignore unreadable or blocked storage.
    }
    return null;
  }

  private forgetStoredShortExpiry(code: string): void {
    try {
      const raw = sessionStorage.getItem(STORAGE_KEYS.shortRoom);
      if (!raw) return;
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed === 'object' && parsed !== null && (parsed as { code?: unknown }).code === code) {
        sessionStorage.removeItem(STORAGE_KEYS.shortRoom);
      }
    } catch {
      // Ignore unreadable or blocked storage.
    }
  }

  private allowShortCodeAttempt(now = Date.now()): boolean {
    while (this.shortJoinAttempts.length > 0 && now - (this.shortJoinAttempts[0] ?? 0) > SHORT_JOIN_WINDOW_MS) {
      this.shortJoinAttempts.shift();
    }
    if (this.shortJoinAttempts.length >= SHORT_JOIN_MAX_ATTEMPTS) return false;
    this.shortJoinAttempts.push(now);
    return true;
  }

  private async joinShortCodeRoom(code: string, enforceRateLimit = true): Promise<boolean> {
    if (enforceRateLimit && !this.allowShortCodeAttempt()) {
      this.toast('Too many pairing attempts. Wait a minute and try again.', 'error');
      return false;
    }
    this.forgetStoredShortExpiry(code);
    this.setHashPair(code);
    await this.enterShortCodeRoom(code, { expiresAt: null, enforceRateLimit: false });
    this.toast(`Joined temporary room ${code}.`, 'success');
    return true;
  }

  private async enterShortCodeRoom(
    code: string,
    options: { expiresAt: number | null; enforceRateLimit: boolean },
  ): Promise<void> {
    if (options.enforceRateLimit && !this.allowShortCodeAttempt()) {
      this.toast('Too many pairing attempts. Wait a minute and try again.', 'error');
      return;
    }
    const generation = ++this.roomGeneration;
    this.cancelPendingProbe();
    await this.leaveCurrentRoom();
    if (generation !== this.roomGeneration) return;
    await this.connectRoom({
      secret: shortCodeSecret(code),
      mode: 'code',
      code,
      notice: null,
      short: true,
      expiresAt: options.expiresAt,
      generation,
    });
    if (generation !== this.roomGeneration || options.expiresAt === null) return;
    this.shortExpiryTimer = setTimeout(() => {
      this.shortExpiryTimer = null;
      if (generation !== this.roomGeneration) return;
      const room = store.getState().room;
      if (!room.short || room.code !== code) return;
      this.forgetStoredShortExpiry(code);
      this.toast('Pairing code expired. Opened Nearby instead.', 'info');
      this.clearHash();
      void this.joinNearbyRoom();
    }, Math.max(0, options.expiresAt - Date.now()));
  }

  async goNearby(): Promise<void> {
    this.clearHash();
    await this.joinNearbyRoom();
  }

  private clearShortExpiryTimer(): void {
    if (this.shortExpiryTimer) clearTimeout(this.shortExpiryTimer);
    this.shortExpiryTimer = null;
  }

  private async leaveCurrentRoom(): Promise<void> {
    this.clearShortExpiryTimer();
    const transport = this.transport;
    this.transport = null;
    await this.mesh.detachTransport();
    transport?.stop();
  }

  private async connectRoom(params: RoomParams): Promise<void> {
    if (params.generation !== this.roomGeneration) return;

    const { secret, generation } = params;
    const roomId = await deriveRoomId(secret);
    const key = await deriveRoomKey(secret);
    if (generation !== this.roomGeneration) return;

    let lastConnected = 0;
    const transport = new RoomTransport({
      brokers: resolveSignalBrokers(),
      roomId,
      key,
      clientId: `wm-${this.identity.id}`,
      onMessage: (message) => this.mesh.handleMessage(message),
      onStatus: (status) => {
        if (this.transport !== transport) return;
        const room = store.getState().room;
        const nextStatus: RoomView['status'] = status.online
          ? 'online'
          : status.connecting > 0
            ? 'connecting'
            : 'offline';
        store.setState({
          signaling: {
            online: status.online,
            connected: status.connected,
            connecting: status.connecting,
            total: status.total,
          },
          room: { ...room, status: nextStatus },
        });
        if (status.connected > lastConnected) {
          lastConnected = status.connected;
          this.mesh.notifyTransportOnline();
        } else {
          lastConnected = status.connected;
        }
      },
    });

    this.transport = transport;
    store.setState({
      room: {
        mode: params.mode,
        code: params.code,
        status: 'connecting',
        notice: params.notice,
        short: params.short,
        expiresAt: params.expiresAt,
      },
      signaling: {
        online: false,
        connected: 0,
        connecting: 0,
        total: 0,
      },
    });
    this.mesh.attachTransport({
      send: (message) => transport.send(message),
      isOnline: () => transport.isOnline(),
    });
    transport.start();
  }

  private setHashRoom(code: string): void {
    const next = `${window.location.pathname}${window.location.search}#room=${code}`;
    if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== next) {
      window.history.replaceState(null, '', next);
    }
  }

  private setHashPair(code: string): void {
    const next = `${window.location.pathname}${window.location.search}#pair=${code}`;
    if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== next) {
      window.history.replaceState(null, '', next);
    }
  }

  private clearHash(): void {
    if (!window.location.hash) return;
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
  }

  private cancelPendingProbe(): void {
    if (this.pendingProbe) {
      this.pendingProbe.cancel();
      this.pendingProbe = null;
    }
  }

  // ---------------------------------------------------------------------------
  // Peers

  private handlePeersChanged(snapshots: PeerSnapshot[]): void {
    this.publishPeers(snapshots);
  }

  private viewForPeer(peer: PeerSnapshot): PeerView {
    const session = peer.state === 'connected' ? this.peerSessions.get(peer.id) : undefined;
    // `attached` becomes true only after device verification (or when the
    // environment has no WebCrypto identity and verification is unavailable).
    const verified = session?.attached === true;
    const auth = verified ? session.auth : null;
    const record = auth && this.persistence ? this.persistence.getTrustedDevice(auth.identityId) : undefined;
    return {
      id: peer.id,
      name: peer.name,
      kind: peer.kind,
      source: peer.source,
      state: peer.state,
      auth: verified ? 'verified' : 'pending',
      identityId: auth?.identityId ?? null,
      trust: auth ? trustStateFor(record) : null,
      trustExpiresAt: record?.expiresAt ?? null,
    };
  }

  private publishPeers(snapshots: PeerSnapshot[] = this.mesh.getPeers()): void {
    const peers = snapshots.map((peer) => this.viewForPeer(peer));
    for (const peer of peers) this.transfers.updatePeerName(peer.id, peer.name);
    const current = store.getState().selectedPeerId;
    const connected = peers.filter((peer) => peer.state === 'connected' && peer.auth === 'verified');
    let selected: string | null = null;
    if (current && connected.some((peer) => peer.id === current)) {
      selected = current;
    } else if (connected.length === 1) {
      const stillHere = current
        ? peers.some((peer) => peer.id === current && (peer.state !== 'connected' || peer.auth !== 'verified'))
        : false;
      if (!stillHere) selected = connected[0]?.id ?? null;
    }
    store.setState({ peers, selectedPeerId: selected });
  }

  private peerName(peerId: string): string {
    return this.mesh.getPeers().find((peer) => peer.id === peerId)?.name ?? 'Nearby device';
  }

  private refreshTrustedDevices(): void {
    if (!this.persistence) return;
    store.setState({ trustedDevices: this.persistence.getTrustedDevices() });
  }

  private touchAuthenticatedPeer(remote: AuthenticatedChannelPeer): void {
    if (!this.persistence) return;
    const existing = this.persistence.getTrustedDevice(remote.identityId);
    if (!existing) return;
    const updated = touchTrustedDeviceRecord(existing, remote.name);
    void this.persistence.saveTrustedDevice(updated);
    this.refreshTrustedDevices();
  }

  private handleChannelOpen(peerId: string, channel: RTCDataChannel): void {
    const previous = this.peerSessions.get(peerId);
    if (previous) {
      if (previous.attached) this.transfers.detachChannel(peerId, previous.channel);
      this.peerSessions.delete(peerId);
    }
    this.authenticatedPeers.delete(peerId);
    const session: PeerSession = { channel, auth: null, attached: false };
    this.peerSessions.set(peerId, session);
    this.publishPeers();

    const localIdentity = this.deviceIdentity;
    if (!localIdentity) {
      // Degraded mode when no cryptographic identity could be created.
      session.attached = true;
      this.transfers.attachChannel(peerId, this.peerName(peerId), channel);
      this.publishPeers();
      return;
    }

    void authenticateChannel({
      channel,
      localPeerId: this.identity.id,
      remotePeerId: peerId,
      identity: localIdentity,
      deviceName: this.identity.name,
    })
      .then((remote) => {
        if (this.peerSessions.get(peerId) !== session || channel.readyState !== 'open') return;
        session.auth = remote;
        session.attached = true;
        this.authenticatedPeers.set(peerId, remote);
        this.touchAuthenticatedPeer(remote);
        this.transfers.attachChannel(peerId, this.peerName(peerId), channel);
        this.publishPeers();
      })
      .catch((error: unknown) => {
        if (this.peerSessions.get(peerId) !== session) return;
        this.peerSessions.delete(peerId);
        this.publishPeers();
        if (channel.readyState === 'open') {
          const reason = error instanceof Error ? ` ${error.message}` : '';
          this.toast(`Could not verify ${this.peerName(peerId)}.${reason}`, 'error');
        }
        try {
          channel.close();
        } catch {
          // Already closed.
        }
      });
  }

  private handleChannelClose(peerId: string, channel: RTCDataChannel): void {
    const session = this.peerSessions.get(peerId);
    if (session?.channel === channel) {
      this.peerSessions.delete(peerId);
      if (session.attached) this.transfers.detachChannel(peerId, channel);
      return;
    }
    if (!session) this.transfers.detachChannel(peerId, channel);
  }

  trustPeer(peerId: string): void {
    const peer = store.getState().peers.find((entry) => entry.id === peerId);
    const session = this.peerSessions.get(peerId);
    if (!peer || peer.state !== 'connected' || peer.auth !== 'verified') {
      this.toast('Wait until this device has finished verifying before trusting it.', 'info');
      return;
    }
    if (!session?.auth) {
      this.toast('This browser session cannot verify or trust devices.', 'error');
      return;
    }
    if (!this.persistence) {
      this.toast('Trust storage is unavailable in this browser session.', 'error');
      return;
    }
    const record = createTrustedDeviceRecord(session.auth.identityId, session.auth.publicKey, session.auth.name);
    // Wait for the write before showing success so a reload right after the
    // toast cannot lose the new trust record.
    void this.persistence.saveTrustedDevice(record).then(() => {
      this.refreshTrustedDevices();
      this.publishPeers();
      this.toast(`${peer.name} is now trusted for 30 days.`, 'success');
    });
  }

  forgetTrustedDevice(identityId: string): void {
    if (!this.persistence) return;
    const record = this.persistence.getTrustedDevice(identityId);
    void this.persistence.deleteTrustedDevice(identityId).then(() => {
      this.refreshTrustedDevices();
      this.publishPeers();
      if (record) this.toast(`${record.name} was forgotten.`, 'success');
    });
  }

  selectPeer(peerId: string): void {
    const peer = store.getState().peers.find((entry) => entry.id === peerId);
    if (!peer || peer.state !== 'connected' || peer.auth !== 'verified') return;
    store.setState({ selectedPeerId: peerId });
  }

  // ---------------------------------------------------------------------------
  // Staging and sending

  stageFiles(files: File[]): void {
    if (files.length === 0) return;
    const current = store.getState().staged;
    const maxStaged = LIMITS.stagedFiles;
    const space = Math.max(0, maxStaged - current.length);
    if (space === 0) {
      this.toast('The tray is full. Send these files before adding more.', 'info');
      return;
    }
    const accepted = files.slice(0, space).map((file) => ({ id: randomId(6), file }));
    if (files.length > space) {
      this.toast(`Only ${maxStaged} files fit in the tray at once, so the extras were left out.`, 'info');
    }
    store.setState({ staged: [...current, ...accepted] });
  }

  removeStagedFile(id: string): void {
    store.setState({ staged: store.getState().staged.filter((entry) => entry.id !== id) });
  }

  clearStaged(): void {
    if (store.getState().staged.length > 0) store.setState({ staged: [] });
  }

  sendStaged(): void {
    const state = store.getState();
    const peer = state.peers.find((entry) => entry.id === state.selectedPeerId && entry.state === 'connected');
    if (!peer) {
      this.toast('Pick a connected device first.', 'info');
      return;
    }
    if (peer.auth !== 'verified') {
      this.toast('Verifying this device’s identity… try again in a moment.', 'info');
      return;
    }
    if (state.staged.length === 0) return;
    this.transfers.enqueueSend(
      peer.id,
      peer.name,
      state.staged.map((entry) => entry.file),
    );
    store.setState({ staged: [] });
  }

  // ---------------------------------------------------------------------------
  // Transfers

  private historyMetaFor(batch: TransferBatchView): { peerIdentityId: string | null; peerTrusted: boolean } {
    const known = this.peerSessions.get(batch.peerId)?.auth ?? this.authenticatedPeers.get(batch.peerId);
    const storedPeer = store.getState().peers.find((entry) => entry.id === batch.peerId);
    const identityId = known?.identityId ?? storedPeer?.identityId ?? null;
    const record = identityId && this.persistence ? this.persistence.getTrustedDevice(identityId) : undefined;
    return {
      peerIdentityId: identityId,
      peerTrusted: trustStateFor(record) === 'trusted',
    };
  }

  private handleTransfersChanged(batches: TransferBatchView[]): void {
    store.setState({ transfers: batches });
    for (const batch of batches) {
      if (!isFinalTransferStatus(batch.status) || this.recordedHistory.has(batch.id)) continue;
      this.recordedHistory.add(batch.id);
      const recorded = this.persistence?.recordBatch(batch, this.historyMetaFor(batch));
      if (recorded && this.persistence) {
        store.setState({ history: this.persistence.getHistory() });
      }
    }
    const hasIncomingAsk = batches.some((batch) => batch.status === 'incoming');
    document.title = hasIncomingAsk ? INCOMING_TITLE : DEFAULT_TITLE;
  }

  async clearHistory(): Promise<void> {
    if (!this.persistence) {
      store.setState({ history: [] });
      return;
    }
    await this.persistence.clearHistory();
    store.setState({ history: [] });
    this.toast('Transfer history cleared.', 'success');
  }

  private handleBatchReceived(batch: TransferBatchView): void {
    const files = this.transfers.getReceivedFiles(batch.id);
    this.toast(`Received ${formatCount(batch.files.length, 'file')} from ${batch.peerName}.`, 'success');
    if (this.prefs.autoSave && files.length > 0) {
      void saveFiles(files).catch(() => {
        this.toast('The browser blocked the automatic save. Use Save instead.', 'error');
      });
    }
  }

  acceptIncoming(batchId: string): void {
    this.transfers.acceptIncoming(batchId);
  }

  declineIncoming(batchId: string): void {
    this.transfers.declineIncoming(batchId);
  }

  cancelTransfer(batchId: string): void {
    this.transfers.cancelBatch(batchId);
  }

  dismissTransfer(batchId: string): void {
    this.transfers.removeBatch(batchId);
  }

  clearFinishedTransfers(): void {
    this.transfers.clearFinished();
  }

  private receivedFiles(batchId: string): SaveableFile[] {
    return this.transfers.getReceivedFiles(batchId);
  }

  saveTransferFiles(batchId: string): void {
    const files = this.receivedFiles(batchId);
    if (files.length === 0) return;
    void saveFiles(files).catch(() => this.toast('Could not save those files.', 'error'));
  }

  canShareTransfer(batchId: string): boolean {
    return canShareFiles(this.receivedFiles(batchId));
  }

  async shareTransfer(batchId: string): Promise<void> {
    const files = this.receivedFiles(batchId);
    if (files.length === 0) return;
    try {
      await shareFiles(files);
    } catch {
      this.toast('Sharing was not available. Try Save instead.', 'error');
    }
  }

  // ---------------------------------------------------------------------------
  // Preferences and settings

  updatePrefs(patch: Partial<Prefs>): void {
    const before = this.prefs;
    const next: Prefs = { ...before };
    if (isThemePref(patch.theme)) next.theme = patch.theme;
    if (typeof patch.keepAwake === 'boolean') next.keepAwake = patch.keepAwake;
    if (typeof patch.askBeforeReceiving === 'boolean') next.askBeforeReceiving = patch.askBeforeReceiving;
    if (typeof patch.autoSave === 'boolean') next.autoSave = patch.autoSave;
    if (patch.deviceName !== undefined) {
      const clean = sanitizeDeviceName(patch.deviceName);
      if (clean) {
        next.deviceName = clean;
        next.deviceNameCustom = true;
      }
    }
    this.prefs = next;
    savePrefs(next);

    if (next.theme !== before.theme) this.applyTheme();
    if (next.deviceName !== before.deviceName) this.applyDeviceName(next.deviceName);
    if (next.keepAwake !== before.keepAwake) {
      this.wakeKeeper.setEnabled(next.keepAwake);
    }
    store.setState({
      prefs: next,
      identity: { ...store.getState().identity, name: this.identity.name },
    });
  }

  /** Validates and stores ICE relay settings; returns the number of rejected URLs. */
  updateIcePrefs(input: IcePrefs): number {
    const { prefs, rejectedUrls } = normalizeIcePrefs(input);
    this.prefs = { ...this.prefs, ice: prefs };
    savePrefs(this.prefs);
    store.setState({ prefs: this.prefs });
    if (rejectedUrls.length > 0) {
      const count = rejectedUrls.length;
      this.toast(`Ignored ${count} invalid relay URL${count === 1 ? '' : 's'}. Use stun: or turn: addresses.`, 'info');
    } else {
      this.toast('Relay settings saved for new connections.', 'success');
    }
    return rejectedUrls.length;
  }

  /** Restores this window's generated name after a custom name was saved. */
  useAutomaticDeviceName(): void {
    const before = this.prefs;
    if (!before.deviceNameCustom) return;
    const next: Prefs = {
      ...before,
      deviceName: before.autoDeviceName,
      deviceNameCustom: false,
    };
    this.prefs = next;
    savePrefs(next);
    this.applyDeviceName(next.deviceName);
    store.setState({
      prefs: next,
      identity: { ...store.getState().identity, name: this.identity.name },
    });
    this.toast('Automatic device name restored.', 'success');
  }

  private applyDeviceName(name: string): void {
    this.identity.name = name;
    this.mesh.updateIdentity({ name });
  }

  // ---------------------------------------------------------------------------
  // Offline pairing (used by the pairing modal)

  createOfflineInvite(): Promise<string> {
    return this.pairing.createInvite();
  }

  acceptOfflineInvite(code: string): Promise<string> {
    return this.pairing.acceptInvite(code);
  }

  submitOfflineReply(code: string): Promise<void> {
    return this.pairing.submitReply(code);
  }

  cancelOfflinePairing(): void {
    this.pairing.cancelPending();
  }

  // ---------------------------------------------------------------------------
  // UI state: modals, toasts, install prompt

  openModal(modal: Exclude<ModalKind, 'none'>): void {
    store.setState({ modal });
  }

  closeModal(): void {
    if (store.getState().modal === 'offline') this.pairing.cancelPending();
    store.setState({ modal: 'none' });
  }

  toast(message: string, tone: ToastView['tone'] = 'info'): void {
    const current = store.getState().toasts;
    if (current.some((entry) => entry.message === message)) return;
    const id = randomId(4);
    const toast: ToastView = { id, message, tone };
    store.setState({ toasts: [...current, toast].slice(-MAX_VISIBLE_TOASTS) });
    const timer = setTimeout(() => {
      this.toastTimers.delete(id);
      this.dismissToast(id);
    }, TOAST_TTL_MS);
    this.toastTimers.set(id, timer);
  }

  dismissToast(id: string): void {
    const timer = this.toastTimers.get(id);
    if (timer) clearTimeout(timer);
    this.toastTimers.delete(id);
    const toasts = store.getState().toasts.filter((entry) => entry.id !== id);
    if (toasts.length !== store.getState().toasts.length) store.setState({ toasts });
  }

  async promptInstall(): Promise<void> {
    const event = this.installPromptEvent;
    if (!event) return;
    this.installPromptEvent = null;
    store.setState({ installPromptAvailable: false });
    try {
      await event.prompt();
      await event.userChoice;
    } catch {
      // Prompt was dismissed or unavailable.
    }
  }
}

export const controller = new AppController();
