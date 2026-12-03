import { useEffect, useRef, useState, type ReactNode } from 'react';
import { emit } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';
import { Activity, AudioLines, Download, Keyboard, Mic, MonitorUp, Network, Play, RotateCcw, Settings2, Upload, UserRound } from 'lucide-react';
import type { ThemeMode, TransmissionMode } from '@bla-bla-squad/shared';
import { DiagnosticsPage } from '@/components/DiagnosticsPage';
import { ProfilePage } from '@/components/ProfilePage';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { listAudioDevices, playTestTone, type AudioDeviceInfo } from '@/lib/audio';
import { isTauri, mergeSettings, type AppSettings } from '@/lib/settings';
import { typograf } from '@/lib/typograf';
import { cn } from '@/lib/utils';
import { applyLiveAudioSettings, applyMicrophoneMonitoring, applyRemoteAudioSettings, applyTransmissionSettings, useCallStore } from '@/stores/call-store';
import { useSettingsStore } from '@/stores/settings-store';

const settingsGroups = [
  {
    label: 'Персонализация',
    icon: UserRound,
    items: [{ id: 'profile', label: 'Профиль' }],
  },
  {
    label: 'Голос',
    icon: AudioLines,
    items: [
      { id: 'devices', label: 'Устройства' },
      { id: 'processing', label: 'Обработка' },
    ],
  },
  {
    label: 'Система',
    icon: Settings2,
    items: [
      { id: 'network', label: 'Сеть' },
      { id: 'hotkeys', label: 'Горячие клавиши' },
      { id: 'appearance', label: 'Внешний вид' },
      { id: 'configuration', label: 'Конфигурация' },
      { id: 'diagnostics', label: 'Диагностика' },
      { id: 'reset', label: 'Сброс настроек' },
    ],
  },
] as const;

type SettingsSection = (typeof settingsGroups)[number]['items'][number]['id'];

