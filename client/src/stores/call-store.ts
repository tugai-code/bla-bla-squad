import { invoke } from '@tauri-apps/api/core';
import { io } from 'socket.io-client';
import { create } from 'zustand';
import type {
  ConnectionPhase,
  JoinRoomRequest,
  RoomSnapshot,
  SignalingSocket,
} from '@bla-bla-squad/shared';
import { AudioEngine } from '@/lib/audio';
import { addDiagnostic } from '@/lib/diagnostics';
import { isMicrophoneOpen } from '@/lib/transmission';
import { isTauri } from '@/lib/settings';
import { publishOverlay, setRoomActive, syncOverlayVisibility } from '@/lib/tauri';
import { WebRTCManager, type MediaConnectionState } from '@/lib/webrtc';
import { useSettingsStore } from './settings-store';

interface HostInfo {
  code: string;
  port: number;
  addresses: string[];
}

interface CallState {
  phase: ConnectionPhase;
  mediaState: MediaConnectionState;
  selfId: string | null;
  room: RoomSnapshot | null;
  roomCode: string;
  hostAddress: string;
  hostAddresses: string[];
  isHost: boolean;
  muted: boolean;
  deafened: boolean;
  pushToTalkActive: boolean;
  voiceDetected: boolean;
  speaking: boolean;
  inputLevel: number;
  remoteStream: MediaStream | null;
  remoteVolume: number;
  error: string | null;
  audioWarning: string | null;
  testingAudio: boolean;
  createRoom: () => Promise<void>;
  joinRoom: (address: string, code: string) => Promise<void>;
  leaveRoom: () => Promise<void>;
  setMuted: (muted: boolean) => void;
  setDeafened: (deafened: boolean) => void;
  setPushToTalkActive: (active: boolean) => void;
  setRemoteVolume: (volume: number) => void;
  restartAudio: () => Promise<void>;
  toggleAudioTest: () => Promise<void>;
  clearError: () => void;
}

let socket: SignalingSocket | null = null;
let webRTC: WebRTCManager | null = null;
let audioEngine: AudioEngine | null = null;
let remoteAudio: HTMLAudioElement | null = null;
let remoteAudioContext: AudioContext | null = null;
let remoteGain: GainNode | null = null;
let remoteWebAudio = false;
let joinRequest: JoinRoomRequest | null = null;

type AudioContextWithSink = AudioContext & {
  setSinkId: (sinkId: string) => Promise<void>;
};
let session = 0;
let leaving = false;
let lastPublishedVoice = '';

