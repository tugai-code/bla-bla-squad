import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, mergeSettings } from './settings';

describe('settings migration', () => {
  it('fills fields missing from an older partial configuration', () => {
    const settings = mergeSettings({ version: 1, profile: { name: 'Alice', color: '#000000' } });
    expect(settings.profile.name).toBe('Alice');
    expect(settings.audio).toEqual(DEFAULT_SETTINGS.audio);
    expect(settings.network.port).toBe(45820);
    expect(settings.audio.vadHoldMs).toBe(450);
  });

  it('rejects an unsupported schema without retaining its values', () => {
    const settings = mergeSettings({ version: 2 } as never);
    expect(settings).toEqual(DEFAULT_SETTINGS);
  });

  it('does not contain room credentials', () => {
    expect(JSON.stringify(DEFAULT_SETTINGS)).not.toMatch(/roomCode|roomPassword|lastCode/);
  });
});
