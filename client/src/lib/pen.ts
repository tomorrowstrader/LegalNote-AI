import { apiRequest } from "@/lib/queryClient";
import { ncodeToPage, penStrokeKey, type PenClockReading } from "@shared/ink";
import type { InkTarget, PendingStroke } from "@/lib/ink";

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

export const penApi = {
  register: (info: any, passwordSet: boolean) =>
    apiRequest<PenView>("POST", "/api/pen/register", {
      macAddress: info?.MacAddress,
      deviceName: info?.DeviceName,
      subName: info?.SubName,
      firmware: info?.FirmwareVersion,
      protocol: info?.ProtocolVersion,
      passwordSet,
    }),
  clock: (macAddress: string, penClockMs: number, label: PenClockReading["label"], readAtMs: number) =>
    apiRequest<{ reading: PenClockReading; consistentWithHistory: boolean | null }>("POST", "/api/pen/clock", {
      macAddress,
      penClockMs,
      label,
      readAgoMs: Date.now() - readAtMs,
    }),
  known: (pageRef: string, keys: string[]) => apiRequest<{ known: string[] }>("POST", "/api/pen/offline/known", { pageRef, keys }),
  openOfflinePage: (target: InkTarget, macAddress: string, pageRef: string, clockReadingId: string | null) =>
    apiRequest<{ id: string; meetingSessionId: string | null; caseId: string | null }>("POST", "/api/pen/offline/pages", {
      ...target,
      macAddress,
      pageRef,
      clockReadingId,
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
