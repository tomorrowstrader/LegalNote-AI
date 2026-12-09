import { apiRequest } from "@/lib/queryClient";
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
export type PendingStroke = { d: number; p: Array<[number, number, number, number]> };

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
  strokes: Array<{ p: Array<[number, number, number, number]> }>,
  w: number,
  color = "#1F2A44",
) {
  const k = w / PAGE_UNITS_W;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const s of strokes) {
    if (s.p.length === 1) {
      const [x, y, f] = s.p[0];
      ctx.beginPath();
      ctx.arc(x * k, y * k, (1 + f * 1.6) * k * 1.4, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    for (let i = 1; i < s.p.length; i++) {
      const [x0, y0] = s.p[i - 1];
      const [x1, y1, f] = s.p[i];
      ctx.lineWidth = Math.max(1, (1.4 + f * 2.6) * k * 1.4);
      ctx.beginPath();
      ctx.moveTo(x0 * k, y0 * k);
      ctx.lineTo(x1 * k, y1 * k);
      ctx.stroke();
    }
  }
}

/** PNG of the whole page for recognition: white, unruled, A4 at about 150 dpi. */
export function renderPagePng(strokes: Array<{ p: Array<[number, number, number, number]> }>): string | null {
  if (strokes.length === 0) return null;
  const canvas = document.createElement("canvas");
  canvas.width = 1240;
  canvas.height = Math.round((1240 * PAGE_UNITS_H) / PAGE_UNITS_W);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  drawStrokes(ctx, strokes, canvas.width, "#000");
  return canvas.toDataURL("image/png");
}

export function formatAudioSecond(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}
