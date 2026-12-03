import { useEffect, useState } from 'react';
import { emit, listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { invoke } from '@tauri-apps/api/core';
import { Check, Headphones, Mic, MicOff, PhoneOff, VolumeX } from 'lucide-react';
import type { AppSettings } from '@/lib/settings';
import type { OverlayPayload } from '@/lib/tauri';
import { typograf } from '@/lib/typograf';
import { ParticipantAvatar } from './ParticipantAvatar';
import { Button } from '@/components/ui/button';
import { useSettingsStore } from '@/stores/settings-store';

export function OverlayApp() {
  const [payload, setPayload] = useState<OverlayPayload | null>(null);
  const [editing, setEditing] = useState(false);
  const settings = useSettingsStore((state) => state.settings);
  const load = useSettingsStore((state) => state.load);

  useEffect(() => {
    document.body.classList.add('overlay-window');
    void load();
    const overlayListener = listen<OverlayPayload>('bla-bla-squad:overlay', (event) => setPayload(event.payload));
    const editListener = listen<boolean>('bla-bla-squad:overlay-edit', (event) => setEditing(event.payload));
    const settingsListener = listen<AppSettings>('bla-bla-squad:settings', (event) => {
      useSettingsStore.setState({ settings: event.payload, loaded: true });
    });
    return () => {
      void overlayListener.then((dispose) => dispose());
      void editListener.then((dispose) => dispose());
      void settingsListener.then((dispose) => dispose());
    };
  }, [load]);

  useEffect(() => {
    void invoke('set_overlay_bounds', {
      x: settings.overlay.x,
      y: settings.overlay.y,
      scale: settings.overlay.scale,
    }).catch(() => undefined);
  }, [settings.overlay.scale, settings.overlay.x, settings.overlay.y]);

  const participants = payload?.participants ?? [];
  return (
    <div
      className="flex h-screen w-screen items-start justify-start"
      style={{ opacity: settings.overlay.opacity }}
      onDoubleClick={() => setEditing(true)}
    >
      <div
        className={`flex min-w-64 items-center gap-2 rounded-2xl bg-zinc-950/90 p-2 shadow-2xl backdrop-blur-xl ${editing ? 'cursor-move' : ''}`}
        style={{ transform: `scale(${settings.overlay.scale})`, transformOrigin: 'top left' }}
        onMouseDown={(event) => {
          if (editing && event.button === 0 && !(event.target as HTMLElement).closest('button')) {
            void getCurrentWindow().startDragging();
          }
        }}
      >
        {participants.map((participant) => (
          <div key={participant.id} className="flex min-w-0 flex-1 items-center gap-2 rounded-xl px-2 py-1">
            <ParticipantAvatar participant={participant} compact />
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-medium text-white">{participant.name}</div>
              <div className="text-[10px] text-zinc-400">{typograf(participant.speaking ? 'Говорит' : payload?.phase === 'connected' ? 'На связи' : 'Ожидание')}</div>
            </div>
            {(participant.muted || participant.deafened) && <MicOff className="size-3.5 text-red-400" />}
            {participant.deafened && <VolumeX className="size-3.5 text-red-400" />}
          </div>
        ))}
        {!participants.length && <span className="px-4 text-xs text-zinc-400">Bla-Bla Squad</span>}
        {editing && (
          <div className="flex shrink-0 gap-1 pl-2">
            <Button size="icon-sm" variant="ghost" title={typograf('Микрофон')} onClick={() => void emit('bla-bla-squad:overlay-action', 'mute')}><Mic /></Button>
            <Button size="icon-sm" variant="ghost" title={typograf('Заглушить')} onClick={() => void emit('bla-bla-squad:overlay-action', 'deafen')}><Headphones /></Button>
            <Button size="icon-sm" variant="ghost" title={typograf('Покинуть')} onClick={() => void emit('bla-bla-squad:overlay-action', 'leave')}><PhoneOff /></Button>
            <Button size="icon-sm" title={typograf('Готово')} onClick={() => {
              const window = getCurrentWindow();
              void Promise.all([window.outerPosition(), window.scaleFactor()]).then(([position, factor]) => {
                return emit('bla-bla-squad:overlay-position', { x: position.x / factor, y: position.y / factor });
              });
              setEditing(false);
              void invoke('set_overlay_interactive', { interactive: false });
            }}><Check /></Button>
          </div>
        )}
      </div>
    </div>
  );
}
