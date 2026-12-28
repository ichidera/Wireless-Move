import { useState } from 'preact/hooks';
import { controller } from '../../app/controller';
import { useAppState } from '../../app/store';
import { DEVICE_NAME_MAX_LENGTH, sanitizeDeviceName } from '../../core/device';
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

  const wakeHint = !wakeLock.supported
    ? 'Not available in this browser.'
    : !prefs.keepAwake
      ? 'Off — your device may sleep mid-transfer.'
      : wakeLock.active
        ? 'On — the screen stays lit while this tab is open.'
        : 'On — it switches on as soon as you touch the page.';

  return (
    <Modal title="Settings" eyebrow="Despatch preferences" onClose={() => controller.closeModal()}>
      <label class="field">
        <span class="field__label">Name of this device</span>
        <input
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
        <span class="field__hint">Other devices see this name when you show up on their line.</span>
      </label>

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

      {(installAvailable || pip.supported) && (
        <div class="settings-extra">
          {installAvailable && (
            <button type="button" class="btn btn--ghost btn--small" onClick={() => void controller.promptInstall()}>
              Install as an app
            </button>
          )}
          {pip.supported && (
            <p class="modal__text">
              Tip: the corner-window button in the header keeps a mini view close at hand — always on top in
              Chrome and Edge, or as a compact popup elsewhere.
            </p>
          )}
        </div>
      )}

      <p class="settings-about">
        Wireless Move <span class="mono">v{version}</span> · Apache-2.0 · No accounts, no uploads.
      </p>
    </Modal>
  );
}