export const useCallStore = create<CallState>((set, get) => ({
  phase: 'idle',
  mediaState: 'waiting',
  selfId: null,
  room: null,
  roomCode: '',
  hostAddress: '',
  hostAddresses: [],
  isHost: false,
  muted: false,
  deafened: false,
  pushToTalkActive: false,
  voiceDetected: false,
  speaking: false,
  inputLevel: 0,
  remoteStream: null,
  remoteVolume: 1,
  error: null,
  audioWarning: null,
  testingAudio: false,

  createRoom: async () => {
    const settings = useSettingsStore.getState().settings;
    await get().leaveRoom();
    const currentSession = ++session;
    set({ phase: 'hosting', isHost: true, error: null, audioWarning: null });
    try {
      let info: HostInfo = {
        code: import.meta.env.VITE_DEV_ROOM_CODE ?? '123456',
        port: settings.network.port,
        addresses: ['127.0.0.1'],
      };
      if (isTauri()) info = await invoke<HostInfo>('start_host', { port: settings.network.port, hostName: settings.profile.name });
      set({ roomCode: info.code, hostAddress: `127.0.0.1:${info.port}`, hostAddresses: info.addresses });
      await startAudio(set, get);
      if (currentSession !== session) return;
      await connect(`http://127.0.0.1:${info.port}`, {
        code: info.code,
        name: settings.profile.name,
        color: settings.profile.color,
        role: 'host',
      }, set, get);
      await syncOverlayVisibility(settings.overlay.visible);
      await publishCurrentOverlay();
    } catch (error) {
      await reportConnectionError(error, set, get);
    }
  },

  joinRoom: async (address, code) => {
    const settings = useSettingsStore.getState().settings;
    await get().leaveRoom();
    const currentSession = ++session;
    set({ phase: 'joining', isHost: false, roomCode: code, error: null, audioWarning: null });
    try {
      const endpoint = normalizeEndpoint(address, settings.network.port);
      await startAudio(set, get);
      if (currentSession !== session) return;
      await connect(endpoint, {
        code,
        name: settings.profile.name,
        color: settings.profile.color,
        role: 'guest',
      }, set, get);
      set({ hostAddress: address });
      useSettingsStore.getState().updateSection('network', {
        ...settings.network,
        lastHost: address,
      });
      await syncOverlayVisibility(settings.overlay.visible);
      await publishCurrentOverlay();
    } catch (error) {
      await reportConnectionError(error, set, get);
    }
  },

  leaveRoom: async () => {
    leaving = true;
    session++;
    const wasHost = get().isHost;
    socket?.emit('room:leave');
    socket?.disconnect();
    socket = null;
    webRTC?.close();
    webRTC = null;
    audioEngine?.stop();
    audioEngine = null;
    joinRequest = null;
    lastPublishedVoice = '';
    detachRemoteAudio();
    if (wasHost && isTauri()) await invoke('stop_host').catch(() => undefined);
    await setRoomActive(false).catch(() => undefined);
    await syncOverlayVisibility(false).catch(() => undefined);
    set({
      phase: 'idle', mediaState: 'waiting', selfId: null, room: null, roomCode: '',
      hostAddress: '', hostAddresses: [], isHost: false, muted: false, deafened: false,
      pushToTalkActive: false, voiceDetected: false, speaking: false, inputLevel: 0,
      remoteStream: null, remoteVolume: 1, testingAudio: false,
    });
    await publishCurrentOverlay();
    leaving = false;
  },

  setMuted: (muted) => {
    set({ muted });
    applyTransmission(set, get);
  },
  setDeafened: (deafened) => {
    set({ deafened });
    applyTransmission(set, get);
  },
  setPushToTalkActive: (pushToTalkActive) => {
    if (get().pushToTalkActive === pushToTalkActive) return;
    set({ pushToTalkActive });
    applyTransmission(set, get);
  },
  setRemoteVolume: (volume) => {
    set({ remoteVolume: Math.min(2, Math.max(0, volume)) });
    applyRemoteVolume();
  },

  restartAudio: async () => {
    try {
      await startAudio(set, get);
      webRTC?.setLocalStream(audioEngine?.stream ?? null);
      applyTransmission(set, get);
    } catch (error) {
      set({ audioWarning: readableError(error) });
    }
  },

  toggleAudioTest: async () => {
    if (get().testingAudio) {
      audioEngine?.stop();
      audioEngine = null;
      set({ testingAudio: false, inputLevel: 0 });
      return;
    }
    if (get().selfId) return;
    try {
      await startAudio(set, get);
      set({ testingAudio: Boolean(audioEngine) });
      applyMicrophoneMonitoring();
    } catch (error) {
      set({ audioWarning: readableError(error) });
    }
  },

  clearError: () => set({ error: null }),
}));

async function startAudio(
  set: (partial: Partial<CallState>) => void,
  get: () => CallState,
) {
  audioEngine?.stop();
  const settings = useSettingsStore.getState().settings.audio;
  audioEngine = new AudioEngine({
    onLevel: (inputLevel) => set({ inputLevel }),
    onVoice: (voiceDetected) => {
      set({ voiceDetected });
      applyTransmission(set, get);
    },
    onWarning: (audioWarning) => {
      set({ audioWarning });
      addDiagnostic('warning', audioWarning);
    },
    onDeviceEnded: () => {
      if (!audioEngine || (!get().selfId && !get().testingAudio)) return;
      const settingsStore = useSettingsStore.getState();
      settingsStore.updateSection('audio', { ...settingsStore.settings.audio, inputId: 'default' });
      set({ audioWarning: 'Микрофон отключён; выбрано системное устройство' });
      void get().restartAudio();
    },
  });
  try {
    try {
      await audioEngine.start(settings);
    } catch (error) {
      if (settings.inputId === 'default' || !isMissingInputDevice(error)) throw error;
      const audio = { ...settings, inputId: 'default' };
      const audioWarning = 'Выбранный микрофон недоступен; используется системное устройство';
      useSettingsStore.getState().updateSection('audio', audio);
      set({ audioWarning });
      addDiagnostic('warning', audioWarning);
      await audioEngine.start(audio);
    }
    audioEngine.update(useSettingsStore.getState().settings.audio);
    applyMicrophoneMonitoring();
  } catch (error) {
    const audioWarning = `Микрофон недоступен: ${readableError(error)}. Вы можете только слушать.`;
    audioEngine.stop();
    audioEngine = null;
    set({ audioWarning });
    addDiagnostic('warning', audioWarning);
  }
}

