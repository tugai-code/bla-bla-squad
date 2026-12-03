import { describe, expect, it } from 'vitest';
import { VoiceActivityDetector } from './vad';

describe('VoiceActivityDetector', () => {
  it('requires sustained input to start and sustained silence to stop', () => {
    const vad = new VoiceActivityDetector({ sensitivity: 0.6, attackMs: 100, releaseMs: 300 });
    expect(vad.update(0.2, 0)).toBe(false);
    expect(vad.update(0.2, 50)).toBe(false);
    expect(vad.update(0.2, 110)).toBe(true);
    expect(vad.update(0, 150)).toBe(true);
    expect(vad.update(0, 400)).toBe(true);
    expect(vad.update(0, 460)).toBe(false);
  });

  it('does not react to low background noise', () => {
    const vad = new VoiceActivityDetector({ sensitivity: 0.6 });
    for (let time = 0; time <= 1000; time += 50) {
      expect(vad.update(0.002, time)).toBe(false);
    }
  });

  it('detects quiet speech at the default sensitivity', () => {
    const vad = new VoiceActivityDetector({ sensitivity: 0.62, attackMs: 100 });
    expect(vad.update(0.012, 0)).toBe(false);
    expect(vad.update(0.012, 110)).toBe(true);
  });

  it('updates the silence hold time without restarting detection', () => {
    const vad = new VoiceActivityDetector({ sensitivity: 0.62, attackMs: 0, releaseMs: 450 });
    expect(vad.update(0.2, 0)).toBe(true);
    vad.setReleaseMs(100);
    expect(vad.update(0, 50)).toBe(true);
    expect(vad.update(0, 160)).toBe(false);
    vad.setReleaseMs(0);
    expect(vad.update(0.2, 200)).toBe(true);
    expect(vad.update(0, 250)).toBe(false);
  });

  it('can be reset while speaking', () => {
    const vad = new VoiceActivityDetector({ sensitivity: 1, attackMs: 0 });
    expect(vad.update(0.2, 0)).toBe(true);
    vad.reset();
    expect(vad.update(0, 1000)).toBe(false);
  });
});
