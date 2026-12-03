import { listen } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';
import { register, unregisterAll } from '@tauri-apps/plugin-global-shortcut';
import { useEffect } from 'react';
import { addDiagnostic } from '@/lib/diagnostics';
import { isTauri } from '@/lib/settings';
import { useCallStore } from '@/stores/call-store';
import { useSettingsStore } from '@/stores/settings-store';

let shortcutQueue: Promise<void> = Promise.resolve();

function serializeShortcuts(operation: () => Promise<void>) {
  shortcutQueue = shortcutQueue.then(operation, operation);
  return shortcutQueue;
}

export function useHotkeys() {
  const settings = useSettingsStore((state) => state.settings);

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    const bindings = [
      [settings.hotkeys.mute, () => useCallStore.getState().setMuted(!useCallStore.getState().muted)],
      [settings.hotkeys.deafen, () => useCallStore.getState().setDeafened(!useCallStore.getState().deafened)],
      [settings.hotkeys.overlay, () => {
        if (!useCallStore.getState().selfId) return;
        const store = useSettingsStore.getState();
        const visible = !store.settings.overlay.visible;
        store.updateSection('overlay', { ...store.settings.overlay, visible });
        void invoke('set_overlay_visible', { visible });
      }],
    ] as const;

    void serializeShortcuts(async () => {
      await unregisterAll();
      if (disposed) return;
      for (const [shortcut, handler] of bindings) {
        try {
          await register(shortcut, (event) => {
            if (event.state === 'Pressed') handler();
          });
        } catch (error) {
          addDiagnostic('error', `Не удалось назначить ${shortcut}: ${String(error)}`);
        }
      }
      const ptt = settings.transmission.pushToTalk;
      if (ptt && !disposed) {
        try {
          await register(ptt, (event) => {
            useCallStore.getState().setPushToTalkActive(event.state === 'Pressed');
          });
        } catch (error) {
          addDiagnostic('error', `Не удалось назначить PTT ${ptt}: ${String(error)}`);
        }
      }
    });

    return () => {
      disposed = true;
      useCallStore.getState().setPushToTalkActive(false);
      void serializeShortcuts(() => unregisterAll());
    };
  }, [settings.hotkeys, settings.transmission.pushToTalk]);

  useEffect(() => {
    if (!isTauri()) return;
    const unlisten = listen('tray:mute', () => {
      useCallStore.getState().setMuted(!useCallStore.getState().muted);
    });
    return () => {
      void unlisten.then((dispose) => dispose());
    };
  }, []);
}
