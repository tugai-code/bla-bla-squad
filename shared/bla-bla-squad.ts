export type SocketId = string;
export type ParticipantRole = 'host' | 'guest';
export type ConnectionPhase =
  | 'idle'
  | 'hosting'
  | 'joining'
  | 'connected'
  | 'reconnecting'
  | 'error';
export type TransmissionMode = 'open' | 'ptt' | 'voice';
export type ThemeMode = 'dark' | 'light' | 'system';

export interface ParticipantState {
  id: SocketId;
  name: string;
  color: string;
  role: ParticipantRole;
  muted: boolean;
  deafened: boolean;
  speaking: boolean;
}

export interface RoomSnapshot {
  hostId: SocketId | null;
  participants: ParticipantState[];
}

export interface JoinRoomRequest {
  code: string;
  name: string;
  color: string;
  role: ParticipantRole;
}

export interface JoinedRoom {
  selfId: SocketId;
  room: RoomSnapshot;
}

export interface ProfileUpdate {
  name: string;
  color: string;
}

export interface SessionDescriptionPayload {
  from: SocketId;
  type: 'offer' | 'answer';
  sdp: string;
}

export interface IceCandidatePayload {
  from: SocketId;
  candidate: string;
  sdpMid: string | null;
  sdpMLineIndex: number | null;
}

export interface VoiceStateUpdate {
  muted: boolean;
  deafened: boolean;
  speaking: boolean;
}

export interface ClientToServerEvents {
  'room:join': (request: JoinRoomRequest) => void;
  'room:leave': () => void;
  'call:ready': () => void;
  'webrtc:offer': (description: Omit<SessionDescriptionPayload, 'from'>) => void;
  'webrtc:answer': (description: Omit<SessionDescriptionPayload, 'from'>) => void;
  'webrtc:ice': (candidate: Omit<IceCandidatePayload, 'from'>) => void;
  'voice:state': (state: VoiceStateUpdate) => void;
  'profile:update': (profile: ProfileUpdate) => void;
}

export interface ServerToClientEvents {
  'room:joined': (joined: JoinedRoom) => void;
  'room:state': (room: RoomSnapshot) => void;
  'room:error': (message: string) => void;
  'room:closed': (reason: string) => void;
  'call:start': (payload: { initiatorId: SocketId }) => void;
  'webrtc:offer': (description: SessionDescriptionPayload) => void;
  'webrtc:answer': (description: SessionDescriptionPayload) => void;
  'webrtc:ice': (candidate: IceCandidatePayload) => void;
}

export type SignalingSocket = import('socket.io-client').Socket<
  ServerToClientEvents,
  ClientToServerEvents
>;

export const DEFAULT_SIGNALING_PORT = 45820;
export const MAX_PARTICIPANTS = 2;
export const DEFAULT_ROOM_CODE_LENGTH = 6;
