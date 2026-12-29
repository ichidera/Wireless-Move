import { useEffect, useState } from 'preact/hooks';
import { controller } from '../../app/controller';
import { useAppState } from '../../app/store';
import { DEVICE_NAME_MAX_LENGTH, sanitizeDeviceName } from '../../core/device';
import { isNativeShell } from '../../features/native-app';
import { isStandaloneDisplayMode, isTouchFirstDevice } from '../../features/pwa';
import type { IcePrefs } from '../../signaling/ice';
import { identityFingerprint } from '../../trust/identity';
import { formatTrustDate, trustStateFor } from '../../trust/trust';
import { IconShield } from '../icons';
import { ThemePicker } from '../ThemePicker';
import { Modal } from './Modal';

interface ToggleRowProps {
  label: string;
  hint: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}

function ToggleRow({ label, hint, checked, disabled = false, onChange }: ToggleRowProps) {
  return (
    <li class="setting-row">
      <div class="setting-row__text">
        <span class="setting-row__label">{label}</span>
        <span class="setting-row__hint">{hint}</span>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        class={`switch ${checked ? 'is-on' : ''}`}
        disabled={disabled}
        onClick={() => onChange(!checked)}
      >
        <span class="switch__knob" />
      </button>
    </li>
  );
}

const EMPTY_RELAYS: IcePrefs = {
  stunUrls: '',
  turnUrls: '',
  turnUsername: '',
  turnCredential: '',
};