async function connect(
  endpoint: string,
  request: JoinRoomRequest,
  set: (partial: Partial<CallState>) => void,
  get: () => CallState,
) {
  joinRequest = request;
  const connection: SignalingSocket = io(endpoint, {
    transports: ['polling', 'websocket'],
    reconnection: true,
    reconnectionAttempts: 10,
    reconnectionDelay: 500,
    reconnectionDelayMax: 1500,
    timeout: 6000,
  });
  socket = connection;
  webRTC = new WebRTCManager(connection, {
    onRemoteStream: (stream) => {
      set({ remoteStream: stream });
      attachRemoteAudio(stream, set);
    },
    onStateChange: (mediaState) => {
      set({ mediaState });
      void publishCurrentOverlay();
    },
    onError: (message) => {
      set({ error: message });
      addDiagnostic('error', message);
    },
  });
  webRTC.setLocalStream(audioEngine?.stream ?? null);

  connection.on('room:state', (room) => {
    const previous = get().room;
    const previousRemote = previous?.participants.find((participant) => participant.id !== get().selfId);
    const nextRemote = room.participants.find((participant) => participant.id !== get().selfId);
    if (previousRemote && (!nextRemote || nextRemote.id !== previousRemote.id)) {
      webRTC?.resetPeer();
      set({ remoteVolume: 1 });
    }
    set({ room });
    void publishCurrentOverlay();
  });
  connection.on('room:joined', ({ selfId, room }) => {
    set({ selfId, room, phase: 'connected', error: null });
    addDiagnostic('info', `Подключено к комнате как ${selfId}`);
    void setRoomActive(true);
    void publishCurrentOverlay();
  });
  connection.on('call:start', ({ initiatorId }) => {
    const state = get();
    const remote = state.room?.participants.find((participant) => participant.id !== state.selfId);
    if (!remote || !state.selfId) return;
    if (state.selfId === initiatorId) {
      void webRTC?.initiate(remote.id).catch(() => {
        set({ error: 'Не удалось начать прямое WebRTC-соединение' });
      });
    }
  });
  connection.on('room:error', (message) => {
    set({ error: message });
    addDiagnostic('error', message);
  });
  connection.on('room:closed', (reason) => set({ error: reason }));
  connection.on('disconnect', () => {
    if (!leaving) {
      set({ phase: 'reconnecting', mediaState: 'waiting', speaking: false });
      void publishCurrentOverlay();
    }
  });
  connection.on('connect', () => {
    if (joinRequest) connection.emit('room:join', joinRequest);
  });
  connection.io.on('reconnect_failed', () => {
    set({ phase: 'error', error: 'Не удалось переподключиться за 15 секунд' });
  });

  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error('Хост не ответил. Проверьте адрес, порт и Windows Firewall.'));
    }, 7000);
    const joined = () => { cleanup(); resolve(); };
    const failed = (error: unknown) => { cleanup(); reject(new Error(readableError(error))); };
    const roomError = (message: string) => { cleanup(); reject(new Error(message)); };
    const cleanup = () => {
      clearTimeout(timeout);
      connection.off('room:joined', joined);
      connection.off('connect_error', failed);
      connection.off('room:error', roomError);
    };
    connection.on('room:joined', joined);
    connection.on('connect_error', failed);
    connection.on('room:error', roomError);
  });
}

function applyTransmission(
  set: (partial: Partial<CallState>) => void,
  get: () => CallState,
) {
  const state = get();
  const settings = useSettingsStore.getState().settings;
  const open = isMicrophoneOpen({
    muted: state.muted,
    deafened: state.deafened,
    mode: settings.transmission.mode,
    pushToTalkActive: state.pushToTalkActive,
    voiceDetected: state.voiceDetected,
  });
  const speaking = open && state.voiceDetected;
  webRTC?.setMicrophoneEnabled(open);
  applyRemoteVolume();
  if (speaking !== state.speaking) set({ speaking });
  const voice = { muted: state.muted, deafened: state.deafened, speaking };
  const serialized = JSON.stringify(voice);
  if (socket && serialized !== lastPublishedVoice) {
    socket.emit('voice:state', voice);
    lastPublishedVoice = serialized;
  }
  void publishCurrentOverlay();
}

function attachRemoteAudio(
  stream: MediaStream | null,
  set: (partial: Partial<CallState>) => void,
) {
  detachRemoteAudio();
  if (!stream) return;
  const audio = new Audio();
  const context = new AudioContext();
  const source = context.createMediaStreamSource(stream);
  remoteAudio = audio;
  remoteAudioContext = context;
  remoteGain = context.createGain();
  remoteWebAudio = typeof (context as Partial<AudioContextWithSink>).setSinkId === 'function';
  source.connect(remoteGain);
  remoteGain.connect(context.destination);
  audio.srcObject = stream;
  audio.autoplay = true;
  applyRemoteAudioSettings();
  const play = () => audio.play().catch(() => {
    set({ audioWarning: 'Нажмите в окне, чтобы разрешить воспроизведение' });
  });
  void context.resume().then(play).catch(() => {
    set({ audioWarning: 'Не удалось запустить обработку звука собеседника' });
  });
}

