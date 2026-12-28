import { useEffect, useState } from 'preact/hooks';
import { controller } from '../../app/controller';
import { useAppState } from '../../app/store';
import { DEVICE_NAME_MAX_LENGTH, sanitizeDeviceName } from '../../core/device';
import { isNativeShell } from '../../features/native-app';
import { isStandaloneDisplayMode, isTouchFirstDevice } from '../../features/pwa';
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

export function SettingsModal() {
  const prefs = useAppState((state) => state.prefs);
  const wakeLock = useAppState((state) => state.wakeLock);
  const pip = useAppState((state) => state.pip);
  const installAvailable = useAppState((state) => state.installPromptAvailable);
  const version = useAppState((state) => state.version);
  const [name, setName] = useState(prefs.deviceName);
  const installed = isStandaloneDisplayMode();
  const nativeShell = isNativeShell();
  const showInstallHelp = !installed && !installAvailable && isTouchFirstDevice();

  useEffect(() => {
    setName(prefs.deviceName);
  }, [prefs.deviceName]);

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

      <p class="settings-about">
        Wireless Move <span class="mono">v{version}</span> · Apache-2.0 · No accounts, no uploads.
      </p>
    </Modal>
  );
}
