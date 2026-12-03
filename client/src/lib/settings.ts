import { invoke } from '@tauri-apps/api/core';
import type { ThemeMode, TransmissionMode } from '@bla-bla-squad/shared';

export interface AppSettings {
  version: 1;
  profile: {
    name: string;
    color: string;
  };
  appearance: {
    theme: ThemeMode;
  };
  audio: {
    inputId: string;
    outputId: string;
    inputGain: number;
    outputVolume: number;
    monitor: boolean;
    rnnoise: boolean;
    browserNoiseSuppression: boolean;
    echoCancellation: boolean;
    autoGainControl: boolean;
    vadSensitivity: number;
    vadHoldMs: number;
  };
  transmission: {
    mode: TransmissionMode;
    pushToTalk: string;
  };
  hotkeys: {
    mute: string;
    deafen: string;
    overlay: string;
  };
  overlay: {
    visible: boolean;
    scale: number;
    opacity: number;
    x: number | null;
    y: number | null;
  };
  network: {
    port: number;
    lastHost: string;
  };
}

export const DEFAULT_SETTINGS: AppSettings = {
  version: 1,
  profile: { name: 'Пользователь', color: '#7c6cf2' },
  appearance: { theme: 'dark' },
  audio: {
    inputId: 'default',
    outputId: 'default',
    inputGain: 1,
    outputVolume: 1,
    monitor: false,
    rnnoise: true,
    browserNoiseSuppression: false,
    echoCancellation: true,
    autoGainControl: false,
    vadSensitivity: 0.62,
    vadHoldMs: 450,
  },
  transmission: { mode: 'open', pushToTalk: '' },
  hotkeys: {
    mute: 'Control+Shift+M',
    deafen: 'Control+Shift+D',
    overlay: 'Control+Shift+O',
  },
  overlay: { visible: true, scale: 1, opacity: 0.94, x: null, y: null },
  network: { port: 45820, lastHost: '' },
};

export function isTauri(): boolean {
  return '__TAURI_INTERNALS__' in window;
}

export function mergeSettings(value: Partial<AppSettings> | null): AppSettings {
  if (!value || value.version !== 1) return structuredClone(DEFAULT_SETTINGS);
  return {
    ...structuredClone(DEFAULT_SETTINGS),
    ...value,
    profile: { ...DEFAULT_SETTINGS.profile, ...value.profile },
    appearance: { ...DEFAULT_SETTINGS.appearance, ...value.appearance },
    audio: { ...DEFAULT_SETTINGS.audio, ...value.audio },
    transmission: { ...DEFAULT_SETTINGS.transmission, ...value.transmission },
    hotkeys: { ...DEFAULT_SETTINGS.hotkeys, ...value.hotkeys },
    overlay: { ...DEFAULT_SETTINGS.overlay, ...value.overlay },
    network: { ...DEFAULT_SETTINGS.network, ...value.network },
  };
}

export async function loadSettings(): Promise<AppSettings> {
  if (isTauri()) {
    return mergeSettings(await invoke<AppSettings | null>('load_settings'));
  }
  const value = localStorage.getItem('bla-bla-squad.settings')
    ?? localStorage.getItem('lanvoice.settings');
  return mergeSettings(value ? (JSON.parse(value) as AppSettings) : null);
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  if (isTauri()) {
    await invoke('save_settings', { settings });
    return;
  }
  localStorage.setItem('bla-bla-squad.settings', JSON.stringify(settings));
}
