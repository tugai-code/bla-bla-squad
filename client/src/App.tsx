import { useEffect, useState } from 'react';
import { emit, listen } from '@tauri-apps/api/event';
import { AppErrorBoundary } from '@/components/AppErrorBoundary';
import { LoadingScreen } from '@/components/LoadingScreen';
import { RoomPage } from '@/components/RoomPage';
import { SettingsPage } from '@/components/SettingsPage';
import { UserPanel } from '@/components/UserPanel';
import { Button } from '@/components/ui/button';
import { useHotkeys } from '@/hooks/useHotkeys';
import { cn } from '@/lib/utils';
import { isTauri } from '@/lib/settings';
import { syncOverlayVisibility } from '@/lib/tauri';
import { typograf } from '@/lib/typograf';
import { applyLiveProfileSettings, useCallStore } from '@/stores/call-store';
import { useSettingsStore } from '@/stores/settings-store';

type Page = 'room' | 'settings';

export default function App() {
  const [page, setPage] = useState<Page>('room');
  const { settings, loaded, load, error } = useSettingsStore();
  const selfId = useCallStore((state) => state.selfId);
  useHotkeys();

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const apply = () => {
      const dark = settings.appearance.theme === 'dark' || (
        settings.appearance.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches
      );
      document.documentElement.classList.toggle('dark', dark);
    };
    apply();
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [settings.appearance.theme]);

  useEffect(() => {
    void syncOverlayVisibility(settings.overlay.visible && Boolean(selfId));
    if (isTauri()) void emit('bla-bla-squad:settings', settings);
  }, [settings, selfId]);

  useEffect(() => {
    applyLiveProfileSettings();
  }, [settings.profile.name, settings.profile.color]);

  useEffect(() => {
    if (!isTauri()) return;
    const positionListener = listen<{ x: number; y: number }>('bla-bla-squad:overlay-position', (event) => {
      const store = useSettingsStore.getState();
      store.updateSection('overlay', { ...store.settings.overlay, ...event.payload });
    });
    const actionListener = listen<string>('bla-bla-squad:overlay-action', (event) => {
      const call = useCallStore.getState();
      if (event.payload === 'mute') call.setMuted(!call.muted);
      if (event.payload === 'deafen') call.setDeafened(!call.deafened);
      if (event.payload === 'leave') void call.leaveRoom();
    });
    return () => {
      void positionListener.then((dispose) => dispose());
      void actionListener.then((dispose) => dispose());
    };
  }, []);

  if (!loaded) return <LoadingScreen />;

  return (
    <div className="relative flex h-screen overflow-hidden bg-background">
      <aside className="flex w-[72px] shrink-0 flex-col items-center border-r border-white/5 bg-[#121118] px-3 py-4">
        <nav className="flex flex-col items-center gap-3" aria-label={typograf('Основная навигация')}>
          <Button
            variant="ghost"
            size="icon"
            title={typograf('Комнаты')}
            aria-label={typograf('Комнаты')}
            aria-pressed={page === 'room'}
            className={cn(
              'size-12 rounded-xl bg-[#201F3C] text-white hover:bg-[#201F3C] hover:text-white',
              page === 'room' && 'ring-2 ring-[#8b7cf6]',
            )}
            onClick={() => setPage('room')}
          >
            <img src="/bla-bla-squad-icon.svg" alt="" className="size-9" />
          </Button>
        </nav>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        {error && <div className="m-4 mb-0 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-2 text-xs text-destructive">{typograf(error)}</div>}
        <AppErrorBoundary key={page} onRecover={() => setPage('room')}>
          {page === 'room' ? <RoomPage /> : <SettingsPage />}
        </AppErrorBoundary>
      </div>
      <UserPanel onOpenSettings={() => setPage('settings')} />
    </div>
  );
}
