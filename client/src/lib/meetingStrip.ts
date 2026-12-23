import { useSyncExternalStore } from "react";
import { copyStyles, documentPip } from "@/components/ConsentPip";

/**
 * The slim LegalNote strip beside the meeting. On Chrome and Edge it is an
 * always-on-top window (Document Picture-in-Picture); elsewhere an ordinary
 * window placed at the right edge of the screen. Opening needs a click.
 */

let stripWindow: Window | null = null;
/** What the strip shows: a bot meeting, or the pen for an in-person meeting. The latest opener wins. */
let stripOwner: "bot" | "pen" = "bot";
/** The in-person meeting the pen strip is for. */
export type PenStripMeeting = { id: string; title: string; caseTitle: string | null; /** Planned end (ms), if known. */ endsAt: number | null };
let penStripMeeting: PenStripMeeting | null = null;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((l) => l());
}
function setStripWindow(win: Window | null) {
  stripWindow = win;
  if (!win) penStripMeeting = null;
  notify();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
export function useMeetingStripOwner(): "bot" | "pen" {
  return useSyncExternalStore(subscribe, () => stripOwner, () => "bot" as const);
}
export function usePenStripMeeting(): PenStripMeeting | null {
  return useSyncExternalStore(subscribe, () => penStripMeeting, () => null);
}

/**
 * The strip as the handwriting bar for an in-person meeting. Call inside a click, before any
 * await. Resolves false when the browser has no on-top window (the caller opens the write page).
 */
export function openPenStrip(meeting: PenStripMeeting): Promise<boolean> {
  return openMeetingStripOnTop("pen").then((ok) => {
    if (ok) {
      penStripMeeting = meeting;
      stripOwner = "pen";
      notify();
    }
    return ok;
  });
}

/**
 * A meeting the Join click could not open because the browser allowed only one window for the
 * click (the strip took it). The strip shows an Open the meeting button until it is used.
 */
let pendingMeetingUrl: string | null = null;
export function setPendingMeetingUrl(url: string | null): void {
  pendingMeetingUrl = url;
  notify();
}
export function usePendingMeetingUrl(): string | null {
  return useSyncExternalStore(subscribe, () => pendingMeetingUrl, () => null);
}

export function useMeetingStripWindow(): Window | null {
  return useSyncExternalStore(subscribe, () => stripWindow, () => null);
}

const STRIP_WIDTH = 360;

function stripHeight(): number {
  const avail = typeof window !== "undefined" ? window.screen?.availHeight ?? 800 : 800;
  return Math.max(520, Math.min(avail - 80, 820));
}

/**
 * Open the always-on-top strip. Call inside a click handler, before any await.
 * Returns false when the browser has no on-top window or refuses (for example
 * because the click already opened the meeting).
 */
export function openMeetingStripOnTop(owner: "bot" | "pen" = "bot"): Promise<boolean> {
  const api = documentPip();
  if (!api) return Promise.resolve(false);
  if (stripWindow && !stripWindow.closed) {
    if (owner === "bot" && stripOwner !== "bot") {
      // A bot meeting takes the strip over; it shows the pen too.
      stripOwner = "bot";
      penStripMeeting = null;
      notify();
    }
    return Promise.resolve(true);
  }
  stripOwner = owner;
  return api
    .requestWindow({ width: STRIP_WIDTH, height: stripHeight() })
    .then((win) => {
      win.document.title = "LegalNote";
      copyStyles(win);
      win.document.body.className = "lns-body";
      // Never a blank window, and never stale text over the panel. The live security policy blocks
      // inline <style>, so this is shown and hidden from script: one short line, only if the panel
      // has not drawn within a moment, gone the instant it does.
      const body = win.document.body;
      const wait = win.document.createElement("div");
      wait.setAttribute("data-testid", "meeting-strip-waiting");
      wait.setAttribute("role", "status");
      wait.textContent = "Connecting to your meeting\u2026";
      Object.assign(wait.style, {
        position: "fixed",
        inset: "0",
        display: "none",
        alignItems: "center",
        justifyContent: "center",
        font: "500 13px/1.4 system-ui, sans-serif",
        color: "#7a6a5a",
        pointerEvents: "none",
      });
      body.appendChild(wait);
      const hasPanel = () => Array.from(body.children).some((el) => el !== wait);
      const showTimer = win.setTimeout(() => {
        if (!hasPanel()) wait.style.display = "flex";
      }, 1500);
      const observer = new MutationObserver(() => {
        if (!hasPanel()) return;
        win.clearTimeout(showTimer);
        observer.disconnect();
        wait.remove();
      });
      observer.observe(body, { childList: true });
      win.addEventListener("pagehide", () => setStripWindow(null), { once: true });
      setStripWindow(win);
      return true;
    })
    .catch(() => false);
}

/** For browsers without on-top windows: an ordinary window at the right edge of the screen. */
export function openMeetingStripWindow(importId: string, caseTitle?: string | null): boolean {
  const width = STRIP_WIDTH + 20;
  const height = stripHeight();
  const left = Math.max(0, (window.screen?.availWidth ?? 1440) - width);
  const params = new URLSearchParams({ importId, ...(caseTitle ? { caseTitle } : {}) });
  const win = window.open(
    `/meeting-strip?${params.toString()}`,
    "legalnote-meeting-strip",
    `popup=yes,width=${width},height=${height},left=${left},top=0,resizable=yes`,
  );
  return !!win;
}

/** Phones and small tablets: no side-by-side windows, so the strip opens inside LegalNote's own tab. */
export function stripOpensInTab(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(max-width: 1023px) and (pointer: coarse)").matches;
}

export function meetingStripPath(importId: string, caseTitle?: string | null): string {
  const params = new URLSearchParams({ importId, ...(caseTitle ? { caseTitle } : {}), inapp: "1" });
  return `/meeting-strip?${params.toString()}`;
}

export function closeMeetingStrip(): void {
  stripWindow?.close();
  setStripWindow(null);
}

export function isMeetingStripRoute(pathname: string): boolean {
  return pathname === "/meeting-strip" || pathname.startsWith("/meeting-strip?");
}
