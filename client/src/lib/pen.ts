import { apiRequest } from "@/lib/queryClient";
import { ncodeToPage, penStrokeKey, type PenBlock, type PenClockReading } from "@shared/ink";
import type { PendingStroke } from "@/lib/ink";

/**
 * NeoLAB smartpen in the browser (Web Bluetooth: Chrome and Edge on a computer or Android).
 * The NeoLAB SDK is loaded from /api/pen/sdk.js, which LegalNote serves only to accounts allowed
 * to test the pen. Nothing from it is in the app's own bundle.
 */
export type PenSdk = { PenHelper: any; PenMessageType: Record<string, number> };

let sdk: Promise<PenSdk> | null = null;
export function loadPenSdk(): Promise<PenSdk> {
  sdk ??= import(/* @vite-ignore */ `${window.location.origin}/api/pen/sdk.js`) as Promise<PenSdk>;
  sdk.catch(() => (sdk = null));
  return sdk;
}

export const bluetoothAvailable = () => typeof navigator !== "undefined" && !!(navigator as any).bluetooth;

export type PenView = {
  macAddress: string;
  deviceName: string | null;
  subName: string | null;
  firmware: string | null;
  label: string | null;
  passwordSet: boolean;
  status: string;
  lastReading: PenClockReading | null;
};

/** The pen and the connection on which it showed it is password protected. */
export type PenConn = { macAddress: string; connectionId: string };

export const penApi = {
  /** proof: what the pen itself showed on this connection (it asked for its password, or one was just set). */
  register: (info: any, proof: "pen_asked" | "set_now" | "changed" | "none") =>
    apiRequest<PenView & { connectionId: string }>("POST", "/api/pen/register", {
      macAddress: info?.MacAddress,
      deviceName: info?.DeviceName,
      subName: info?.SubName,
      firmware: info?.FirmwareVersion,
      protocol: info?.ProtocolVersion,
      proof,
    }),
  clock: (macAddress: string, penClockMs: number, label: PenClockReading["label"], readAtMs: number) =>
    apiRequest<{ reading: PenClockReading; consistentWithHistory: boolean | null }>("POST", "/api/pen/clock", {
      macAddress,
      penClockMs,
      label,
      readAgoMs: Date.now() - readAtMs,
    }),
  plan: (conn: PenConn, pageRef: string, clockReadingId: string | null, strokes: Array<{ key: string; d: number }>) =>
    apiRequest<{ blocks: PenBlock[]; clockChecked: boolean }>("POST", "/api/pen/offline/plan", { ...conn, pageRef, clockReadingId, strokes }),
  openOfflinePage: (conn: PenConn, pageRef: string, clockReadingId: string | null, suggestion: PenBlock["suggestion"]) =>
    apiRequest<{ id: string; meetingSessionId: string | null; caseId: string | null }>("POST", "/api/pen/offline/pages", {
      ...conn,
      pageRef,
      clockReadingId,
      suggestion: suggestion ? { kind: suggestion.kind, id: suggestion.id, afterEnd: suggestion.afterEnd } : null,
    }),
};

/** Ncode page reference: section.owner.book.page. */
export function pageRefOf(pi: any): string | null {
  if (!pi || [pi.section, pi.owner, pi.book, pi.page].some((n) => typeof n !== "number")) return null;
  return `${pi.section}.${pi.owner}.${pi.book}.${pi.page}`;
}

/**
 * A dot that marks a real place on the paper. The pen sends each pen-down as a placeholder at
 * (-1, -1) with no pressure, and may send hover dots; neither is writing.
 */
export function isWritingDot(dot: any): boolean {
  return dot && dot.dotType !== 3 && Number.isFinite(dot.x) && Number.isFinite(dot.y) && dot.x >= 0 && dot.y >= 0;
}

/** Pen pressure as 0-1 (the pen reports up to about 1023). */
export const penPressure = (f: unknown) => Math.max(0, Math.min(1, (Number(f) || 0) / 1023));

/** One stroke from the pen's memory: d is the pen's own clock (corrected by LegalNote on arrival). */
export function offlineStroke(dots: any[]): { pageRef: string; stroke: PendingStroke } | null {
  const ds = dots.filter(isWritingDot);
  if (ds.length === 0) return null;
  const pageRef = pageRefOf(ds[0].pageInfo);
  if (!pageRef) return null;
  const t0 = Number(ds[0].timeStamp) || 0;
  return {
    pageRef,
    stroke: {
      d: t0,
      p: ds.map((dot) => {
        const [x, y] = ncodeToPage(dot.x, dot.y);
        return [x, y, penPressure(dot.f), Math.max(0, (Number(dot.timeStamp) || t0) - t0)] as [number, number, number, number];
      }),
    },
  };
}

/** The same identity the server uses to spot strokes already stored from an earlier sync. */
export function strokeKey(stroke: PendingStroke): string {
  const rounded = { d: stroke.d, p: stroke.p.map(([x, y, f, t]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100, f, t] as [number, number, number, number]) };
  return penStrokeKey(rounded);
}

/**
 * What to tell the fee earner when connecting or talking to the pen fails. Browser Bluetooth
 * errors arrive as DOMExceptions with a name; LegalNote's own refusals carry a message already.
 */
export function penErrorMessage(error: unknown): string | null {
  const e = error as { name?: string; message?: string } | null;
  const name = e?.name ?? "";
  const msg = (e?.message ?? "").toLowerCase();
  if (name === "NotFoundError") {
    if (msg.includes("adapter") || msg.includes("bluetooth is not") || msg.includes("globally disabled")) {
      return "Bluetooth is off or unavailable on this computer. Turn it on, then connect again.";
    }
    return null; // the fee earner closed the pen chooser: nothing went wrong
  }
  if (name === "SecurityError" || name === "NotAllowedError") {
    return "This browser is not allowed to use Bluetooth here. Your firm's IT may need to allow it for LegalNote (see the pen setup guide).";
  }
  if (name === "NetworkError") return "Lost the connection to the pen. Bring it closer, make sure it is switched on, and connect again.";
  if (name === "NotSupportedError") return "This pen could not be used from this browser. Use Chrome or Edge on a computer.";
  if (msg.includes("failed to fetch dynamically imported module") || msg.includes("importing a module script failed")) {
    return "The pen could not be set up just now. Check your connection and try again.";
  }
  return e?.message ? e.message : "Something went wrong with the pen. Try connecting again.";
}
