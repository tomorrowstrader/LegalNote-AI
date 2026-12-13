import { useEffect, useRef, useSyncExternalStore } from "react";

/**
 * One short line about LegalNote in the meeting ("LegalNote is in", "Consent recorded 14:02").
 * It slides in at the top of the meeting panel and the strip beside the call, then goes.
 * Something the solicitor must do stays until it is done (sticky), still as one line.
 * Never more than one at a time: the newest wins.
 */
export type MeetingNoticeTone = "info" | "done" | "action" | "error";
export type MeetingNotice = { id: number; key: string; text: string; tone: MeetingNoticeTone; sticky: boolean };

const SHOW_MS = 4000;
const ERROR_MS = 6000;

let current: MeetingNotice | null = null;
let nextId = 1;
let timer: ReturnType<typeof setTimeout> | null = null;
/** A live meeting is on: app pop-ups move clear of the meeting's own floating video. */
let liveMeeting = false;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((l) => l());
}
function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function showMeetingNotice(
  text: string,
  opts: { key?: string; tone?: MeetingNoticeTone; sticky?: boolean } = {},
): void {
  const key = opts.key ?? text;
  // The panel and the strip both watch the meeting: the same line twice is shown once.
  if (current && current.key === key && current.text === text) return;
  if (timer) clearTimeout(timer);
  timer = null;
  const tone = opts.tone ?? "info";
  const sticky = opts.sticky ?? false;
  current = { id: nextId++, key, text, tone, sticky };
  if (!sticky) {
    const id = current.id;
    timer = setTimeout(() => {
      if (current?.id === id) {
        current = null;
        notify();
      }
    }, tone === "error" ? ERROR_MS : SHOW_MS);
  }
  notify();
}

/** Take a notice away early, for example a sticky one once its task is done. */
export function clearMeetingNotice(key?: string): void {
  if (!current || (key && current.key !== key)) return;
  if (timer) clearTimeout(timer);
  timer = null;
  current = null;
  notify();
}

export function useMeetingNotice(): MeetingNotice | null {
  return useSyncExternalStore(subscribe, () => current, () => null);
}

export function setLiveMeetingActive(active: boolean): void {
  if (liveMeeting === active) return;
  liveMeeting = active;
  notify();
}

/** Capture panels on screen (meeting, Quick Record): pop-ups keep clear of them too. */
let capturePanels = 0;
export function registerCapturePanel(): () => void {
  capturePanels += 1;
  notify();
  return () => {
    capturePanels = Math.max(0, capturePanels - 1);
    notify();
  };
}

/** Pop-ups move to the top centre: a meeting is live, or a capture panel sits in a corner. */
export function usePopupsKeepClear(): boolean {
  return useSyncExternalStore(subscribe, () => liveMeeting || capturePanels > 0, () => false);
}

const ADMIT_KEY = "admit";
const IN_CALL = new Set(["in_call_recording", "recording_permission_allowed", "in_call_not_recording"]);

function clock(): string {
  return new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

/**
 * Turn LegalNote's state in the meeting into notices. Only changes seen while the page is open
 * are announced (a reload does not repeat "LegalNote is in"); the waiting room is always shown,
 * because the solicitor has to act on it.
 */
export function useMeetingStatusNotices(params: {
  active: boolean;
  botStatus: string | null | undefined;
  consentConfirmed: boolean | undefined;
}): void {
  const { active, botStatus, consentConfirmed } = params;
  const prev = useRef<{ botStatus: string | null | undefined; consent: boolean | undefined } | null>(null);

  useEffect(() => {
    if (!active) {
      // A meeting that ended in the waiting room leaves no "let LegalNote in" behind.
      if (prev.current) clearMeetingNotice(ADMIT_KEY);
      prev.current = null;
      return;
    }
    const before = prev.current;
    prev.current = { botStatus, consent: consentConfirmed };

    if (botStatus === "in_waiting_room") {
      showMeetingNotice("Let LegalNote in from the waiting room", { key: ADMIT_KEY, tone: "action", sticky: true });
      return;
    }
    clearMeetingNotice(ADMIT_KEY);
    if (!before) return;

    if (consentConfirmed && before.consent === false) {
      showMeetingNotice(`Consent recorded ${clock()}`, { key: "consent", tone: "done" });
      return;
    }
    const nowIn = !!botStatus && IN_CALL.has(botStatus);
    const wasIn = !!before.botStatus && IN_CALL.has(before.botStatus);
    if (nowIn && !wasIn) showMeetingNotice("LegalNote is in", { key: "in", tone: "done" });
  }, [active, botStatus, consentConfirmed]);
}
