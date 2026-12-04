import { useSyncExternalStore } from "react";
import { copyStyles, documentPip } from "@/components/ConsentPip";

/**
 * The slim LegalNote strip beside the meeting. On Chrome and Edge it is an
 * always-on-top window (Document Picture-in-Picture); elsewhere an ordinary
 * window placed at the right edge of the screen. Opening needs a click.
 */

let stripWindow: Window | null = null;
const listeners = new Set<() => void>();

function setStripWindow(win: Window | null) {
  stripWindow = win;
  listeners.forEach((l) => l());
}

export function useMeetingStripWindow(): Window | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => stripWindow,
    () => null,
  );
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
export function openMeetingStripOnTop(): Promise<boolean> {
  const api = documentPip();
  if (!api) return Promise.resolve(false);
  if (stripWindow && !stripWindow.closed) return Promise.resolve(true);
  return api
    .requestWindow({ width: STRIP_WIDTH, height: stripHeight() })
    .then((win) => {
      win.document.title = "LegalNote";
      copyStyles(win);
      win.document.body.className = "bg-background text-foreground p-3 h-screen overflow-hidden";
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

export function closeMeetingStrip(): void {
  stripWindow?.close();
  setStripWindow(null);
}

export function isMeetingStripRoute(pathname: string): boolean {
  return pathname === "/meeting-strip" || pathname.startsWith("/meeting-strip?");
}
