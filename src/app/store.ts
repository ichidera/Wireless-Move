import { useEffect, useState } from 'preact/hooks';
import { detectDevice, type DeviceKind } from '../core/device';
import { randomId } from '../core/ids';
import {
  getCornerWindowMode,
  isCornerWindowSupported,
  type CornerWindowMode,
} from '../features/pip/document-pip';
import type { TransferBatchView } from '../transfer/transfer-manager';
import { APP_VERSION } from './config';
import { loadPrefs, type Prefs } from './prefs';
import { resolveTheme, systemPrefersDark, type ResolvedTheme } from './themes';

export type ModalKind = 'none' | 'room' | 'settings' | 'offline' | 'how';

export type PeerConnView = 'discovered' | 'connecting' | 'connected' | 'disconnected';

export interface PeerView {
  id: string;
  name: string;
  kind: DeviceKind;
  source: 'online' | 'offline';
  state: PeerConnView;
}

export interface StagedFile {
  id: string;
  file: File;
}

export interface RoomView {
  mode: 'nearby' | 'code';
  /** Six-character room code when mode is 'code'. */
  code: string | null;
  status: 'connecting' | 'online' | 'offline';
  /** Explains an automatic fallback, e.g. when the network can't be probed. */
  notice: string | null;
}

export interface SignalingView {
  online: boolean;
  connected: number;
  connecting: number;
  total: number;
}

export interface ToastView {
  id: string;
  message: string;
  tone: 'info' | 'success' | 'error';
}

export interface WakeLockView {
  supported: boolean;
  active: boolean;
}

export interface PipView {
  supported: boolean;
  open: boolean;
  mode: CornerWindowMode;
}

export interface AppState {
  booted: boolean;
  identity: { id: string; name: string; kind: DeviceKind };
  prefs: Prefs;
  resolvedTheme: ResolvedTheme;
  room: RoomView;
  signaling: SignalingView;
  peers: PeerView[];
  selectedPeerId: string | null;
  staged: StagedFile[];
  transfers: TransferBatchView[];
  wakeLock: WakeLockView;
  pip: PipView;
  modal: ModalKind;
  toasts: ToastView[];
  installPromptAvailable: boolean;
  version: string;
}

function createInitialState(): AppState {
  const profile = detectDevice();
  const prefs = loadPrefs(profile);
  return {
    booted: false,
    identity: { id: randomId(8), name: prefs.deviceName, kind: profile.kind },
    prefs,
    resolvedTheme: resolveTheme(prefs.theme, systemPrefersDark()),
    room: { mode: 'nearby', code: null, status: 'connecting', notice: null },
    signaling: { online: false, connected: 0, connecting: 0, total: 0 },
    peers: [],
    selectedPeerId: null,
    staged: [],
    transfers: [],
    wakeLock: { supported: typeof navigator !== 'undefined' && 'wakeLock' in navigator, active: false },
    pip: {
      supported: typeof window !== 'undefined' && isCornerWindowSupported(),
      open: false,
      mode: typeof window !== 'undefined' ? getCornerWindowMode() : 'overlay',
    },
    modal: 'none',
    toasts: [],
    installPromptAvailable: false,
    version: APP_VERSION,
  };
}

type Listener = (state: AppState) => void;

class AppStore {
  private state: AppState = createInitialState();
  private readonly listeners = new Set<Listener>();

  getState(): AppState {
    return this.state;
  }

  setState(patch: Partial<AppState>): void {
    let changed = false;
    for (const key of Object.keys(patch) as (keyof AppState)[]) {
      if (!Object.is(this.state[key], patch[key])) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    this.state = { ...this.state, ...patch };
    for (const listener of [...this.listeners]) listener(this.state);
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export const store = new AppStore();

/** Subscribes the calling component to the app store and returns a slice. */
export function useAppState<T>(selector: (state: AppState) => T): T {
  const [, setTick] = useState(0);
  useEffect(() => store.subscribe(() => setTick((tick) => tick + 1)), []);
  return selector(store.getState());
}