export function SettingsPage() {
  const { settings, updateSection, replace, reset } = useSettingsStore();
  const call = useCallStore();
  const importInput = useRef<HTMLInputElement>(null);
  const [section, setSection] = useState<SettingsSection>('profile');
  const [openGroup, setOpenGroup] = useState<string>('Персонализация');
  const [devices, setDevices] = useState<{ inputs: AudioDeviceInfo[]; outputs: AudioDeviceInfo[] }>({ inputs: [], outputs: [] });

  const refreshDevices = () => {
    void listAudioDevices().then(setDevices).catch(() => undefined);
  };
  useEffect(() => {
    refreshDevices();
    navigator.mediaDevices?.addEventListener('devicechange', refreshDevices);
    return () => navigator.mediaDevices?.removeEventListener('devicechange', refreshDevices);
  }, []);

  useEffect(() => {
    applyRemoteAudioSettings();
  }, [settings.audio.outputId, settings.audio.outputVolume]);

  useEffect(() => {
    applyLiveAudioSettings();
  }, [
    settings.audio.inputGain,
    settings.audio.vadSensitivity,
    settings.audio.vadHoldMs,
    settings.audio.rnnoise,
    settings.audio.browserNoiseSuppression,
    settings.audio.echoCancellation,
    settings.audio.autoGainControl,
  ]);

  useEffect(() => {
    applyMicrophoneMonitoring();
  }, [settings.audio.monitor, call.selfId, call.testingAudio]);

  useEffect(() => {
    applyTransmissionSettings();
  }, [settings.transmission.mode]);

  const exportSettings = () => downloadJson('bla-bla-squad-settings.json', settings);
  const importSettings = async (file: File | undefined) => {
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (parsed.version !== 1) throw new Error('Неподдерживаемая версия');
      replace(mergeSettings(parsed));
    } catch {
      useSettingsStore.setState({ error: 'Не удалось импортировать файл настроек' });
    }
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <aside className="flex w-64 shrink-0 flex-col border-r bg-card/60 pb-16">
        <h1 className="flex items-center gap-2 border-b px-4 py-5 text-lg font-semibold"><Settings2 className="size-5" />{typograf('Настройки')}</h1>
        <nav className="flex-1 space-y-1 overflow-y-auto p-3" aria-label={typograf('Разделы настроек')}>
          {settingsGroups.map((group) => {
            const open = openGroup === group.label;
            const contentId = `settings-group-${group.label}`;
            const activeIndex = group.items.findIndex((item) => item.id === section);
            return (
              <div key={group.label}>
                <Button
                  variant="ghost"
                  className={cn(
                    'w-full justify-start gap-2 rounded-lg px-2 text-[14px] font-medium text-muted-foreground hover:bg-transparent hover:text-foreground dark:hover:bg-transparent',
                    open && 'bg-accent text-accent-foreground hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent',
                  )}
                  aria-expanded={open}
                  aria-controls={contentId}
                  onClick={() => {
                    setOpenGroup(group.label);
                    setSection(group.items[0].id);
                  }}
                >
                  <group.icon className="size-4" />
                  {group.label}
                </Button>
                <div
                  id={contentId}
                  aria-hidden={!open}
                  className={cn(
                    'grid transition-[grid-template-rows,opacity,visibility] duration-200 ease-out',
                    open ? 'visible grid-rows-[1fr] opacity-100' : 'invisible grid-rows-[0fr] opacity-0',
                  )}
                >
                  <div className="min-h-0 overflow-hidden">
                    <div className="relative ml-4">
                      {group.items.length > 1 && <span className="absolute bottom-4 left-0 top-4 w-px bg-border/70" />}
                      <span
                        className={cn(
                          'absolute left-0 top-[10px] h-3 w-px bg-[#8b7cf6] transition-[transform,opacity] duration-200 ease-out',
                          activeIndex < 0 && 'opacity-0',
                        )}
                        style={{ transform: `translateY(${Math.max(0, activeIndex) * 32}px)` }}
                      />
                      {group.items.map((item) => (
                        <Button
                          key={item.id}
                          variant="ghost"
                          size="sm"
                          className={cn(
                            'relative h-8 w-full justify-start rounded-none px-3 text-[14px] text-muted-foreground hover:bg-transparent hover:text-foreground dark:hover:bg-transparent',
                            section === item.id && 'text-[#8b7cf6] hover:text-[#8b7cf6]',
                          )}
                          aria-pressed={section === item.id}
                          onClick={() => setSection(item.id)}
                        >
                          {item.label}
                        </Button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </nav>
      </aside>
      <main className="min-w-0 flex-1 overflow-y-auto p-8">
        {section === 'profile' && <ProfilePage />}
        {section === 'devices' && (
          <div className="mx-auto w-full max-w-4xl space-y-8">
            <SettingsCard icon={<Mic />} title="Устройства" description="Изменения микрофона применяются повторной инициализацией аудиопайплайна.">
              <SettingRow label="Микрофон">
                <Select value={settings.audio.inputId} onValueChange={(inputId) => updateSection('audio', { ...settings.audio, inputId })}>
                  <SelectTrigger className="w-72"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="default">Системное по умолчанию</SelectItem>
                    {devices.inputs.map((device) => <SelectItem key={device.deviceId} value={device.deviceId}>{device.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </SettingRow>
              <SettingRow label="Устройство вывода">
                <Select value={settings.audio.outputId} onValueChange={(outputId) => updateSection('audio', { ...settings.audio, outputId })}>
                  <SelectTrigger className="w-72"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="default">Системное по умолчанию</SelectItem>
                    {devices.outputs.map((device) => <SelectItem key={device.deviceId} value={device.deviceId}>{device.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </SettingRow>
              <ToggleRow label="Слышать себя" description="В тесте и комнате, после RNNoise и усиления. Используйте наушники, чтобы не было обратной связи" checked={settings.audio.monitor} onChange={(monitor) => updateSection('audio', { ...settings.audio, monitor })} />
              <div className="flex items-center gap-3">
                <Button variant="secondary" size="sm" className="gap-2" onClick={() => void call.toggleAudioTest()} disabled={Boolean(call.selfId)}>
                  <Activity />{call.testingAudio ? 'Остановить тест' : 'Тест микрофона'}
                </Button>
                <Button variant="outline" size="sm" className="gap-2" onClick={() => void playTestTone(settings.audio.outputId)}>
                  <Play />Тест звука
                </Button>
                <Button variant="outline" size="sm" className="gap-2" onClick={() => void call.restartAudio()}>
                  <RotateCcw />Перезапустить микрофон
                </Button>
                <div className="h-2 min-w-24 flex-1 overflow-hidden rounded-full bg-secondary">
                  <div className="level-meter h-full" style={{ width: `${Math.min(100, call.inputLevel * 700)}%` }} />
                </div>
              </div>
            </SettingsCard>
            <ResetSections sections={['audio']} />
          </div>
        )}
        {section === 'processing' && (
          <div className="mx-auto w-full max-w-4xl space-y-8">
            <SettingsCard icon={<Activity />} title="Обработка голоса" description="Изменения сразу применяются к прослушиванию и передаче собеседнику без переподключения.">
              <ToggleRow label="RNNoise ML-шумоподавление" description="Mono, 48 кГц, обработка в AudioWorklet" checked={settings.audio.rnnoise} onChange={(rnnoise) => updateSection('audio', { ...settings.audio, rnnoise })} />
              <ToggleRow label="Эхоподавление" description="Рекомендуется оставить включённым при использовании колонок" checked={settings.audio.echoCancellation} onChange={(echoCancellation) => updateSection('audio', { ...settings.audio, echoCancellation })} />
              <ToggleRow label="Браузерное шумоподавление" description="Отдельная опция при выключенном RNNoise" checked={settings.audio.browserNoiseSuppression} disabled={settings.audio.rnnoise} onChange={(browserNoiseSuppression) => updateSection('audio', { ...settings.audio, browserNoiseSuppression })} />
              <ToggleRow label="Автоматическое усиление" description="Отключено по умолчанию, чтобы избежать двойной обработки" checked={settings.audio.autoGainControl} onChange={(autoGainControl) => updateSection('audio', { ...settings.audio, autoGainControl })} />
              <SliderRow label="Усиление микрофона" value={settings.audio.inputGain} min={0} max={2} step={0.05} display={`${Math.round(settings.audio.inputGain * 100)}%`} onChange={(inputGain) => updateSection('audio', { ...settings.audio, inputGain })} />
              <SliderRow label="Громкость собеседника" value={settings.audio.outputVolume} min={0} max={1} step={0.05} display={`${Math.round(settings.audio.outputVolume * 100)}%`} onChange={(outputVolume) => updateSection('audio', { ...settings.audio, outputVolume })} />
              <SliderRow label="Чувствительность speaking/VAD" value={settings.audio.vadSensitivity} min={0.1} max={1} step={0.02} display={`${Math.round(settings.audio.vadSensitivity * 100)}%`} onChange={(vadSensitivity) => updateSection('audio', { ...settings.audio, vadSensitivity })} />
            </SettingsCard>
            <ResetSections sections={['audio']} />
          </div>
        )}
        {section === 'network' && (
          <div className="mx-auto w-full max-w-4xl space-y-8">
            <SettingsCard icon={<Network />} title="Локальная сеть" description="Автоматический поиск комнат и ручной IPv4. STUN и TURN не требуются.">
              <SettingRow label="Порт signaling">
                <Input className="w-40" type="number" min={1024} max={65535} value={settings.network.port} onChange={(event) => updateSection('network', { ...settings.network, port: Number(event.target.value) })} />
              </SettingRow>
              <p className="border-l-2 pl-3 text-sm text-muted-foreground">{typograf('По умолчанию: 45820. Правило Windows Firewall нужно только для частных сетей. Не пробрасывайте этот порт в интернет.')}</p>
            </SettingsCard>
            <ResetSections sections={['network']} />
          </div>
        )}
        {section === 'hotkeys' && (
          <div className="mx-auto w-full max-w-4xl space-y-8">
            <SettingsCard icon={<Keyboard />} title="Режим передачи" description="Mute и deafen всегда имеют приоритет над автоматической передачей и PTT.">
              <SettingRow label="Активный режим">
                <Select value={settings.transmission.mode} onValueChange={(value) => updateSection('transmission', { ...settings.transmission, mode: value as TransmissionMode })}>
                  <SelectTrigger className="w-72"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="open">Открытый микрофон</SelectItem>
                    <SelectItem value="ptt">Push-to-talk</SelectItem>
                    <SelectItem value="voice">Автоматически по голосу</SelectItem>
                  </SelectContent>
                </Select>
              </SettingRow>
              {settings.transmission.mode === 'voice' && (
                <SliderRow label="Держать микрофон после замолкания" value={settings.audio.vadHoldMs} min={0} max={2000} step={50} display={`${settings.audio.vadHoldMs} мс`} onChange={(vadHoldMs) => updateSection('audio', { ...settings.audio, vadHoldMs })} />
              )}
              <HotkeyInput label="Push-to-talk" value={settings.transmission.pushToTalk} placeholder="Не назначено" onChange={(pushToTalk) => updateSection('transmission', { ...settings.transmission, pushToTalk })} />
            </SettingsCard>
            <SettingsCard icon={<Keyboard />} title="Глобальные клавиши" description="Работают, когда Bla-Bla Squad не в фокусе. Ограничения зависят от прав активного приложения.">
              <HotkeyInput label="Микрофон" value={settings.hotkeys.mute} onChange={(mute) => updateSection('hotkeys', { ...settings.hotkeys, mute })} />
              <HotkeyInput label="Заглушить звук и микрофон" value={settings.hotkeys.deafen} onChange={(deafen) => updateSection('hotkeys', { ...settings.hotkeys, deafen })} />
              <HotkeyInput label="Показать/скрыть оверлей" value={settings.hotkeys.overlay} onChange={(overlay) => updateSection('hotkeys', { ...settings.hotkeys, overlay })} />
            </SettingsCard>
            <ResetSections sections={['transmission', 'hotkeys']} />
          </div>
        )}
        {section === 'appearance' && (
          <div className="mx-auto w-full max-w-4xl space-y-8">
            <SettingsCard icon={<UserRound />} title="Внешний вид" description="Тема применяется сразу и сохраняется на этом компьютере.">
              <SettingRow label="Тема">
                <Select value={settings.appearance.theme} onValueChange={(value) => updateSection('appearance', { theme: value as ThemeMode })}>
                  <SelectTrigger className="w-72"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="dark">Тёмная</SelectItem><SelectItem value="light">Светлая</SelectItem><SelectItem value="system">Системная</SelectItem></SelectContent>
                </Select>
              </SettingRow>
            </SettingsCard>
            <SettingsCard icon={<MonitorUp />} title="Игровой оверлей" description="Для обычных и borderless-окон. Exclusive fullscreen и защищённые поверхности не поддерживаются.">
              <ToggleRow label="Показывать во время комнаты" checked={settings.overlay.visible} onChange={(visible) => updateSection('overlay', { ...settings.overlay, visible })} />
              <SliderRow label="Масштаб" value={settings.overlay.scale} min={0.75} max={1.5} step={0.05} display={`${Math.round(settings.overlay.scale * 100)}%`} onChange={(scale) => updateSection('overlay', { ...settings.overlay, scale })} />
              <SliderRow label="Непрозрачность" value={settings.overlay.opacity} min={0.25} max={1} step={0.05} display={`${Math.round(settings.overlay.opacity * 100)}%`} onChange={(opacity) => updateSection('overlay', { ...settings.overlay, opacity })} />
              <div className="flex gap-2">
                <Button variant="secondary" disabled={!isTauri()} onClick={() => {
                  void invoke('set_overlay_visible', { visible: true });
                  void invoke('set_overlay_interactive', { interactive: true });
                  void emit('bla-bla-squad:overlay-edit', true);
                }}>Настроить положение</Button>
                <Button variant="outline" onClick={() => updateSection('overlay', { ...settings.overlay, x: null, y: null })}>Сбросить позицию</Button>
              </div>
            </SettingsCard>
            <ResetSections sections={['appearance', 'overlay']} />
          </div>
        )}
        {section === 'configuration' && (
          <div className="mx-auto w-full max-w-4xl">
            <SettingsCard icon={<Download />} title="Конфигурация" description="Можно перенести настройки на второй компьютер без ручного повторения.">
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" className="gap-2" onClick={exportSettings}><Download />Экспорт</Button>
                <Button variant="outline" className="gap-2" onClick={() => importInput.current?.click()}><Upload />Импорт</Button>
                <input ref={importInput} type="file" accept="application/json" className="hidden" onChange={(event) => void importSettings(event.target.files?.[0])} />
              </div>
            </SettingsCard>
          </div>
        )}
        {section === 'diagnostics' && <DiagnosticsPage />}
        {section === 'reset' && (
          <div className="mx-auto w-full max-w-4xl">
            <SettingsCard icon={<RotateCcw />} title="Сброс настроек" description="Удалить локальные изменения и вернуть исходные значения всех параметров.">
              <Button variant="destructive" className="gap-2" onClick={() => { if (window.confirm(typograf('Сбросить все настройки?'))) reset(); }}>
                <RotateCcw />Сбросить всё
              </Button>
            </SettingsCard>
          </div>
        )}
      </main>
    </div>
  );
}

function SettingsCard({ icon, title, description, children }: { icon: ReactNode; title: string; description: string; children: ReactNode }) {
  return (
    <section className="space-y-6 border-b pb-8 last:border-b-0 last:pb-0">
      <header className="space-y-2">
        <div className="flex items-center gap-2">
          <span className="text-muted-foreground [&_svg]:size-5">{icon}</span>
          <h2 className="text-xl font-semibold">{typograf(title)}</h2>
        </div>
        <p className="text-sm text-muted-foreground">{typograf(description)}</p>
      </header>
      <div className="space-y-5">{children}</div>
    </section>
  );
}

function SettingRow({ label, children }: { label: string; children: ReactNode }) {
  return <div className="flex flex-wrap items-center justify-between gap-3"><Label>{label}</Label>{children}</div>;
}

function ToggleRow({ label, description, checked, disabled, onChange }: { label: string; description?: string; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void }) {
  return <div className="flex items-center justify-between gap-4"><div><Label>{label}</Label>{description && <p className="mt-1 text-xs text-muted-foreground">{typograf(description)}</p>}</div><Switch checked={checked} disabled={disabled} onCheckedChange={onChange} /></div>;
}

function SliderRow({ label, value, min, max, step, display, onChange }: { label: string; value: number; min: number; max: number; step: number; display: string; onChange: (value: number) => void }) {
  return <div className="space-y-3"><div className="flex justify-between"><Label>{label}</Label><span className="text-xs text-muted-foreground">{display}</span></div><Slider value={[value]} min={min} max={max} step={step} onValueChange={(values) => onChange(values[0])} /></div>;
}

function HotkeyInput({ label, value, placeholder, onChange }: { label: string; value: string; placeholder?: string; onChange: (value: string) => void }) {
  return <SettingRow label={label}><Input className="w-72" readOnly value={value} placeholder={placeholder ? typograf(placeholder) : undefined} onKeyDown={(event) => {
    event.preventDefault();
    if (event.key === 'Escape' || event.key === 'Backspace') { onChange(''); return; }
    if (['Control', 'Shift', 'Alt', 'Meta'].includes(event.key)) return;
    const parts = [];
    if (event.ctrlKey) parts.push('Control');
    if (event.shiftKey) parts.push('Shift');
    if (event.altKey) parts.push('Alt');
    if (event.metaKey) parts.push('Super');
    parts.push(event.key.length === 1 ? event.key.toUpperCase() : event.code);
    onChange(parts.join('+'));
  }} /></SettingRow>;
}

function ResetSections({ sections }: { sections: (keyof AppSettings)[] }) {
  const resetSections = useSettingsStore((state) => state.resetSections);
  return <Button variant="ghost" size="sm" className="gap-2 text-muted-foreground" onClick={() => resetSections(sections)}><RotateCcw />Сбросить этот раздел</Button>;
}

function downloadJson(filename: string, value: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
