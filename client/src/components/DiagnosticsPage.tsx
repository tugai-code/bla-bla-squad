import { useState, useSyncExternalStore } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { save } from '@tauri-apps/plugin-dialog';
import { CheckCircle2, Download, Info, TriangleAlert, XCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { createDiagnosticsReport, getDiagnostics, subscribeDiagnostics } from '@/lib/diagnostics';
import { isTauri } from '@/lib/settings';
import { typograf } from '@/lib/typograf';
import { useCallStore } from '@/stores/call-store';
import { useSettingsStore } from '@/stores/settings-store';

export function DiagnosticsPage() {
  const entries = useSyncExternalStore(subscribeDiagnostics, getDiagnostics);
  const settings = useSettingsStore((state) => state.settings);
  const call = useCallStore();
  const [exported, setExported] = useState(false);

  const exportArchive = async () => {
    const report = createDiagnosticsReport(settings, {
      phase: call.phase,
      mediaState: call.mediaState,
      isHost: call.isHost,
      muted: call.muted,
      deafened: call.deafened,
      audioWarning: call.audioWarning,
      error: call.error,
    });
    const filename = `bla-bla-squad-diagnostics-${new Date().toISOString().replaceAll(':', '-')}.zip`;
    if (isTauri()) {
      const path = await save({ defaultPath: filename, filters: [{ name: 'ZIP', extensions: ['zip'] }] });
      if (!path) return;
      await invoke('export_diagnostics', { path, files: [
        { name: 'diagnostics.json', contents: report },
        { name: 'settings.json', contents: JSON.stringify(settings, null, 2) },
        { name: 'README.txt', contents: 'Bla-Bla Squad diagnostics. Audio and room codes are not recorded.' },
      ] });
    } else {
      const url = URL.createObjectURL(new Blob([report], { type: 'application/json' }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename.replace('.zip', '.json');
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    setExported(true);
    setTimeout(() => setExported(false), 1800);
  };

  const checks = [
    { label: 'Режим', value: isTauri() ? 'Tauri desktop' : 'Браузерная разработка', ok: true },
    { label: 'Secure context', value: String(window.isSecureContext), ok: window.isSecureContext },
    { label: 'Web Audio', value: 'AudioContext' in window ? 'Доступен' : 'Недоступен', ok: 'AudioContext' in window },
    { label: 'WebRTC', value: 'RTCPeerConnection' in window ? 'Доступен' : 'Недоступен', ok: 'RTCPeerConnection' in window },
    { label: 'Signaling', value: call.phase, ok: call.phase !== 'error' },
    { label: 'WebRTC media', value: call.mediaState, ok: call.mediaState !== 'failed' },
  ];

  return (
    <div className="mx-auto w-full max-w-4xl space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b pb-5">
        <div><h1 className="text-xl font-semibold">{typograf('Диагностика')}</h1><p className="mt-2 text-sm text-muted-foreground">{typograf('Локальные события без записи аудио, телеметрии и кодов комнат.')}</p></div>
        <Button className="gap-2" onClick={() => void exportArchive()}>{exported ? <CheckCircle2 /> : <Download />}{exported ? 'Экспортировано' : 'Экспорт ZIP'}</Button>
      </header>
      <div className="grid gap-x-6 gap-y-5 border-b pb-8 sm:grid-cols-2 lg:grid-cols-3">
        {checks.map((check) => <div key={check.label} className="flex items-center gap-3">{check.ok ? <CheckCircle2 className="size-5 shrink-0 text-emerald-500" /> : <XCircle className="size-5 shrink-0 text-destructive" />}<div><div className="text-xs text-muted-foreground">{typograf(check.label)}</div><div className="mt-0.5 text-sm font-medium">{typograf(check.value)}</div></div></div>)}
      </div>
      <section className="space-y-5">
        <header className="space-y-2">
          <h2 className="text-xl font-semibold">{typograf('Журнал событий')}</h2>
          <p className="text-sm text-muted-foreground">{typograf('Хранятся последние 300 записей текущего запуска.')}</p>
        </header>
        <div className="max-h-80 space-y-2 overflow-auto border-y py-3 font-mono text-xs">
          {entries.length === 0 && <div className="flex items-center gap-2 py-8 text-muted-foreground"><Info className="size-4" />{typograf('Событий пока нет')}</div>}
          {entries.map((entry, index) => <div key={`${entry.timestamp}-${index}`} className="flex items-start gap-2">{entry.level === 'error' ? <XCircle className="mt-0.5 size-3.5 shrink-0 text-destructive" /> : entry.level === 'warning' ? <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-amber-500" /> : <Info className="mt-0.5 size-3.5 shrink-0 text-blue-500" />}<span className="text-muted-foreground">{new Date(entry.timestamp).toLocaleTimeString()}</span><Badge variant="outline">{entry.level}</Badge><span className="min-w-0 flex-1 break-words">{typograf(entry.message)}</span></div>)}
        </div>
      </section>
    </div>
  );
}
