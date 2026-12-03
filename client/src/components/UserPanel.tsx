import { Headphones, Mic, MicOff, Settings2, UserRound, VolumeX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { typograf } from '@/lib/typograf';
import { useCallStore } from '@/stores/call-store';
import { useSettingsStore } from '@/stores/settings-store';

export function UserPanel({ onOpenSettings }: { onOpenSettings: () => void }) {
  const call = useCallStore();
  const profile = useSettingsStore((state) => state.settings.profile);
  const muteLabel = typograf(call.muted ? 'Включить микрофон' : 'Выключить микрофон');
  const deafenLabel = typograf(call.deafened ? 'Включить звук' : 'Заглушить звук');

  return (
    <div className="absolute bottom-0 left-0 z-10 flex h-16 w-[328px] items-center gap-2 border-r border-t bg-card px-3">
      <div
        className="flex size-9 shrink-0 items-center justify-center rounded-xl text-xs font-semibold text-white"
        style={{ backgroundColor: profile.color }}
      >
        <UserRound className="size-5" />
      </div>
      <div className="min-w-0 flex-1 truncate text-sm font-medium" title={profile.name}>
        {profile.name || typograf('Без имени')}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Button
          variant="ghost"
          size="icon-sm"
          title={muteLabel}
          aria-label={muteLabel}
          aria-pressed={call.muted}
          className={call.muted ? 'bg-destructive/15 text-destructive hover:bg-destructive/25 hover:text-destructive' : ''}
          onClick={() => call.setMuted(!call.muted)}
        >
          {call.muted ? <MicOff /> : <Mic />}
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          title={deafenLabel}
          aria-label={deafenLabel}
          aria-pressed={call.deafened}
          className={call.deafened ? 'bg-destructive/15 text-destructive hover:bg-destructive/25 hover:text-destructive' : ''}
          onClick={() => call.setDeafened(!call.deafened)}
        >
          {call.deafened ? <VolumeX /> : <Headphones />}
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          title={typograf('Настройки профиля')}
          aria-label={typograf('Настройки профиля')}
          onClick={onOpenSettings}
        >
          <Settings2 />
        </Button>
      </div>
    </div>
  );
}
