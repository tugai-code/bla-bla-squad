import type {
  IceCandidatePayload,
  SessionDescriptionPayload,
  SignalingSocket,
  SocketId,
} from '@bla-bla-squad/shared';

export type MediaConnectionState = 'waiting' | 'connecting' | 'connected' | 'failed';

interface WebRTCCallbacks {
  onRemoteStream: (stream: MediaStream | null) => void;
  onStateChange: (state: MediaConnectionState) => void;
  onError: (message: string) => void;
}

export class WebRTCManager {
  private peer: RTCPeerConnection | null = null;
  private localStream: MediaStream | null = null;
  private remoteId: SocketId | null = null;
  private pendingCandidates: IceCandidatePayload[] = [];
  private retryCount = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly socket: SignalingSocket,
    private readonly callbacks: WebRTCCallbacks,
  ) {
    socket.on('webrtc:offer', this.handleOffer);
    socket.on('webrtc:answer', this.handleAnswer);
    socket.on('webrtc:ice', this.handleIce);
  }

  setLocalStream(stream: MediaStream | null) {
    this.localStream = stream;
    const track = stream?.getAudioTracks()[0] ?? null;
    if (this.peer) {
      for (const sender of this.peer.getSenders()) {
        if (sender.track?.kind === 'audio' || (!sender.track && track)) {
          void sender.replaceTrack(track);
        }
      }
      if (track) {
        this.peer.getTransceivers().forEach((transceiver) => {
          if (transceiver.receiver.track.kind === 'audio') transceiver.direction = 'sendrecv';
        });
      }
    }
  }

  setMicrophoneEnabled(enabled: boolean) {
    this.localStream?.getAudioTracks().forEach((track) => {
      track.enabled = enabled;
    });
  }

  async initiate(remoteId: SocketId) {
    this.remoteId = remoteId;
    const peer = this.createPeer();
    const offer = await peer.createOffer();
    await peer.setLocalDescription(offer);
    this.socket.emit('webrtc:offer', { type: 'offer', sdp: offer.sdp ?? '' });
  }

  resetPeer() {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.peer?.close();
    this.peer = null;
    this.remoteId = null;
    this.pendingCandidates = [];
    this.callbacks.onRemoteStream(null);
    this.callbacks.onStateChange('waiting');
  }

  close() {
    this.socket.off('webrtc:offer', this.handleOffer);
    this.socket.off('webrtc:answer', this.handleAnswer);
    this.socket.off('webrtc:ice', this.handleIce);
    this.resetPeer();
    this.localStream = null;
  }

  private createPeer(): RTCPeerConnection {
    this.peer?.close();
    const peer = new RTCPeerConnection({ iceServers: [] });
    this.peer = peer;
    this.pendingCandidates = [];
    const localTrack = this.localStream?.getAudioTracks()[0];
    if (localTrack && this.localStream) {
      peer.addTrack(localTrack, this.localStream);
    } else {
      peer.addTransceiver('audio', { direction: 'recvonly' });
    }

    peer.onicecandidate = (event) => {
      if (peer !== this.peer || !event.candidate) return;
      this.socket.emit('webrtc:ice', {
        candidate: event.candidate.candidate,
        sdpMid: event.candidate.sdpMid,
        sdpMLineIndex: event.candidate.sdpMLineIndex,
      });
    };
    peer.ontrack = (event) => {
      if (peer === this.peer) this.callbacks.onRemoteStream(event.streams[0] ?? null);
    };
    peer.onconnectionstatechange = () => {
      if (peer !== this.peer) return;
      if (peer.connectionState === 'connected') {
        this.retryCount = 0;
        this.callbacks.onStateChange('connected');
      } else if (peer.connectionState === 'failed') {
        this.callbacks.onStateChange('failed');
        this.scheduleRetry();
      } else if (peer.connectionState === 'disconnected') {
        this.callbacks.onStateChange('connecting');
      } else if (peer.connectionState === 'closed') {
        this.callbacks.onStateChange('waiting');
      }
    };
    peer.oniceconnectionstatechange = () => {
      if (peer !== this.peer) return;
      if (peer.iceConnectionState === 'checking') this.callbacks.onStateChange('connecting');
      if (peer.iceConnectionState === 'failed') {
        this.callbacks.onStateChange('failed');
        this.scheduleRetry();
      }
    };
    this.callbacks.onStateChange('connecting');
    return peer;
  }

  private readonly handleOffer = async (description: SessionDescriptionPayload) => {
    try {
      this.remoteId = description.from;
      const peer = this.createPeer();
      await peer.setRemoteDescription(description);
      await this.flushCandidates();
      const answer = await peer.createAnswer();
      await peer.setLocalDescription(answer);
      this.socket.emit('webrtc:answer', { type: 'answer', sdp: answer.sdp ?? '' });
    } catch {
      this.callbacks.onError('Не удалось принять WebRTC-предложение');
    }
  };

  private readonly handleAnswer = async (description: SessionDescriptionPayload) => {
    try {
      if (!this.peer || this.peer.signalingState !== 'have-local-offer') return;
      await this.peer.setRemoteDescription(description);
      await this.flushCandidates();
    } catch {
      this.callbacks.onError('Не удалось подтвердить WebRTC-соединение');
    }
  };

  private readonly handleIce = async (payload: IceCandidatePayload) => {
    try {
      if (!this.peer || !this.peer.remoteDescription) {
        this.pendingCandidates.push(payload);
        return;
      }
      await this.peer.addIceCandidate(payload);
    } catch {
      this.callbacks.onError('Не удалось добавить сетевой кандидат WebRTC');
    }
  };

  private async flushCandidates() {
    const candidates = this.pendingCandidates;
    this.pendingCandidates = [];
    for (const candidate of candidates) {
      await this.peer?.addIceCandidate(candidate);
    }
  }

  private scheduleRetry() {
    if (!this.remoteId || this.retryTimer || this.retryCount >= 4) return;
    const remoteId = this.remoteId;
    const delay = Math.min(1500, 400 * 2 ** this.retryCount);
    this.retryCount++;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.initiate(remoteId).catch(() => {
        this.callbacks.onError('Не удалось восстановить прямое соединение');
      });
    }, delay);
  }
}