export function SettingsModal() {
  const prefs = useAppState((state) => state.prefs);
  const wakeLock = useAppState((state) => state.wakeLock);
  const pip = useAppState((state) => state.pip);
  const installAvailable = useAppState((state) => state.installPromptAvailable);
  const version = useAppState((state) => state.version);
  const persistentIdentity = useAppState((state) => state.persistentIdentity);
  const trustedDevices = useAppState((state) => state.trustedDevices);
  const [name, setName] = useState(prefs.deviceName);
  const [relays, setRelays] = useState<IcePrefs>(prefs.ice);
  const installed = isStandaloneDisplayMode();
  const nativeShell = isNativeShell();
  const showInstallHelp = !installed && !installAvailable && isTouchFirstDevice();

  useEffect(() => {
    setName(prefs.deviceName);
  }, [prefs.deviceName]);

  useEffect(() => {
    setRelays(prefs.ice);
  }, [prefs.ice.stunUrls, prefs.ice.turnUrls, prefs.ice.turnUsername, prefs.ice.turnCredential]);

  const commitName = () => {
    const clean = sanitizeDeviceName(name);
    if (!clean) {
      setName(prefs.deviceName);
      return;
    }
    if (clean !== prefs.deviceName) {
      controller.updatePrefs({ deviceName: clean });
      controller.toast('Device name updated.', 'success');
    }
    setName(clean);
  };

  const useAutomaticName = () => {
    controller.useAutomaticDeviceName();
  };

  const saveRelays = (event: Event) => {
    event.preventDefault();
    controller.updateIcePrefs(relays);
  };

  const clearRelays = () => {
    setRelays(EMPTY_RELAYS);
    controller.updateIcePrefs(EMPTY_RELAYS);
  };

  const wakeHint = !wakeLock.supported
    ? 'Not available in this browser.'
    : !prefs.keepAwake
      ? 'Off — your device may sleep mid-transfer.'
      : wakeLock.active
        ? 'On — the screen stays lit while this tab is open.'
        : 'On — it switches on as soon as you touch the page.';

  const cornerHint =
    pip.mode === 'overlay'
      ? 'Tip: the corner-window button in the header floats a compact mini view over this page, so transfers stay close on a phone.'
      : 'Tip: the corner-window button in the header keeps a mini view close at hand — always on top in Chrome and Edge, or as a compact popup elsewhere.';

  return (
    <Modal title="Settings" eyebrow="Despatch preferences" onClose={() => controller.closeModal()}>
      <div class="field">
        <label class="field__label" for="device-name">
          Name of this device
        </label>
        <input
          id="device-name"
          class="input"
          type="text"
          value={name}
          maxLength={DEVICE_NAME_MAX_LENGTH}
          autoComplete="off"
          data-autofocus
          onInput={(event) => setName((event.currentTarget as HTMLInputElement).value)}
          onBlur={commitName}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              commitName();
              (event.currentTarget as HTMLInputElement).blur();
            }
          }}
        />
        <span class="field__hint">
          {prefs.deviceNameCustom
            ? 'Other devices see this name when you show up on their line.'
            : `Automatic for this window: ${prefs.autoDeviceName}. Edit it to use your own name in every window.`}
        </span>
        {prefs.deviceNameCustom && (
          <button type="button" class="field__reset" onClick={useAutomaticName}>
            Use automatic name ({prefs.autoDeviceName})
          </button>
        )}
      </div>

      <ThemePicker value={prefs.theme} onChange={(theme) => controller.updatePrefs({ theme })} />

      <ul class="settings-list">
        <ToggleRow
          label="Keep the screen awake"
          hint={wakeHint}
          checked={prefs.keepAwake && wakeLock.supported}
          disabled={!wakeLock.supported}
          onChange={(value) => controller.updatePrefs({ keepAwake: value })}
        />
        <ToggleRow
          label="Ask before receiving"
          hint="When off, incoming files start right away."
          checked={prefs.askBeforeReceiving}
          onChange={(value) => controller.updatePrefs({ askBeforeReceiving: value })}
        />
        <ToggleRow
          label="Save received files automatically"
          hint="Browsers may ask once to allow multiple downloads."
          checked={prefs.autoSave}
          onChange={(value) => controller.updatePrefs({ autoSave: value })}
        />
      </ul>

      {(installAvailable || showInstallHelp || installed || pip.supported) && (
        <div class="settings-extra">
          {installAvailable && (
            <button type="button" class="btn btn--ghost btn--small" onClick={() => void controller.promptInstall()}>
              Install as an app
            </button>
          )}
          {showInstallHelp && (
            <p class="modal__text">
              To install on this device, open your browser menu and choose <strong>Add to Home screen</strong>{' '}
              or <strong>Install app</strong>.
            </p>
          )}
          {nativeShell ? (
            <p class="modal__text">
              Bundled Android app — the whole app lives on this device and opens with no network.
            </p>
          ) : (
            installed &&
            !installAvailable && (
              <p class="modal__text">
                Installed — Wireless Move opens from your home screen and keeps working offline.
              </p>
            )
          )}
          {pip.supported && <p class="modal__text">{cornerHint}</p>}
        </div>
      )}

      <section class="settings-section" aria-labelledby="identity-settings-title">
        <h3 class="settings-section__title" id="identity-settings-title">
          <IconShield size={17} /> Device identity
        </h3>
        {persistentIdentity ? (
          <>
            <p class="settings-section__hint">
              This browser signs every connection with a persistent private key. Other devices verify it before
              transfers, so a reload or reconnect stays the same device.
            </p>
            <div class="identity-card">
              <span class="identity-card__label">Key fingerprint</span>
              <code class="identity-fingerprint" data-identity-id={persistentIdentity.identityId}>
                {persistentIdentity.fingerprint}
              </code>
            </div>
          </>
        ) : (
          <p class="settings-section__hint">
            Device identity is unavailable in this browser session, so connections cannot be verified or
            remembered.
          </p>
        )}
      </section>

      <section class="settings-section" aria-labelledby="trusted-settings-title">
        <h3 class="settings-section__title" id="trusted-settings-title">
          Trusted devices
          {trustedDevices.length > 0 && <span class="settings-section__count">{trustedDevices.length}</span>}
        </h3>
        {trustedDevices.length === 0 ? (
          <p class="settings-section__hint">
            No trusted devices yet. Trust a connected device for 30 days from its card on the line; forgetting a
            device removes it from this list.
          </p>
        ) : (
          <ul class="trust-list">
            {trustedDevices.map((record) => {
              const state = trustStateFor(record);
              const fingerprint = identityFingerprint(record.identityId);
              return (
                <li class="trust-item" key={record.identityId}>
                  <div class="trust-item__body">
                    <div class="trust-item__head">
                      <span class="trust-item__name">{record.name}</span>
                      <span class={`trust-badge trust-badge--${state}`}>
                        {state === 'trusted' ? 'Trusted' : 'Expired'}
                      </span>
                    </div>
                    <span class="trust-item__meta">
                      <span class="mono">{fingerprint}</span> ·{' '}
                      {state === 'trusted'
                        ? `Trusted until ${formatTrustDate(record.expiresAt)}`
                        : `Expired ${formatTrustDate(record.expiresAt)}`}
                    </span>
                  </div>
                  <button
                    type="button"
                    class="btn btn--quiet btn--small"
                    aria-label={`Forget ${record.name}`}
                    onClick={() => controller.forgetTrustedDevice(record.identityId)}
                  >
                    Forget
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section class="settings-section" aria-labelledby="relay-settings-title">
        <h3 class="settings-section__title" id="relay-settings-title">
          Connection relays (ICE)
        </h3>
        <p class="settings-section__hint">
          Leave these blank to use the built-in STUN servers and any build defaults. A TURN relay helps devices
          connect across strict firewalls; settings apply to new connections and stay in this browser.
        </p>
        <form class="relay-form" onSubmit={saveRelays}>
          <label class="field relay-form__full" for="relay-stun-urls">
            <span class="field__label">STUN URLs</span>
            <input
              id="relay-stun-urls"
              name="stunUrls"
              class="input"
              type="text"
              aria-label="STUN URLs"
              value={relays.stunUrls}
              placeholder="stun:stun.cloudflare.com:3478"
              spellcheck={false}
              autoComplete="off"
              onInput={(event) =>
                setRelays((current) => ({ ...current, stunUrls: (event.currentTarget as HTMLInputElement).value }))
              }
            />
            <span class="relay-field__hint">Comma-separated stun: or stuns: addresses.</span>
          </label>
          <label class="field relay-form__full" for="relay-turn-urls">
            <span class="field__label">TURN URLs</span>
            <input
              id="relay-turn-urls"
              name="turnUrls"
              class="input"
              type="text"
              aria-label="TURN URLs"
              value={relays.turnUrls}
              placeholder="turn:relay.example.com:3478"
              spellcheck={false}
              autoComplete="off"
              onInput={(event) =>
                setRelays((current) => ({ ...current, turnUrls: (event.currentTarget as HTMLInputElement).value }))
              }
            />
            <span class="relay-field__hint">Comma-separated turn: or turns: relay addresses. Optional.</span>
          </label>
          <label class="field" for="relay-turn-username">
            <span class="field__label">TURN username</span>
            <input
              id="relay-turn-username"
              name="turnUsername"
              class="input"
              type="text"
              aria-label="TURN username"
              value={relays.turnUsername}
              autoComplete="off"
              spellcheck={false}
              onInput={(event) =>
                setRelays((current) => ({
                  ...current,
                  turnUsername: (event.currentTarget as HTMLInputElement).value,
                }))
              }
            />
          </label>
          <label class="field" for="relay-turn-credential">
            <span class="field__label">TURN credential</span>
            <input
              id="relay-turn-credential"
              name="turnCredential"
              class="input"
              type="password"
              aria-label="TURN credential"
              value={relays.turnCredential}
              autoComplete="off"
              onInput={(event) =>
                setRelays((current) => ({
                  ...current,
                  turnCredential: (event.currentTarget as HTMLInputElement).value,
                }))
              }
            />
          </label>
          <div class="relay-form__actions relay-form__full">
            <button type="submit" class="btn btn--ghost btn--small">
              Save relays
            </button>
            <button type="button" class="btn btn--quiet btn--small" onClick={clearRelays}>
              Clear relays
            </button>
          </div>
        </form>
      </section>

      <p class="settings-about">
        Wireless Move <span class="mono">v{version}</span> · Apache-2.0 · No accounts, no uploads.
      </p>
    </Modal>
  );
}
