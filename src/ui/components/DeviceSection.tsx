import { controller } from '../../app/controller';
import { useAppState, type PeerView } from '../../app/store';
import { formatTrustDate } from '../../trust/trust';
import {
  DeviceIcon,
  IconCheck,
  IconLock,
  IconPlus,
  IconQr,
  IconShield,
  IconWifiOff,
} from '../icons';

const PEER_STATE_LABEL: Record<PeerView['state'], string> = {
  connected: 'Line open',
  connecting: 'Knocking…',
  disconnected: 'Reconnecting…',
  discovered: 'Spotted…',
};

function peerStatus(peer: PeerView): string {
  if (peer.state === 'connected') {
    if (peer.auth === 'pending') return 'Verifying identity…';
    return peer.source === 'offline' ? 'Paired directly' : 'Line open';
  }
  return PEER_STATE_LABEL[peer.state];
}

export function DeviceSection() {
  const identity = useAppState((state) => state.identity);
  const peers = useAppState((state) => state.peers);
  const selectedPeerId = useAppState((state) => state.selectedPeerId);
  const room = useAppState((state) => state.room);
  const signaling = useAppState((state) => state.signaling);
  const booted = useAppState((state) => state.booted);

  const relayText = signaling.online
    ? `${signaling.connected} of ${signaling.total} relays up`
    : room.status === 'offline'
      ? 'Relays unreachable'
      : 'Finding relays…';

  return (
    <section class="section" aria-labelledby="devices-title">
      <div class="section__head">
        <h2 class="section__title" id="devices-title">
          <span class="section__num">01</span> Devices on this line
        </h2>
        <span class="section__meta">
          <span class={`dot dot--${room.status}`} aria-hidden="true" />
          {relayText}
        </span>
      </div>

      {room.notice && (
        <div class="banner banner--note" role="status">
          <p>{room.notice}</p>
          <button type="button" class="btn btn--small btn--ghost" onClick={() => controller.openModal('room')}>
            Room details
          </button>
        </div>
      )}

      {booted && room.status === 'offline' && (
        <div class="banner banner--warn" role="status">
          <IconWifiOff size={19} />
          <p>
            The signaling relays can’t be reached. Devices already connected keep working. To add a device
            without internet, pair directly.
          </p>
          <button type="button" class="btn btn--small btn--primary" onClick={() => controller.openModal('offline')}>
            Pair offline
          </button>
        </div>
      )}

      <ul class="devices">
        <li class="device device--self">
          <span class="device__tag">This device</span>
          <span class="device__icon">
            <DeviceIcon kind={identity.kind} size={25} />
          </span>
          <span class="device__info">
            <span class="device__name">{identity.name}</span>
            <span class="device__status">Ready to send &amp; receive</span>
          </span>
        </li>

        {peers.map((peer) => {
          const verified = peer.state === 'connected' && peer.auth === 'verified';
          const selected = selectedPeerId === peer.id && verified;
          const canTrust = verified && peer.identityId !== null && peer.trust !== 'trusted';
          const trustTitle =
            peer.trustExpiresAt !== null ? `Trusted until ${formatTrustDate(peer.trustExpiresAt)}` : 'Trusted device';
          return (
            <li class="peer-card" key={peer.id}>
              <button
                type="button"
                class={`device device--peer device--${peer.state} ${selected ? 'is-selected' : ''}`}
                aria-pressed={selected}
                disabled={!verified}
                title={
                  verified
                    ? `Send to ${peer.name}`
                    : peer.state === 'connected'
                      ? `${peer.name}: verifying identity…`
                      : `${peer.name}: ${PEER_STATE_LABEL[peer.state]}`
                }
                onClick={() => controller.selectPeer(peer.id)}
              >
                {selected && (
                  <span class="device__tick">
                    <IconCheck size={13} /> Sending to
                  </span>
                )}
                <span class="device__icon">
                  <DeviceIcon kind={peer.kind} size={25} />
                </span>
                <span class="device__info">
                  <span class="device__name">{peer.name}</span>
                  <span class="device__status">
                    <span
                      class={`dot dot--${verified ? 'online' : 'connecting'}`}
                      aria-hidden="true"
                    />
                    {peerStatus(peer)}
                  </span>
                  {verified && peer.trust && (
                    <span
                      class={`device__trust device__trust--${peer.trust}`}
                      title={peer.trust === 'trusted' ? trustTitle : undefined}
                    >
                      <IconShield size={12} />
                      {peer.trust === 'trusted'
                        ? 'Trusted'
                        : peer.trust === 'expired'
                          ? 'Trust expired'
                          : 'New device'}
                    </span>
                  )}
                </span>
              </button>
              {canTrust && (
                <button
                  type="button"
                  class="peer-card__trust"
                  aria-label={
                    peer.trust === 'expired'
                      ? `Renew trust for ${peer.name} for 30 days`
                      : `Trust ${peer.name} for 30 days`
                  }
                  onClick={() => controller.trustPeer(peer.id)}
                >
                  <IconShield size={13} />
                  {peer.trust === 'expired' ? 'Renew trust' : 'Trust device'}
                </button>
              )}
            </li>
          );
        })}

        <li>
          <button type="button" class="device device--invite" onClick={() => controller.openModal('room')}>
            <span class="device__icon">
              <IconPlus size={24} />
            </span>
            <span class="device__info">
              <span class="device__name">Invite a device</span>
              <span class="device__status">Code, link or QR</span>
            </span>
          </button>
        </li>
      </ul>

      {peers.length === 0 && (
        <div class="listening">
          <div class="listening__art" aria-hidden="true">
            <span class="listening__ring" />
            <span class="listening__ring listening__ring--delay" />
            <span class="listening__core" />
          </div>
          <div class="listening__copy">
            <p class="listening__title">
              {!booted || room.status === 'connecting'
                ? 'Looking around your network…'
                : 'Listening for another device.'}
            </p>
            <p class="listening__text">
              Open Wireless Move on your other device and join the same Wi-Fi. It should appear here on its
              own.
            </p>
          </div>
          <div class="listening__actions">
            <button type="button" class="btn btn--ghost btn--small" onClick={() => controller.openModal('room')}>
              <IconQr size={16} /> Room code &amp; QR
            </button>
            <button type="button" class="btn btn--quiet btn--small" onClick={() => controller.openModal('offline')}>
              <IconLock size={15} /> No internet? Pair offline
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
