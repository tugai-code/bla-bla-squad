import { create } from 'zustand';
import {
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  type AppSettings,
} from '@/lib/settings';

interface SettingsState {
  settings: AppSettings;
  loaded: boolean;
  saving: boolean;
  error: string | null;
  load: () => Promise<void>;
  replace: (settings: AppSettings) => void;
  updateSection: <K extends keyof AppSettings>(section: K, value: AppSettings[K]) => void;
  reset: () => void;
  resetSections: (sections: (keyof AppSettings)[]) => void;
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;

export const useSettingsStore = create<SettingsState>((set, get) => ({
  settings: structuredClone(DEFAULT_SETTINGS),
  loaded: false,
  saving: false,
  error: null,
  load: async () => {
    if (get().loaded) return;
    try {
      const settings = await loadSettings();
      set({ settings, loaded: true, error: null });
    } catch (error) {
      set({ loaded: true, error: String(error) });
    }
  },
  replace: (settings) => {
    set({ settings, saving: true });
    scheduleSave(settings, set);
  },
  updateSection: (section, value) => {
    const settings = { ...get().settings, [section]: value };
    set({ settings, saving: true });
    scheduleSave(settings, set);
  },
  reset: () => {
    const settings = structuredClone(DEFAULT_SETTINGS);
    set({ settings, saving: true });
    scheduleSave(settings, set);
  },
  resetSections: (sections) => {
    const settings = { ...get().settings };
    for (const section of sections) {
      Object.assign(settings, { [section]: structuredClone(DEFAULT_SETTINGS[section]) });
    }
    set({ settings, saving: true });
    scheduleSave(settings, set);
  },
}));

function scheduleSave(
  settings: AppSettings,
  set: (partial: Partial<SettingsState>) => void,
) {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    void saveSettings(settings)
      .then(() => set({ saving: false, error: null }))
      .catch((error) => set({ saving: false, error: String(error) }));
  }, 250);
}
