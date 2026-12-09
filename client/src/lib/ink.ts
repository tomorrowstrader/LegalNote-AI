import { apiRequest } from "@/lib/queryClient";
import { strokeHex, strokeWidthScale, type InkColourId, type InkWidthId } from "@shared/ink";
import type { ClockCheck, InkEvidence, InkLine, InkSource, InkStroke, MeetingWindow } from "@shared/ink";

/** A handwritten page as the API returns it (server/inkRoutes.ts). */
export interface InkPageView {
  id: string;
  caseId: string | null;
  meetingSessionId: string | null;
  meetingImportId: string | null;
  source: InkSource;
  pageNumber: number;
  status: "open" | "closed";
  strokeCount: number;
  firstWrittenAt: string | null;
  lastWrittenAt: string | null;
  closedAt: string | null;
  contentHash: string | null;
  hasImage: boolean;
  evidence: InkEvidence | null;
  clockCheck: ClockCheck | null;
  recognitionStatus: "not_run" | "processing" | "done" | "failed";
  lines: InkLine[];
  corrected: boolean;
  verifiedAt: string | null;
  includeInNote: boolean;
  deviceLabel: string | null;
  /** Pen writing synced later: the meeting it was written in, for the fee earner to confirm. */
  suggestedTarget: (MeetingWindow & { afterEnd: boolean }) | null;
  createdAt: string;
  strokes?: InkStroke[];
}

/** Where new pages go: a matter's session, a live bot meeting, or the Unfiled pages tray. */
export interface InkTarget {
  caseId?: string | null;
  meetingSessionId?: string | null;
  meetingImportId?: string | null;
  /** A calendar meeting (in person): pages join its session, or wait unfiled with it offered. */
  scheduledMeetingId?: string | null;
  /** With a matter and no session: what the new handwritten session records (default file note). */
  recordingType?: string | null;
}

/** Client-side stroke before the server places it on server time: d is device ms. */
export type PendingStroke = { d: number; p: Array<[number, number, number, number]>; c?: InkColourId; w?: InkWidthId };

export const inkApi = {
  open: (target: InkTarget, source: InkSource = "stylus", extra: { deviceLabel?: string; macAddress?: string; connectionId?: string } = {}) =>
    apiRequest<InkPageView>("POST", "/api/ink/pages", { ...target, source, ...extra }),
  sendStrokes: (pageId: string, strokes: PendingStroke[]) =>
    apiRequest<{ strokeCount: number }>("POST", `/api/ink/pages/${pageId}/strokes`, { strokes, sentAt: Date.now() }),
  leftOpen: () => apiRequest<InkPageView[]>("GET", "/api/ink/left-open"),
  close: (pageId: string, png: string | null) => apiRequest<InkPageView>("POST", `/api/ink/pages/${pageId}/close`, { png }),
  /** Turn a sealed page into text. Pages with no picture send one drawn from their strokes. */
  async convertToText(page: Pick<InkPageView, "id" | "hasImage">): Promise<InkPageView> {
    let png: string | null = null;
    if (!page.hasImage) {
      const full = await apiRequest<InkPageView>("GET", `/api/ink/pages/${page.id}?strokes=1`);
      png = renderPagePng(full.strokes ?? []);
    }
    return apiRequest<InkPageView>("POST", `/api/ink/pages/${page.id}/recognise`, { png });
  },
  /** Take a page waiting to file off the list. Kept and audit-logged, never deleted. */
  discard: (pageId: string) => apiRequest<{ ok: true }>("POST", `/api/ink/pages/${pageId}/discard`, {}),
  saveLines: (pageId: string, lines: InkLine[], includeInNote?: boolean) =>
    apiRequest<InkPageView>("PUT", `/api/ink/pages/${pageId}/lines`, { lines, includeInNote }),
  file: (
    pageId: string,
    body: {
      caseId?: string | null;
      meetingSessionId?: string | null;
      meetingImportId?: string | null;
      /** File to the meeting LegalNote suggested for the page (the server re-checks it). */
      useSuggestion?: boolean;
      recordingType?: string;
      sessionTitle?: string;
    },
  ) =>
    apiRequest<InkPageView>("POST", `/api/ink/pages/${pageId}/file`, body),
  makeNote: (caseId: string, sessionId: string) =>
    apiRequest<{ jobId: string }>("POST", `/api/cases/${caseId}/sessions/${sessionId}/ink/note`, {}),
  async uploadPhoto(target: InkTarget, file: File): Promise<InkPageView> {
    const form = new FormData();
    form.append("photo", file);
    if (target.caseId) form.append("caseId", target.caseId);
    if (target.meetingSessionId) form.append("meetingSessionId", target.meetingSessionId);
    if (target.recordingType) form.append("recordingType", target.recordingType);
    const res = await fetch("/api/ink/photos", { method: "POST", body: form, credentials: "include" });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body?.message || "The photo could not be added");
    return body as InkPageView;
  },
};