function detachRemoteAudio() {
  if (remoteAudio) {
    remoteAudio.pause();
    remoteAudio.srcObject = null;
  }
  remoteAudio = null;
  remoteGain?.disconnect();
  remoteGain = null;
  if (remoteAudioContext && remoteAudioContext.state !== 'closed') {
    void remoteAudioContext.close();
  }
  remoteAudioContext = null;
  remoteWebAudio = false;
}

export function applyTransmissionSettings() {
  applyTransmission(useCallStore.setState, useCallStore.getState);
}

export function applyMicrophoneMonitoring() {
  const testing = useCallStore.getState().testingAudio;
  const inRoom = Boolean(useCallStore.getState().selfId);
  const enabled = (testing || inRoom) && useSettingsStore.getState().settings.audio.monitor;
  audioEngine?.setMonitoring(enabled);
}

export function applyLiveAudioSettings() {
  const audio = useSettingsStore.getState().settings.audio;
  audioEngine?.update(audio);
}

export function applyLiveProfileSettings() {
  const profile = useSettingsStore.getState().settings.profile;
  const name = profile.name.trim();
  if (joinRequest) joinRequest = { ...joinRequest, name: profile.name, color: profile.color };
  if (!name || !socket || !useCallStore.getState().selfId) return;
  socket.emit('profile:update', { name, color: profile.color });
  if (useCallStore.getState().isHost && isTauri()) {
    void invoke('set_host_name', { hostName: name }).catch(() => undefined);
  }
}

function applyRemoteVolume() {
  if (!remoteAudio || !remoteGain || !remoteAudioContext) return;
  const { audio } = useSettingsStore.getState().settings;
  const state = useCallStore.getState();
  const volume = state.deafened ? 0 : audio.outputVolume * state.remoteVolume;
  remoteAudio.volume = remoteWebAudio ? 0 : Math.min(1, volume);
  remoteGain.gain.setTargetAtTime(remoteWebAudio ? volume : 0, remoteAudioContext.currentTime, 0.02);
}

export function applyRemoteAudioSettings() {
  applyRemoteVolume();
  if (!remoteAudio) return;
  const { audio } = useSettingsStore.getState().settings;
  const sinkId = audio.outputId === 'default' ? '' : audio.outputId;
  if (remoteWebAudio && remoteAudioContext) {
    void (remoteAudioContext as AudioContextWithSink).setSinkId(sinkId).catch(() => {
      useCallStore.setState({ audioWarning: 'Не удалось выбрать устройство вывода' });
    });
  } else if ('setSinkId' in remoteAudio) {
    void remoteAudio.setSinkId(sinkId).catch(() => {
      useCallStore.setState({ audioWarning: 'Не удалось выбрать устройство вывода' });
    });
  }
}

async function publishCurrentOverlay() {
  const state = useCallStore.getState();
  await publishOverlay({
    active: Boolean(state.selfId),
    phase: state.mediaState,
    selfId: state.selfId,
    participants: state.room?.participants ?? [],
  }).catch(() => undefined);
}

function normalizeEndpoint(address: string, defaultPort: number): string {
  const value = address.trim();
  if (!/^\d{1,3}(\.\d{1,3}){3}(:\d{1,5})?$/.test(value)) {
    throw new Error('Введите IPv4-адрес, например 192.168.1.20:45820');
  }
  return `http://${value.includes(':') ? value : `${value}:${defaultPort}`}`;
}

async function reportConnectionError(
  error: unknown,
  set: (partial: Partial<CallState>) => void,
  get: () => CallState,
) {
  const message = readableError(error);
  addDiagnostic('error', message);
  if (get().isHost && isTauri()) await invoke('stop_host').catch(() => undefined);
  socket?.disconnect();
  socket = null;
  webRTC?.close();
  webRTC = null;
  audioEngine?.stop();
  audioEngine = null;
  detachRemoteAudio();
  set({ phase: 'error', error: message, mediaState: 'waiting', remoteStream: null });
}

function isMissingInputDevice(error: unknown) {
  return error instanceof DOMException && ['NotFoundError', 'DevicesNotFoundError', 'OverconstrainedError'].includes(error.name);
}

function readableError(error: unknown) {
  if (error instanceof Error) return error.message;
  return String(error);
}
