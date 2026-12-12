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

/**
 * A full player on the page: while it is scrolled out of view the mini player shows and works
 * its audio (one audio element, no second copy playing).
 */
export type AttachedAudio = {
  el: HTMLAudioElement;
  title?: string;
  caseId?: string;
  audioRecordingId?: string;
  /** The recording's length when the audio element cannot tell (e.g. browser-recorded WebM). */
  knownDuration?: number;
  inView: boolean;
};
let attached: AttachedAudio | null = null;
let attachedSnapshot: AttachedAudio | null = null;
/** Where the mini player had got to, read back when the full player takes over. */
let position: { time: number; playing: boolean } | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const miniAudio = {
  get: () => current,
  getAttached: () => attachedSnapshot,
  attach(next: Omit<AttachedAudio, "inView">) {
    attached = { ...next, inView: true };
    attachedSnapshot = { ...attached };
    emit();
  },
  setInView(el: HTMLAudioElement, inView: boolean) {
    if (!attached || attached.el !== el || attached.inView === inView) return;
    attached.inView = inView;
    attachedSnapshot = { ...attached };
    emit();
  },
  detach(el: HTMLAudioElement) {
    if (attached?.el !== el) return;
    attached = null;
    attachedSnapshot = null;
    emit();
  },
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

export function useAttachedAudio(): AttachedAudio | null {
  return useSyncExternalStore(miniAudio.subscribe, miniAudio.getAttached, miniAudio.getAttached);
}
