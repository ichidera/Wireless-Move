import type { DeviceKind } from '../core/device';
import { isDeviceKind, sanitizeDeviceName } from '../core/device';

export const SIGNAL_VERSION = 1;
export const MAX_SDP_LENGTH = 32_768;
export const MAX_CANDIDATE_LENGTH = 2048;
const MAX_ID_LENGTH = 64;

export interface HelloMessage {
  t: 'hello';
  from: string;
  name: string;
  kind: DeviceKind;
}

export interface ByeMessage {
  t: 'bye';
  from: string;
}

export interface OfferMessage {
  t: 'offer';
  from: string;
  to: string;
  sid: string;
  sdp: string;
  /** Present when this is an ICE restart renegotiation on an existing link. */
  restart?: true;
}

export interface AnswerMessage {
  t: 'answer';
  from: string;
  to: string;
  sid: string;
  sdp: string;
  /** Present when answering an ICE restart offer. */
  restart?: true;
}

export interface IceMessage {
  t: 'ice';
  from: string;
  to: string;
  sid: string;
  /** null marks the end of the candidate list. */
  candidate: RTCIceCandidateInit | null;
}

export type SignalMessage = HelloMessage | ByeMessage | OfferMessage | AnswerMessage | IceMessage;

export interface SignalEnvelope {
  v: typeof SIGNAL_VERSION;
  mid: string;
  msg: SignalMessage;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isShortString(value: unknown, maxLength = MAX_ID_LENGTH): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= maxLength;
}

function parseCandidate(value: unknown): RTCIceCandidateInit | null | undefined {
  if (value === null) return null;
  if (!isRecord(value)) return undefined;
  if (typeof value.candidate !== 'string' || value.candidate.length > MAX_CANDIDATE_LENGTH) {
    return undefined;
  }
  const init: RTCIceCandidateInit = { candidate: value.candidate };
  if (typeof value.sdpMid === 'string' && value.sdpMid.length <= 16) init.sdpMid = value.sdpMid;
  if (typeof value.sdpMLineIndex === 'number' && Number.isInteger(value.sdpMLineIndex)) {
    init.sdpMLineIndex = value.sdpMLineIndex;
  }
  return init;
}

/** Validates decrypted signaling payloads before they reach the WebRTC layer. */
export function parseSignalMessage(value: unknown): SignalMessage | null {
  if (!isRecord(value) || !isShortString(value.from)) return null;

  switch (value.t) {
    case 'hello': {
      const name = sanitizeDeviceName(value.name);
      if (!name || !isDeviceKind(value.kind)) return null;
      return { t: 'hello', from: value.from, name, kind: value.kind };
    }
    case 'bye':
      return { t: 'bye', from: value.from };
    case 'offer':
    case 'answer': {
      const { to, sid, sdp } = value;
      if (!isShortString(to) || !isShortString(sid) || !isShortString(sdp, MAX_SDP_LENGTH)) {
        return null;
      }
      if (value.restart !== undefined && typeof value.restart !== 'boolean') return null;
      const restart = value.restart === true ? ({ restart: true } as const) : {};
      return { t: value.t, from: value.from, to, sid, sdp, ...restart };
    }
    case 'ice': {
      const { to, sid } = value;
      const candidate = parseCandidate(value.candidate);
      if (!isShortString(to) || !isShortString(sid) || candidate === undefined) return null;
      return { t: 'ice', from: value.from, to, sid, candidate };
    }
    default:
      return null;
  }
}

export function parseEnvelope(value: unknown): SignalEnvelope | null {
  if (!isRecord(value) || value.v !== SIGNAL_VERSION || !isShortString(value.mid)) return null;
  const msg = parseSignalMessage(value.msg);
  if (!msg) return null;
  return { v: SIGNAL_VERSION, mid: value.mid, msg };
}
