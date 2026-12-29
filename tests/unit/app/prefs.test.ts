import { describe, expect, it } from 'vitest';
import { STORAGE_KEYS } from '../../../src/app/config';
import { loadPrefs, savePrefs, type StorageLike } from '../../../src/app/prefs';
import { detectDevice } from '../../../src/core/device';

class MemoryStorage implements StorageLike {
  readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

const WINDOWS_PROFILE = detectDevice(
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36',
);

function tabWithTag(tag: string): MemoryStorage {
  const tab = new MemoryStorage();
  tab.setItem(STORAGE_KEYS.windowName, tag);
  return tab;
}

describe('device naming preferences', () => {
  it('gives every window its own automatic name instead of a shared Windows PC label', () => {
    const local = new MemoryStorage();
    const first = loadPrefs(WINDOWS_PROFILE, local, tabWithTag('AAAA'));
    const second = loadPrefs(WINDOWS_PROFILE, local, tabWithTag('BBBB'));

    expect(first.deviceName).toBe('Windows AAAA');
    expect(first.autoDeviceName).toBe('Windows AAAA');
    expect(first.deviceNameCustom).toBe(false);
    expect(second.deviceName).toBe('Windows BBBB');
    expect(first.deviceName).not.toBe('Windows PC');
    expect(second.deviceName).not.toBe(first.deviceName);
  });

  it('reuses the same automatic name when one window reloads', () => {
    const local = new MemoryStorage();
    const session = new MemoryStorage();
    const first = loadPrefs(WINDOWS_PROFILE, local, session);
    savePrefs({ ...first, theme: 'dusk' }, local);
    const reloaded = loadPrefs(WINDOWS_PROFILE, local, session);

    expect(reloaded.deviceName).toBe(first.deviceName);
    expect(reloaded.theme).toBe('dusk');
    expect(reloaded.deviceNameCustom).toBe(false);
  });

  it('shares a custom name across windows while keeping automatic names out of shared storage', () => {
    const local = new MemoryStorage();
    const firstTab = tabWithTag('AAAA');
    const secondTab = tabWithTag('BBBB');
    const first = loadPrefs(WINDOWS_PROFILE, local, firstTab);

    savePrefs(first, local);
    const sharedAuto = JSON.parse(local.getItem(STORAGE_KEYS.prefs) ?? '{}') as Record<string, unknown>;
    expect(sharedAuto.deviceName).toBeUndefined();
    expect(sharedAuto.deviceNameCustom).toBe(false);
    expect(loadPrefs(WINDOWS_PROFILE, local, secondTab).deviceName).toBe('Windows BBBB');

    savePrefs({ ...first, deviceName: 'Studio Laptop', deviceNameCustom: true }, local);
    const sharedCustom = JSON.parse(local.getItem(STORAGE_KEYS.prefs) ?? '{}') as Record<string, unknown>;
    expect(sharedCustom.deviceName).toBe('Studio Laptop');
    expect(sharedCustom.deviceNameCustom).toBe(true);
    expect(loadPrefs(WINDOWS_PROFILE, local, secondTab).deviceName).toBe('Studio Laptop');

    // Clearing the custom flag brings back this window's own automatic name.
    savePrefs({ ...first, deviceNameCustom: false }, local);
    expect(loadPrefs(WINDOWS_PROFILE, local, secondTab).deviceName).toBe('Windows BBBB');
  });

  it('migrates old generic auto labels but keeps older custom names', () => {
    const local = new MemoryStorage();
    const session = tabWithTag('CCCC');

    local.setItem(
      STORAGE_KEYS.prefs,
      JSON.stringify({ deviceName: 'Windows PC', theme: 'dusk', keepAwake: false }),
    );
    const migrated = loadPrefs(WINDOWS_PROFILE, local, session);
    expect(migrated.deviceName).toBe('Windows CCCC');
    expect(migrated.deviceNameCustom).toBe(false);
    expect(migrated.theme).toBe('dusk');
    expect(migrated.keepAwake).toBe(false);

    local.setItem(STORAGE_KEYS.prefs, JSON.stringify({ deviceName: 'Desk', theme: 'paper' }));
    const custom = loadPrefs(WINDOWS_PROFILE, local, session);
    expect(custom.deviceName).toBe('Desk');
    expect(custom.deviceNameCustom).toBe(true);
  });

  it('falls back gracefully when localStorage is blocked', () => {
    const session = tabWithTag('DDDD');
    const prefs = loadPrefs(WINDOWS_PROFILE, null, session);
    expect(prefs.deviceName).toBe('Windows DDDD');
    expect(prefs.theme).toBe('auto');
    expect(() => savePrefs(prefs, null)).not.toThrow();
  });

  it('persists sanitized ICE relay preferences', () => {
    const local = new MemoryStorage();
    const session = tabWithTag('EEEE');
    const initial = loadPrefs(WINDOWS_PROFILE, local, session);
    expect(initial.ice).toEqual({ stunUrls: '', turnUrls: '', turnUsername: '', turnCredential: '' });

    const withIce = {
      ...initial,
      ice: {
        stunUrls: 'stun:stun.example.org:3478',
        turnUrls: 'turn:relay.example.org:3478',
        turnUsername: 'alice',
        turnCredential: 'secret',
      },
    };
    savePrefs(withIce, local);
    expect(loadPrefs(WINDOWS_PROFILE, local, session).ice).toEqual(withIce.ice);

    local.setItem(
      STORAGE_KEYS.prefs,
      JSON.stringify({ ice: { stunUrls: 123, turnUrls: 'turn:r.example.org:3478', turnCredential: 'pw' } }),
    );
    expect(loadPrefs(WINDOWS_PROFILE, local, session).ice).toEqual({
      stunUrls: '',
      turnUrls: 'turn:r.example.org:3478',
      turnUsername: '',
      turnCredential: 'pw',
    });
  });
});
