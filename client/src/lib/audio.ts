import { VoiceActivityDetector } from './vad';
import type { AppSettings } from './settings';

interface AudioCallbacks {
  onLevel: (level: number) => void;
  onVoice: (speaking: boolean) => void;
  onWarning: (message: string) => void;
  onDeviceEnded: () => void;
}

export class AudioEngine {
  private context: AudioContext | null = null;
  private capture: MediaStream | null = null;
  private output: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private gain: GainNode | null = null;
  private monitorGain: GainNode | null = null;
  private worklet: AudioWorkletNode | null = null;
  private vad: VoiceActivityDetector | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private processingSignature = '';
  private settingsRevision = 0;
  private processingQueue: Promise<void> = Promise.resolve();

  constructor(private readonly callbacks: AudioCallbacks) {}

  get stream(): MediaStream | null {
    return this.output;
  }

  async start(settings: AppSettings['audio']): Promise<MediaStream | null> {
    this.stop();
    const constraints: MediaTrackConstraints = {
      channelCount: 1,
      echoCancellation: settings.echoCancellation,
      noiseSuppression: settings.rnnoise ? false : settings.browserNoiseSuppression,
      autoGainControl: settings.autoGainControl,
    };
    if (settings.inputId !== 'default') constraints.deviceId = { exact: settings.inputId };
    this.capture = await navigator.mediaDevices.getUserMedia({ audio: constraints, video: false });
    this.capture.getAudioTracks()[0]?.addEventListener('ended', () => this.callbacks.onDeviceEnded());
    this.context = new AudioContext({ sampleRate: 48000 });
    await this.context.resume();

    this.source = this.context.createMediaStreamSource(this.capture);
    this.gain = this.context.createGain();
    this.gain.gain.value = settings.inputGain;
    const analyser = this.context.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.35;
    const destination = this.context.createMediaStreamDestination();
    this.source.connect(this.gain);
    this.gain.connect(analyser);
    analyser.connect(destination);
    this.monitorGain = this.context.createGain();
    this.monitorGain.gain.value = 0;
    analyser.connect(this.monitorGain);
    this.monitorGain.connect(this.context.destination);
    this.output = destination.stream;

    this.processingSignature = processingSettingsKey(settings);
    await this.configureProcessing(settings, this.settingsRevision);
    this.vad = new VoiceActivityDetector({
      sensitivity: settings.vadSensitivity,
      releaseMs: settings.vadHoldMs,
    });
    const samples = new Float32Array(analyser.fftSize);
    this.pollTimer = setInterval(() => {
      if (!this.vad || this.context?.state !== 'running') return;
      analyser.getFloatTimeDomainData(samples);
      let energy = 0;
      for (const sample of samples) energy += sample * sample;
      const level = Math.sqrt(energy / samples.length);
      this.callbacks.onLevel(level);
      this.callbacks.onVoice(this.vad.update(level, performance.now()));
    }, 50);
    return this.output;
  }

  update(settings: AppSettings['audio']) {
    this.setGain(settings.inputGain);
    this.vad?.setSensitivity(settings.vadSensitivity);
    this.vad?.setReleaseMs(settings.vadHoldMs);
    const signature = processingSettingsKey(settings);
    if (signature === this.processingSignature) return;
    this.processingSignature = signature;
    const revision = ++this.settingsRevision;
    this.processingQueue = this.processingQueue.then(async () => {
      if (revision !== this.settingsRevision) return;
      await this.configureProcessing(settings, revision);
    });
  }

  setSensitivity(sensitivity: number) {
    this.vad?.setSensitivity(sensitivity);
  }

  setGain(gain: number) {
    if (this.gain && this.context) {
      this.gain.gain.setTargetAtTime(gain, this.context.currentTime, 0.02);
    }
  }

  setMonitoring(enabled: boolean) {
    if (this.monitorGain && this.context) {
      this.monitorGain.gain.setTargetAtTime(enabled ? 1 : 0, this.context.currentTime, 0.02);
    }
  }

  stop() {
    this.settingsRevision++;
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
    this.vad = null;
    const worklet = this.worklet;
    this.worklet = null;
    if (worklet) {
      worklet.onprocessorerror = null;
      worklet.port.postMessage({ type: 'close' });
      worklet.disconnect();
    }
    this.source?.disconnect();
    this.source = null;
    this.capture?.getTracks().forEach((track) => track.stop());
    this.capture = null;
    this.output?.getTracks().forEach((track) => track.stop());
    this.output = null;
    if (this.context && this.context.state !== 'closed') void this.context.close();
    this.context = null;
    this.gain = null;
    this.monitorGain = null;
    this.processingSignature = '';
    this.callbacks.onLevel(0);
    this.callbacks.onVoice(false);
  }

