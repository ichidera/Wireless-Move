import { sanitizeDeviceName } from '../core/device';
import { formatCount } from '../core/format';
import { generateRoomCode, normalizeRoomCode, randomId, readRoomCodeFromHash } from '../core/ids';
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
} from '../signaling/crypto';
import { probePublicIPv4, type PublicIpv4Probe } from '../signaling/nearby';
import { RoomTransport } from '../signaling/signal-transport';
import {
  TransferManager,
  type TransferBatchView,
} from '../transfer/transfer-manager';
import { PeerMesh, type PeerIdentity, type PeerSnapshot } from '../webrtc/peer-mesh';
import { LIMITS, resolveSignalBrokers } from './config';
import { savePrefs, type Prefs } from './prefs';
import { store, type ModalKind, type PeerView, type RoomView, type ToastView } from './store';
import { applyThemeToDocument, isThemePref } from './themes';

const STUN_TIMEOUT_MS = 4_500;
const TOAST_TTL_MS = 4_200;
const MAX_VISIBLE_TOASTS = 3;
const DEFAULT_TITLE = 'Wireless Move — send files across the room';
const INCOMING_TITLE = '● Files waiting — Wireless Move';

interface RoomParams {
  secret: string;
  mode: 'nearby' | 'code';
  code: string | null;
  notice: string | null;
  generation: number;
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

  constructor() {
    const initial = store.getState();
    this.identity = { ...initial.identity };
    this.prefs = { ...initial.prefs };

    this.mesh = new PeerMesh({
      identity: this.identity,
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

    await this.enterRoomFromLocation();
    store.setState({ booted: true });
  }

  private meshIdentity(): PeerIdentity {
    return { id: this.identity.id, name: this.identity.name, kind: this.identity.kind };
  }

  private readonly handleHashChange = (): void => {
    const code = readRoomCodeFromHash(window.location.hash);
    const room = store.getState().room;
    if (code) {
      if (room.mode === 'code' && room.code === code) return;
      void this.joinCodeRoom(code);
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
    const code = readRoomCodeFromHash(window.location.hash);
    if (code) {
      await this.enterCodeRoom(code);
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
      room: { mode: 'nearby', code: null, status: 'connecting', notice: null },
      signaling: { online: false, connected: 0, connecting: 0, total: 0 },
    });

    const probe = probePublicIPv4(STUN_TIMEOUT_MS);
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
    await this.connectRoom({ secret: roomSecret(code), mode: 'code', code, notice, generation });
  }

  async joinCodeRoom(input: string): Promise<boolean> {
    const code = normalizeRoomCode(input);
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
    await this.connectRoom({ secret: roomSecret(code), mode: 'code', code, notice: null, generation });
  }

  async createPrivateRoom(): Promise<void> {
    const code = generateRoomCode();
    this.setHashRoom(code);
    await this.enterCodeRoom(code);
  }

  async goNearby(): Promise<void> {
    this.clearHash();
    await this.joinNearbyRoom();
  }

  private async leaveCurrentRoom(): Promise<void> {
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
      room: { mode: params.mode, code: params.code, status: 'connecting', notice: params.notice },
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
    const peers: PeerView[] = snapshots.map((peer) => ({
      id: peer.id,
      name: peer.name,
      kind: peer.kind,
      source: peer.source,
      state: peer.state,
    }));
    for (const peer of peers) this.transfers.updatePeerName(peer.id, peer.name);
    const current = store.getState().selectedPeerId;
    const connected = peers.filter((peer) => peer.state === 'connected');
    let selected: string | null = null;
    if (current && connected.some((peer) => peer.id === current)) {
      selected = current;
    } else if (connected.length === 1) {
      const stillHere = current ? peers.some((peer) => peer.id === current && peer.state !== 'connected') : false;
      if (!stillHere) selected = connected[0]?.id ?? null;
    }
    store.setState({ peers, selectedPeerId: selected });
  }

  private peerName(peerId: string): string {
    return this.mesh.getPeers().find((peer) => peer.id === peerId)?.name ?? 'Nearby device';
  }

  private handleChannelOpen(peerId: string, channel: RTCDataChannel): void {
    this.transfers.attachChannel(peerId, this.peerName(peerId), channel);
  }

  private handleChannelClose(peerId: string, channel: RTCDataChannel): void {
    this.transfers.detachChannel(peerId, channel);
  }

  selectPeer(peerId: string): void {
    const peer = store.getState().peers.find((entry) => entry.id === peerId);
    if (!peer || peer.state !== 'connected') return;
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

  private handleTransfersChanged(batches: TransferBatchView[]): void {
    store.setState({ transfers: batches });
    const hasIncomingAsk = batches.some((batch) => batch.status === 'incoming');
    document.title = hasIncomingAsk ? INCOMING_TITLE : DEFAULT_TITLE;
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
