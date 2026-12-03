import type { TransmissionMode } from '@bla-bla-squad/shared';

export interface TransmissionState {
  muted: boolean;
  deafened: boolean;
  mode: TransmissionMode;
  pushToTalkActive: boolean;
  voiceDetected: boolean;
}

export function isMicrophoneOpen(state: TransmissionState): boolean {
  if (state.muted || state.deafened) return false;
  if (state.mode === 'open') return true;
  if (state.mode === 'ptt') return state.pushToTalkActive;
  return state.voiceDetected;
}

export function nextMuteState(
  state: Pick<TransmissionState, 'muted' | 'deafened'>,
  muted: boolean,
): Pick<TransmissionState, 'muted' | 'deafened'> {
  return { muted, deafened: state.deafened };
}

export function nextDeafenState(
  state: Pick<TransmissionState, 'muted' | 'deafened'>,
  deafened: boolean,
): Pick<TransmissionState, 'muted' | 'deafened'> {
  if (deafened) return { muted: state.muted, deafened: true };
  return { muted: state.muted, deafened: false };
}