  private async configureProcessing(settings: AppSettings['audio'], revision: number) {
    const context = this.context;
    const capture = this.capture;
    if (!context || !capture) return;
    const useRNNoise = settings.rnnoise && context.sampleRate === 48000;
    const track = capture.getAudioTracks()[0];
    await track?.applyConstraints({
      echoCancellation: settings.echoCancellation,
      noiseSuppression: useRNNoise ? false : settings.browserNoiseSuppression,
      autoGainControl: settings.autoGainControl,
    }).catch(() => {
      if (revision === this.settingsRevision) {
        this.callbacks.onWarning('Некоторые параметры обработки не поддерживаются выбранным микрофоном');
      }
    });
    if (revision !== this.settingsRevision || context !== this.context) return;

    if (!settings.rnnoise) {
      this.disableRNNoise();
      return;
    }
    if (context.sampleRate !== 48000) {
      this.disableRNNoise();
      await this.enableBrowserNoiseFallback(revision);
      if (revision === this.settingsRevision) {
        this.callbacks.onWarning('Устройство не открыло AudioContext на 48 кГц; включён браузерный шумодав');
      }
      return;
    }
    await this.enableRNNoise(revision);
  }

  private async enableRNNoise(revision: number) {
    if (this.worklet) return;
    const context = this.context;
    const source = this.source;
    const gain = this.gain;
    if (!context || !source || !gain) return;
    try {
      await context.audioWorklet.addModule('/generated/rnnoise-worklet.js');
      if (revision !== this.settingsRevision || context !== this.context) return;
      const node = new AudioWorkletNode(context, 'bla-bla-squad-rnnoise', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        channelCount: 1,
        channelCountMode: 'explicit',
      });
      this.worklet = node;
      node.onprocessorerror = () => {
        if (this.worklet !== node) return;
        this.disableRNNoise();
        void this.enableBrowserNoiseFallback(this.settingsRevision);
        this.callbacks.onWarning('RNNoise остановился; включён браузерный шумодав');
      };
      source.disconnect(gain);
      node.connect(gain);
      source.connect(node);
    } catch {
      if (revision !== this.settingsRevision) return;
      this.disableRNNoise();
      await this.enableBrowserNoiseFallback(revision);
      if (revision === this.settingsRevision) {
        this.callbacks.onWarning('RNNoise WASM не загрузился; включён браузерный шумодав');
      }
    }
  }

  private disableRNNoise() {
    const node = this.worklet;
    if (!node) return;
    this.worklet = null;
    node.onprocessorerror = null;
    this.source?.disconnect();
    node.port.postMessage({ type: 'close' });
    node.disconnect();
    if (this.source && this.gain) this.source.connect(this.gain);
  }

  private async enableBrowserNoiseFallback(revision: number) {
    await this.capture?.getAudioTracks()[0]?.applyConstraints({ noiseSuppression: true }).catch(() => undefined);
    if (revision !== this.settingsRevision) return;
  }
}

function processingSettingsKey(settings: AppSettings['audio']) {
  return JSON.stringify({
    rnnoise: settings.rnnoise,
    browserNoiseSuppression: settings.browserNoiseSuppression,
    echoCancellation: settings.echoCancellation,
    autoGainControl: settings.autoGainControl,
  });
}

export interface AudioDeviceInfo {
  deviceId: string;
  label: string;
}

export async function listAudioDevices(): Promise<{
  inputs: AudioDeviceInfo[];
  outputs: AudioDeviceInfo[];
}> {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return {
    inputs: devices
      .filter((device) => device.kind === 'audioinput')
      .map((device) => ({ deviceId: device.deviceId, label: device.label || 'Микрофон' })),
    outputs: devices
      .filter((device) => device.kind === 'audiooutput')
      .map((device) => ({ deviceId: device.deviceId, label: device.label || 'Устройство вывода' })),
  };
}

export async function playTestTone(outputId: string) {
  const context = new AudioContext();
  const output = context.createMediaStreamDestination();
  const audio = new Audio();
  audio.srcObject = output.stream;
  if (outputId !== 'default' && 'setSinkId' in audio) {
    await audio.setSinkId(outputId);
  }
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.frequency.value = 440;
  gain.gain.setValueAtTime(0.12, context.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.65);
  oscillator.connect(gain);
  gain.connect(output);
  await audio.play();
  oscillator.start();
  oscillator.stop(context.currentTime + 0.65);
  oscillator.onended = () => {
    audio.pause();
    void context.close();
  };
}
