import { useSyncExternalStore } from "react";

/**
 * Playback that carries on after leaving the matter page. When the casefile player is
 * unmounted mid-playback it hands its place here; the mini player picks it up, and hands it
 * back when the same recording's player is shown again.
 */
export type MiniAudio = {
  audioUrl: string;
  audioRecordingId?: string;
  caseId?: string;
  title?: string;
  startAt: number;
  duration?: number;
  expiresAt: Date | null;
  litigationHold?: boolean;
};

let current: MiniAudio | null = null;
/** Where the mini player had got to, read back when the full player takes over. */
let position: { time: number; playing: boolean } | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const miniAudio = {
  get: () => current,
  start(next: MiniAudio) {
    current = next;
    position = { time: next.startAt, playing: true };
    emit();
  },
  report(time: number, playing: boolean) {
    position = { time, playing };
  },
  /** The full player for this recording is back: take the place and close the mini player. */
  takeOver(audioRecordingId: string | undefined, audioUrl: string | null): { time: number; playing: boolean } | null {
    if (!current) return null;
    const same = audioRecordingId ? current.audioRecordingId === audioRecordingId : current.audioUrl === audioUrl;
    if (!same) return null;
    const at = position ?? { time: current.startAt, playing: false };
    current = null;
    position = null;
    emit();
    return at;
  },
  close() {
    current = null;
    position = null;
    emit();
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
};

export function useMiniAudio(): MiniAudio | null {
  return useSyncExternalStore(miniAudio.subscribe, miniAudio.get, miniAudio.get);
}
