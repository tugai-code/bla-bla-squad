import { describe, expect, it } from 'vitest';
import { isMicrophoneOpen, nextDeafenState, nextMuteState } from './transmission';

const open = { muted: false, deafened: false, mode: 'open' as const, pushToTalkActive: false, voiceDetected: false };

describe('transmission policy', () => {
  it('opens the microphone in open mode', () => {
    expect(isMicrophoneOpen(open)).toBe(true);
  });

  it('requires an active key in push-to-talk mode', () => {
    expect(isMicrophoneOpen({ ...open, mode: 'ptt' })).toBe(false);
    expect(isMicrophoneOpen({ ...open, mode: 'ptt', pushToTalkActive: true })).toBe(true);
  });

  it('requires detected voice in voice mode', () => {
    expect(isMicrophoneOpen({ ...open, mode: 'voice' })).toBe(false);
    expect(isMicrophoneOpen({ ...open, mode: 'voice', voiceDetected: true })).toBe(true);
  });

  it('gives mute and deafen priority over every mode', () => {
    expect(isMicrophoneOpen({ ...open, muted: true })).toBe(false);
    expect(isMicrophoneOpen({ ...open, mode: 'ptt', pushToTalkActive: true, deafened: true })).toBe(false);
    expect(isMicrophoneOpen({ ...open, mode: 'voice', voiceDetected: true, muted: true })).toBe(false);
  });

  it('preserves the previous mute state across deafen', () => {
    const muted = nextMuteState(open, true);
    const deafened = nextDeafenState(muted, true);
    expect(deafened).toEqual({ muted: true, deafened: true });
    expect(nextDeafenState(deafened, false)).toEqual({ muted: true, deafened: false });
  });
});