/** Logical page width; strokes are stored in these units so any screen size draws the same page. */
export const PAGE_UNITS_W = 1000;
export const PAGE_UNITS_H = 1414; // A4 portrait

/** Draw strokes onto a canvas context sized w x h (page units scaled to fit). */
export function drawStrokes(
  ctx: CanvasRenderingContext2D,
  strokes: Array<{ p: Array<[number, number, number, number]>; c?: string; w?: string }>,
  w: number,
  /** Ink for strokes without a colour of their own. */
  color = "#1F2A44",
  widthScale = 1,
) {
  const k0 = w / PAGE_UNITS_W;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const s of strokes) {
    // Each stroke keeps the colour and thickness it was written in.
    const col = strokeHex(s.c, color);
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    const k = k0 * strokeWidthScale(s.w);
    const kp = k0;
    if (s.p.length === 1) {
      const [x, y, f] = s.p[0];
      ctx.beginPath();
      ctx.arc(x * kp, y * kp, (1 + f * 1.6) * k * 1.4 * widthScale, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    for (let i = 1; i < s.p.length; i++) {
      const [x0, y0] = s.p[i - 1];
      const [x1, y1, f] = s.p[i];
      ctx.lineWidth = Math.max(1, (1.4 + f * 2.6) * k * 1.4 * widthScale);
      ctx.beginPath();
      ctx.moveTo(x0 * kp, y0 * kp);
      ctx.lineTo(x1 * kp, y1 * kp);
      ctx.stroke();
    }
  }
}

/**
 * The area to show for a page: the A4 sheet, grown to take in any writing outside it. Some pen
 * papers report positions beyond the sheet LegalNote assumes; cropping to A4 would hide them.
 */
export function pageBox(strokes: Array<{ p: Array<[number, number, number, number]> }>) {
  let x0 = 0;
  let y0 = 0;
  let x1 = PAGE_UNITS_W;
  let y1 = PAGE_UNITS_H;
  for (const s of strokes) {
    for (const [x, y] of s.p) {
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
    }
  }
  if (x0 >= 0 && y0 >= 0 && x1 <= PAGE_UNITS_W && y1 <= PAGE_UNITS_H) return { x0: 0, y0: 0, w: PAGE_UNITS_W, h: PAGE_UNITS_H };
  // Writing outside the sheet: frame the writing itself, at A4 proportions, so it stays readable.
  let wx0 = Infinity;
  let wy0 = Infinity;
  let wx1 = -Infinity;
  let wy1 = -Infinity;
  for (const s of strokes) {
    for (const [x, y] of s.p) {
      wx0 = Math.min(wx0, x);
      wy0 = Math.min(wy0, y);
      wx1 = Math.max(wx1, x);
      wy1 = Math.max(wy1, y);
    }
  }
  const pad = 40;
  const w = Math.max(wx1 - wx0 + pad * 2, ((wy1 - wy0 + pad * 2) * PAGE_UNITS_W) / PAGE_UNITS_H, 300);
  const h = Math.max(wy1 - wy0 + pad * 2, (w * PAGE_UNITS_H) / PAGE_UNITS_W);
  return { x0: wx0 - pad, y0: wy0 - pad, w, h };
}

/** Draw a whole page into a w-pixel-wide area, fitting writing that runs outside the sheet. */
export function drawPage(
  ctx: CanvasRenderingContext2D,
  strokes: Array<{ p: Array<[number, number, number, number]>; c?: string; w?: string }>,
  w: number,
  color: string,
  widthScale = 1,
) {
  const box = pageBox(strokes);
  const k = w / box.w;
  ctx.save();
  ctx.translate(-box.x0 * k, -box.y0 * k);
  drawStrokes(ctx, strokes, PAGE_UNITS_W * k, color, widthScale);
  ctx.restore();
  return Math.round(box.h * k);
}

/** PNG of the whole page for recognition: white, unruled, A4 at about 150 dpi. */
export function renderPagePng(strokes: Array<{ p: Array<[number, number, number, number]>; c?: string; w?: string }>): string | null {
  if (strokes.length === 0) return null;
  const box = pageBox(strokes);
  const canvas = document.createElement("canvas");
  canvas.width = 1240;
  canvas.height = Math.round((1240 * box.h) / box.w);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  drawPage(ctx, strokes, canvas.width, "#000");
  return canvas.toDataURL("image/png");
}

export function formatAudioSecond(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}
