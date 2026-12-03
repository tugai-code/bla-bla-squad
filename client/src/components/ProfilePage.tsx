import { RotateCcw, UserRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useSettingsStore } from '@/stores/settings-store';
import { typograf } from '@/lib/typograf';

export function ProfilePage() {
  const { settings, updateSection, resetSections } = useSettingsStore();
  return (
    <div className="mx-auto w-full max-w-4xl">
      <section className="space-y-6">
        <header className="space-y-2 border-b pb-5">
          <h1 className="text-xl font-semibold">{typograf('Профиль')}</h1>
          <p className="text-sm text-muted-foreground">{typograf('Это имя и цвет увидит собеседник в комнате и оверлее.')}</p>
        </header>
        <div className="flex items-center gap-4 border-b pb-6">
          <img src="/bla-bla-squad-icon.svg" alt={typograf('Аватар по умолчанию')} className="size-16 rounded-full" />
          <div className="min-w-0"><div className="truncate font-medium">{settings.profile.name || typograf('Без имени')}</div><div className="mt-1 text-xs text-muted-foreground">{typograf('Локальный профиль без аккаунта')}</div></div>
        </div>
        <div className="space-y-2 border-b pb-6">
          <Label htmlFor="profile-name">Отображаемое имя</Label>
          <Input id="profile-name" maxLength={32} value={settings.profile.name} onChange={(event) => updateSection('profile', { ...settings.profile, name: event.target.value })} />
        </div>
        <div className="flex items-center justify-between gap-4 border-b pb-6">
          <Label htmlFor="profile-color">Цвет участника</Label>
          <Input id="profile-color" className="h-10 w-24 p-1" type="color" value={settings.profile.color} onChange={(event) => updateSection('profile', { ...settings.profile, color: event.target.value })} />
        </div>
        <div className="flex flex-wrap justify-between gap-3">
          <Button variant="ghost" className="gap-2 text-muted-foreground" onClick={() => resetSections(['profile'])}><RotateCcw />Сбросить профиль</Button>
        </div>
        <p className="flex items-center gap-2 text-xs text-muted-foreground"><UserRound className="size-3.5" />{typograf('Изменения сохраняются автоматически и сразу видны всем участникам текущей комнаты.')}</p>
      </section>
    </div>
  );
}
