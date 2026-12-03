import { emit } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';
import type { ParticipantState, RoomSnapshot } from '@bla-bla-squad/shared';
import { isTauri } from './settings';

export interface OverlayPayload {
  active: boolean;
  phase: string;
  selfId: string | null;
  participants: ParticipantState[];
}

export async function publishOverlay(payload: OverlayPayload) {
  if (isTauri()) await emit('bla-bla-squad:overlay', payload);
}

export async function setRoomActive(active: boolean) {
  if (isTauri()) await invoke('set_room_active', { active });
}

export async function syncOverlayVisibility(visible: boolean) {
  if (isTauri()) await invoke('set_overlay_visible', { visible });
}

export function localParticipant(
  room: RoomSnapshot | null,
  selfId: string | null,
): ParticipantState | null {
  return room?.participants.find((participant) => participant.id === selfId) ?? null;
}
