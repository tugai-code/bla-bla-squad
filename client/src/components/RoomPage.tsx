import { useCallback, useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import {
  ArrowLeft,
  Check,
  Copy,
  Headphones,
  Mic,
  MicOff,
  PhoneOff,
  Plus,
  Radio,
  RefreshCw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { isTauri } from '@/lib/settings';
import { typograf } from '@/lib/typograf';
import { Status, StatusIndicator, StatusLabel } from '@/components/kibo-ui/status';
import { ParticipantAvatar } from './ParticipantAvatar';
import { useCallStore } from '@/stores/call-store';
import { useSettingsStore } from '@/stores/settings-store';
import brandLogo from '@/assets/bla-bla-squad.svg';

interface DiscoveredRoom {
  hostName: string;
  address: string;
  port: number;
}

export function RoomPage() {
  const call = useCallStore();
  const settings = useSettingsStore((state) => state.settings);
  const [address, setAddress] = useState(settings.network.lastHost);
  const [code, setCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [rooms, setRooms] = useState<DiscoveredRoom[]>([]);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState('');
  const [joining, setJoining] = useState(false);
  const active = Boolean(call.selfId);
  const busy = call.phase === 'hosting' || call.phase === 'joining';

  const scanRooms = useCallback(async () => {
    if (!isTauri()) return;
    setScanning(true);
    setScanError('');
    try {
      setRooms(await invoke<DiscoveredRoom[]>('scan_rooms'));
    } catch (error) {
      setScanError(String(error));
    } finally {
      setScanning(false);
    }
  }, []);

  useEffect(() => {
    if (!active) void scanRooms();
  }, [active, scanRooms]);

  const copyCode = async () => {
    await navigator.clipboard.writeText(call.roomCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const roomList = (
    <aside className="flex w-64 shrink-0 flex-col border-r bg-card/60 pb-16">
      <div className="border-b p-4">
        <h1 className="text-lg font-semibold">{typograf('Комнаты')}</h1>
        <div className="mt-4 grid gap-2">
          <Button
            className="w-full gap-2"
            disabled={busy}
            onClick={() => {
              setJoining(false);
              void call.createRoom();
            }}
          >
            <Plus />{call.phase === 'hosting' ? 'Создание…' : 'Создать комнату'}
          </Button>
          <Button variant="secondary" className="w-full gap-2" disabled={busy} onClick={() => setJoining(true)}>
            <ArrowLeft className="rotate-135" />Подключиться
          </Button>
        </div>
      </div>
      <div className="flex items-center justify-between px-4 pb-2 pt-4">
        <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{typograf('Доступные комнаты')}</h2>
        <Button type="button" variant="ghost" size="icon-sm" title={typograf('Сканировать снова')} aria-label={typograf('Сканировать снова')} disabled={scanning || !isTauri()} onClick={() => void scanRooms()}>
          <RefreshCw className={scanning ? 'animate-spin' : ''} />
        </Button>
      </div>
      <div className="flex-1 overflow-y-auto px-2 pb-4">
        {scanning && <p className="px-2 py-3 text-xs text-muted-foreground">{typograf('Сканируем локальную сеть…')}</p>}
        {!scanning && rooms.length === 0 && (
          <div className="flex flex-col items-center gap-3 px-4 py-10 text-center text-muted-foreground">
            <Radio className="size-5" />
            <p className="text-xs leading-5">{typograf('Комнаты не найдены.')}<br />{typograf('Создайте свою или подключитесь по адресу.')}</p>
          </div>
        )}
        {rooms.map((room) => (
          <button
            type="button"
            key={`${room.address}:${room.port}`}
            className="flex w-full flex-col gap-1 rounded-lg border border-transparent px-3 py-2.5 text-left transition-colors hover:bg-accent"
            onClick={() => {
              setAddress(`${room.address}:${room.port}`);
              setJoining(true);
            }}
          >
            <span className="text-sm font-medium">{room.hostName}</span>
            <code className="text-[10px] text-muted-foreground">{room.address}:{room.port}</code>
          </button>
        ))}
        {scanError && <p className="px-2 py-3 text-xs text-destructive">{scanError}</p>}
      </div>
    </aside>
  );

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      {roomList}
      <main className="flex min-w-0 flex-1 flex-col overflow-y-auto">
        {call.error && <div className="m-6 mb-0 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">{typograf(call.error)}</div>}
        {active ? (
          <ActiveRoom copied={copied} copyCode={copyCode} />
        ) : joining ? (
          <div className="flex flex-1 items-center justify-center p-8">
            <div className="w-full max-w-md">
              <Card>
                <CardHeader>
                  <div className="mb-2 flex items-center gap-3">
                    <Button variant="ghost" size="icon-sm" title={typograf('Назад')} aria-label={typograf('Назад')} onClick={() => setJoining(false)}>
                      <ArrowLeft />
                    </Button>
                    <CardTitle>Подключиться к комнате</CardTitle>
                  </div>
                  <CardDescription>Введите адрес хоста и код, который сообщил создатель комнаты.</CardDescription>
                </CardHeader>
                <CardContent>
                  <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void call.joinRoom(address, code); }}>
                    <div className="space-y-2">
                      <Label htmlFor="host">Адрес хоста</Label>
                      <Input id="host" value={address} onChange={(event) => setAddress(event.target.value)} placeholder="192.168.1.20:45820" required />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="code">Код комнаты</Label>
                      <Input id="code" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="000000" inputMode="numeric" pattern="\d{6}" required />
                    </div>
                    <Button type="submit" className="w-full gap-2" disabled={busy}>
                      <Volume2 />{call.phase === 'joining' ? 'Подключение…' : 'Подключиться'}
                    </Button>
                  </form>
                </CardContent>
              </Card>
              <AudioNotice />
            </div>
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
            <img src={brandLogo} alt="Bla-Bla Squad" className="h-32 w-64 object-contain" />
            <h2 className="mt-7 text-3xl font-semibold tracking-tight">{typograf('Давай начнём?')}</h2>
            <p className="mt-3 max-w-sm text-sm leading-6 text-muted-foreground">{typograf('Создайте голосовую комнату или подключитесь к другу по локальной сети — без интернета и внешних серверов.')}</p>
            <AudioNotice />
          </div>
        )}
      </main>
    </div>
  );
}

function ActiveRoom({ copied, copyCode }: { copied: boolean; copyCode: () => Promise<void> }) {
  const call = useCallStore();
  const settings = useSettingsStore((state) => state.settings);
  const local = call.room?.participants.find((participant) => participant.id === call.selfId);
  const remote = call.room?.participants.find((participant) => participant.id !== call.selfId);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 p-8">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="mb-2 flex items-center gap-3">
            <h1 className="text-2xl font-semibold">{typograf('Голосовая комната')}</h1>
            <Status status={call.mediaState === 'connected' ? 'online' : call.mediaState === 'failed' ? 'offline' : 'degraded'}>
              <StatusIndicator />
              <StatusLabel>
                {call.mediaState === 'connected' ? 'Прямое соединение' : remote ? 'Подключение…' : 'Ожидание собеседника'}
              </StatusLabel>
            </Status>
          </div>
          <p className="text-sm text-muted-foreground">{typograf('Только вы и один собеседник. Медиа не проходит через внешний сервер.')}</p>
        </div>
        {call.isHost && (
          <Button variant="outline" className="gap-2" onClick={() => void copyCode()}>
            {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
            Код {call.roomCode}
          </Button>
        )}
      </div>

      {call.isHost && call.hostAddresses.length > 0 && (
        <Card className="border-primary/25 bg-primary/5">
          <CardContent className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-5 text-sm">
            <span className="text-muted-foreground">{typograf('Адреса для второго ПК:')}</span>
            {call.hostAddresses.map((host) => (
              <code key={host} className="rounded-md bg-background px-2 py-1">{host}:{settings.network.port}</code>
            ))}
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {[local, remote].map((participant, index) => {
          const isRemote = Boolean(participant && participant.id === remote?.id);
          const card = (
            <Card
              key={participant?.id ?? (index === 0 ? 'local' : 'empty')}
              className={`${participant?.speaking ? 'border-emerald-500/50' : ''} ${isRemote ? 'cursor-context-menu' : ''}`}
              title={isRemote ? typograf('ПКМ: громкость собеседника') : undefined}
            >
              <CardContent className="flex min-h-44 flex-col items-center justify-center gap-4 pt-6 text-center">
                {participant ? (
                  <>
                    <ParticipantAvatar participant={participant} />
                    <div>
                      <div className="font-medium">{participant.name}{participant.id === call.selfId ? typograf(' (вы)') : ''}</div>
                      <div className="mt-1 flex items-center justify-center gap-2 text-xs text-muted-foreground">
                        {participant.muted || participant.deafened ? <MicOff className="size-3.5" /> : <Mic className="size-3.5" />}
                        {typograf(participant.speaking ? 'Говорит' : participant.muted ? 'Микрофон выключен' : 'В комнате')}
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex size-16 items-center justify-center rounded-2xl border border-dashed text-muted-foreground">
                      <Radio className="size-6" />
                    </div>
                    <p className="text-sm text-muted-foreground">{typograf('Ожидаем второго участника')}</p>
                  </>
                )}
              </CardContent>
            </Card>
          );
          if (!isRemote) return card;
          return (
            <ContextMenu key={participant?.id}>
              <ContextMenuTrigger asChild>{card}</ContextMenuTrigger>
              <ContextMenuContent
                className="w-64"
                onPointerDown={(event) => event.stopPropagation()}
                onKeyDown={(event) => {
                  if (event.key !== 'Escape') event.stopPropagation();
                }}
              >
                <div className="space-y-4 p-2">
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex items-center gap-2 text-sm font-medium"><Volume2 className="size-4" />{typograf('Громкость')}</span>
                    <span className="text-sm tabular-nums text-muted-foreground">{Math.round(call.remoteVolume * 100)}%</span>
                  </div>
                  <Slider
                    aria-label={typograf('Громкость собеседника')}
                    value={[call.remoteVolume * 100]}
                    min={0}
                    max={200}
                    step={1}
                    onValueChange={(values) => call.setRemoteVolume(values[0] / 100)}
                  />
                  <div className="flex justify-between text-[10px] text-muted-foreground"><span>0%</span><span>100%</span><span>200%</span></div>
                </div>
              </ContextMenuContent>
            </ContextMenu>
          );
        })}
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-center justify-center gap-3 pt-6">
          <Button variant={call.muted ? 'destructive' : 'secondary'} className="min-w-36 gap-2" onClick={() => call.setMuted(!call.muted)}>
            {call.muted ? <MicOff /> : <Mic />}{call.muted ? 'Включить микрофон' : 'Выключить микрофон'}
          </Button>
          <Button variant={call.deafened ? 'destructive' : 'secondary'} className="min-w-32 gap-2" onClick={() => call.setDeafened(!call.deafened)}>
            {call.deafened ? <VolumeX /> : <Headphones />}{call.deafened ? 'Включить звук' : 'Заглушить'}
          </Button>
          <Button variant="destructive" className="gap-2" onClick={() => void call.leaveRoom()}>
            <PhoneOff />Покинуть комнату
          </Button>
        </CardContent>
      </Card>
      <AudioNotice />
    </div>
  );
}

function AudioNotice() {
  const warning = useCallStore((state) => state.audioWarning);
  if (!warning) return null;
  return <div className="mt-5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-600 dark:text-amber-400">{typograf(warning)}</div>;
}
