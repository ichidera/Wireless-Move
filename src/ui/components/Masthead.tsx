import { controller } from '../../app/controller';
import { useAppState } from '../../app/store';
import { formatShortCode } from '../../core/short-code';
import { togglePipWindow } from '../pip/pip-host';
import { IconPip, IconQuestion, IconSettings, Logo } from '../icons';

const ROOM_STATE_LABEL: Record<'connecting' | 'online' | 'offline', string> = {
  connecting: 'Connecting',
  online: 'Online',
  offline: 'Offline',
};

export function Masthead() {
  const room = useAppState((state) => state.room);
  const pip = useAppState((state) => state.pip);

  const handlePip = () => {
    togglePipWindow().catch((error: unknown) => {
      controller.toast(error instanceof Error ? error.message : 'Could not open the corner window.', 'error');
    });
  };

  return (
    <header class="masthead">
      <div class="brand">
        <Logo size={36} />
        <div class="brand__text">
          <span class="brand__name">Wireless Move</span>
          <span class="brand__sub">Direct despatch</span>
        </div>
      </div>

      <nav class="masthead__nav" aria-label="App controls">
        <button
          type="button"
          class={`room-chip room-chip--${room.status}`}
          onClick={() => controller.openModal('room')}
          title="Room details, code and QR"
        >
          <span class={`dot dot--${room.status}`} aria-hidden="true" />
          {room.mode === 'nearby' ? (
            <span class="room-chip__label">
              Nearby <span class="room-chip__state">{ROOM_STATE_LABEL[room.status]}</span>
            </span>
          ) : room.short && room.code ? (
            <span class="room-chip__label">
              Code <span class="mono-code">{formatShortCode(room.code)}</span>
            </span>
          ) : (
            <span class="room-chip__label">
              Room <span class="mono-code">{room.code}</span>
            </span>
          )}
        </button>

        {pip.supported && (
          <button
            type="button"
            class={`icon-btn masthead__pip ${pip.open ? 'is-active' : ''}`}
            aria-label={pip.open ? 'Close the corner window' : 'Float in a corner window'}
            aria-pressed={pip.open}
            title={pip.open ? 'Close the corner window' : 'Float in a corner window'}
            onClick={handlePip}
          >
            <IconPip size={20} />
          </button>
        )}

        <button
          type="button"
          class="icon-btn masthead__how-icon"
          aria-label="How it works"
          title="How it works"
          onClick={() => controller.openModal('how')}
        >
          <IconQuestion size={20} />
        </button>
        <button
          type="button"
          class="btn btn--quiet masthead__how-text"
          onClick={() => controller.openModal('how')}
        >
          How it works
        </button>
        <button
          type="button"
          class="icon-btn"
          aria-label="Settings"
          title="Settings"
          onClick={() => controller.openModal('settings')}
        >
          <IconSettings size={20} />
        </button>
      </nav>
    </header>
  );
}
