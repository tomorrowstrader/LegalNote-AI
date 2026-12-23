import crypto from "crypto";
import { and, asc, desc, eq, gt, isNull, ne, or, sql } from "drizzle-orm";
import { inkPages, type InkPage } from "@shared/schema";
import {
  canonicalStrokes,
  evaluateClockCheck,
  evidenceFor,
  handwrittenSourceText,
  matterNameHints,
  normaliseStrokeBatch,
  parseInkLines,
  penStrokeKey,
  placeLinesOnAudio,
  publishedPageSvg,
  retimeLines,
  timeLinesFromStrokes,
  MAX_STROKES_PER_PAGE,
  type AudioClock,
  type ClockCheck,
  type HandwrittenPageForNote,
  type InkLine,
  type InkSource,
  type InkStroke,
} from "@shared/ink";
import { db } from "../db";
import type { IStorage } from "../storage";
import { logAuditEvent } from "../auditMiddleware";

/**
 * Handwritten pages. Every page is scoped to the fee earner who wrote it, and to a matter they
 * can open once filed. The strokes or photo are sealed (hash plus audit entry) when the page
 * closes, before recognition runs.
 */
export class InkError extends Error {
  constructor(message: string, public statusCode: number, public code?: string) {
    super(message);
    this.name = "InkError";
  }
}

/** A new session on the matter for handwriting with no recording. */
async function newHandwrittenSession(
  storage: IStorage,
  userId: string,
  caseId: string,
  recordingType?: string | null,
  title?: string,
  writtenAt?: Date | null,
): Promise<string> {
  const { ALL_RECORDING_TYPES } = await import("@shared/recordingTypes");
  const type = (ALL_RECORDING_TYPES as readonly string[]).includes(recordingType ?? "") ? (recordingType as string) : "file_note";
  const session = await storage.createMeetingSession({
    caseId,
    recordingType: type,
    sessionTitle: title?.trim().slice(0, 200) || "Handwritten notes",
    status: "pending",
    createdBy: userId,
    notes: "Handwritten notes",
  } as any);
  if (writtenAt) {
    // The session takes its place among the matter's meetings by when the page was written.
    const { meetingSessions } = await import("@shared/schema");
    await db.update(meetingSessions).set({ startedAt: writtenAt }).where(eq(meetingSessions.id, session.id));
  }
  return session.id;
}

/** The session already holding pages from this calendar meeting on this matter, if any. */
async function sessionForScheduledMeeting(storage: IStorage, userId: string, scheduledMeetingId: string, caseId: string): Promise<string | null> {
  const [sibling] = await db
    .select({ sessionId: inkPages.meetingSessionId })
    .from(inkPages)
    .where(
      and(
        eq(inkPages.userId, userId),
        eq(inkPages.scheduledMeetingId, scheduledMeetingId),
        eq(inkPages.caseId, caseId),
        sql`${inkPages.meetingSessionId} IS NOT NULL`,
      ),
    )
    .limit(1);
  return sibling?.sessionId && (await storage.getMeetingSession(sibling.sessionId)) ? sibling.sessionId : null;
}

async function objectStore() {
  const { ObjectStorageService } = await import("../objectStorage");
  return new ObjectStorageService();
}

const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
const MAX_RENDER_BYTES = 6 * 1024 * 1024;

/** The page, if this user wrote it. Filed pages also require access to the matter. */
export async function getOwnPage(storage: IStorage, pageId: string, userId: string): Promise<InkPage> {
  const [page] = await db.select().from(inkPages).where(eq(inkPages.id, pageId)).limit(1);
  if (!page || page.userId !== userId) throw new InkError("Page not found", 404, "not_found");
  if (page.caseId) {
    const c = await storage.getCase(page.caseId, userId);
    if (!c) throw new InkError("Page not found", 404, "not_found");
  }
  return page;
}

/** Checks the matter and session a page is being attached to. */
async function checkTarget(storage: IStorage, userId: string, caseId?: string | null, sessionId?: string | null) {
  if (!caseId) {
    if (sessionId) throw new InkError("A session needs its matter", 400, "case_required");
    return;
  }
  const c = await storage.getCase(caseId, userId);
  if (!c) throw new InkError("Matter not found", 404, "case_not_found");
  if (c.litigationHold) throw new InkError("This matter is under litigation hold", 423, "litigation_hold");
  if (sessionId) {
    const s = await storage.getMeetingSession(sessionId);
    if (!s || s.caseId !== caseId) throw new InkError("Session not found on this matter", 404, "session_not_found");
  }
}

/**
 * Where writing for a bot meeting goes: the meeting itself while it is running or being processed
 * (it follows the recording into its session), the session once processed, or nowhere yet when it
 * was declined or failed (the handwriting then becomes the meeting's record).
 */
async function resolveImportTarget(
  storage: IStorage,
  userId: string,
  importId: string,
): Promise<{ caseId: string | null; meetingImportId: string | null; meetingSessionId: string | null }> {
  const imp = await storage.getMeetingImport(importId);
  if (!imp || imp.userId !== userId) throw new InkError("Meeting not found", 404, "meeting_not_found");
  const caseId = imp.caseId ?? null;
  if (["live", "pending", "downloading", "transcribing"].includes(imp.status)) {
    return { caseId, meetingImportId: imp.id, meetingSessionId: null };
  }
  if (imp.status === "completed" && caseId && imp.audioStoragePath) {
    const rec = (await storage.getAudioRecordingsByCaseId(caseId)).find((r) => r.filePath === imp.audioStoragePath);
    return { caseId, meetingImportId: null, meetingSessionId: rec?.meetingSessionId ?? null };
  }
  return { caseId, meetingImportId: null, meetingSessionId: null };
}

export async function createPage(params: {
  storage: IStorage;
  userId: string;
  source: InkSource;
  caseId?: string | null;
  meetingSessionId?: string | null;
  meetingImportId?: string | null;
  /** For a matter with no session given: the kind of meeting the new handwritten session records. */
  recordingType?: string | null;
  pageRef?: string | null;
  deviceLabel?: string | null;
  penClockMs?: number | null;
  /** A pen clock reading already checked by the server (pen register), for offline pen pages. */
  clockCheck?: ClockCheck | null;
  /** Offline pen writing: the meeting it was written in, for the fee earner to confirm. */
  suggestedTarget?: InkPage["suggestedTarget"];
  /** Writing for a calendar meeting (in person, or one the bot did not join). */
  scheduledMeetingId?: string | null;
}): Promise<InkPage> {
  const { storage, userId, source } = params;
  if (source === "photo") throw new InkError("Photos are uploaded, not written", 400, "bad_source");
  let caseId = params.caseId ?? null;
  let meetingImportId: string | null = null;
  let meetingSessionId = params.meetingSessionId ?? null;
  let recordingType = params.recordingType ?? null;
  let scheduledMeetingId: string | null = null;
  let suggestedTarget = params.suggestedTarget ?? null;
  let sessionTitle: string | undefined;
  if (params.scheduledMeetingId) {
    const { scheduledMeetings } = await import("@shared/schema");
    const [m] = await db
      .select()
      .from(scheduledMeetings)
      .where(and(eq(scheduledMeetings.id, params.scheduledMeetingId), eq(scheduledMeetings.userId, userId)))
      .limit(1);
    if (!m) throw new InkError("That meeting can no longer be found.", 404, "meeting_not_found");
    if (m.meetingImportId) {
      // LegalNote joined it: the writing follows the recording.
      params = { ...params, meetingImportId: m.meetingImportId };
    } else if (m.caseId) {
      caseId = m.caseId;
      scheduledMeetingId = m.id;
      recordingType = recordingType ?? m.recordingType ?? "full_meeting";
      sessionTitle = m.title;
      meetingSessionId = meetingSessionId ?? (await sessionForScheduledMeeting(storage, userId, m.id, m.caseId));
    } else {
      // Not on a matter yet: the page waits in Unfiled pages with this meeting offered.
      const end = m.endTime ? m.endTime.getTime() : m.startTime.getTime() + 3_600_000;
      suggestedTarget = { kind: "scheduled", id: m.id, title: m.title, caseId: null, start: m.startTime.getTime(), end, afterEnd: false };
    }
  }
  if (params.meetingImportId) {
    const r = await resolveImportTarget(storage, userId, params.meetingImportId);
    caseId = r.caseId;
    meetingImportId = r.meetingImportId;
    meetingSessionId = r.meetingSessionId;
    if (!meetingImportId && !meetingSessionId) recordingType = recordingType ?? "full_meeting";
  }
  await checkTarget(storage, userId, caseId, meetingSessionId);

  // Writing for a matter with no meeting yet (a declined recording, court, a file note):
  // the first page makes a handwritten session, and later pages are sent to it.
  if (caseId && !meetingSessionId && !meetingImportId) {
    meetingSessionId = await newHandwrittenSession(storage, userId, caseId, recordingType, sessionTitle);
  }

  let clockCheck: ClockCheck | null = params.clockCheck ?? null;
  if (!clockCheck && typeof params.penClockMs === "number" && Number.isFinite(params.penClockMs)) {
    clockCheck = evaluateClockCheck(params.penClockMs, Date.now());
  }

  const sameMeeting = meetingSessionId
    ? eq(inkPages.meetingSessionId, meetingSessionId)
    : meetingImportId
      ? eq(inkPages.meetingImportId, meetingImportId)
      : null;
  const pageNumber = sameMeeting
    ? Number((await db.select({ n: sql<number>`count(*)` }).from(inkPages).where(sameMeeting))[0]?.n ?? 0) + 1
    : 1;

  const [page] = await db
    .insert(inkPages)
    .values({
      userId,
      caseId,
      meetingSessionId,
      meetingImportId,
      source,
      pageRef: params.pageRef?.slice(0, 64) ?? null,
      pageNumber,
      deviceLabel: params.deviceLabel?.slice(0, 80) ?? null,
      clockCheck,
      evidence: evidenceFor(source, clockCheck),
      suggestedTarget,
      scheduledMeetingId,
    })
    .returning();

  await logAuditEvent(userId, "handwritten_page_opened", {
    caseId: page.caseId ?? undefined,
    metadata: { inkPageId: page.id, sessionId: page.meetingSessionId, meetingImportId, scheduledMeetingId, source, clockCheck },
  });
  return page;
}

export async function appendStrokes(params: {
  storage: IStorage;
  userId: string;
  pageId: string;
  strokes: unknown;
  sentAtDeviceMs: number;
}): Promise<{ strokeCount: number }> {
  const page = await getOwnPage(params.storage, params.pageId, params.userId);
  if (page.status !== "open") throw new InkError("This page is closed", 409, "closed");
  const received = Date.now();
  let batch: InkStroke[];
  if (page.source === "neolab_offline") {
    // Written away from LegalNote: d is the pen's own clock. Place each stroke by the offset measured
    // against server time at sync (uncorrected if there was no check), and drop strokes already
    // stored from an earlier sync of the same page.
    const offset = page.clockCheck?.offsetMs ?? 0;
    const seen = await existingPenStrokeKeys(params.userId, page.pageRef);
    batch = normaliseStrokeBatch(params.strokes, Number.NaN, received)
      .filter((st) => !seen.has(penStrokeKey(st)))
      .map((st) => ({ ...st, s: st.d - offset }));
  } else {
    batch = normaliseStrokeBatch(params.strokes, params.sentAtDeviceMs, received);
  }
  if (batch.length === 0) return { strokeCount: page.strokeCount };
  if (page.strokeCount + batch.length > MAX_STROKES_PER_PAGE) throw new InkError("This page is full. Start a new page.", 413, "page_full");

  const dots = batch.reduce((n, s) => n + s.p.length, 0);
  const first = Math.min(...batch.map((s) => s.s));
  const last = Math.max(...batch.map((s) => s.s + (s.p[s.p.length - 1]?.[3] ?? 0)));
  const [updated] = await db
    .update(inkPages)
    .set({
      strokes: sql`${inkPages.strokes} || ${JSON.stringify(batch)}::jsonb`,
      strokeCount: sql`${inkPages.strokeCount} + ${batch.length}`,
      dotCount: sql`${inkPages.dotCount} + ${dots}`,
      firstWrittenAt: sql`coalesce(${inkPages.firstWrittenAt}, ${new Date(first)})`,
      lastWrittenAt: new Date(last),
    })
    .where(and(eq(inkPages.id, page.id), eq(inkPages.status, "open")))
    .returning({ strokeCount: inkPages.strokeCount });
  return { strokeCount: updated?.strokeCount ?? page.strokeCount };
}

/** Pen strokes this fee earner already has for an Ncode page, from earlier syncs. */
export async function existingPenStrokeKeys(userId: string, pageRef: string | null | undefined): Promise<Set<string>> {
  const keys = new Set<string>();
  if (!pageRef) return keys;
  const rows = await db
    .select({ strokes: inkPages.strokes })
    .from(inkPages)
    .where(and(eq(inkPages.userId, userId), eq(inkPages.pageRef, pageRef), eq(inkPages.source, "neolab_offline")));
  for (const r of rows) for (const st of r.strokes ?? []) keys.add(penStrokeKey(st));
  return keys;
}

function sha256(data: string | Buffer): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

/** PNG data URL from the browser's rendering of the strokes, used only for recognition. */
function decodePng(dataUrl: unknown): Buffer | null {
  if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/png;base64,")) return null;
  const buf = Buffer.from(dataUrl.slice("data:image/png;base64,".length), "base64");
  if (buf.length === 0 || buf.length > MAX_RENDER_BYTES) return null;
  return buf;
}

/** Seal the page, then read it. */
export async function closePage(params: {
  storage: IStorage;
  userId: string;
  pageId: string;
  renderedPng?: unknown;
}): Promise<InkPage> {
  const page = await getOwnPage(params.storage, params.pageId, params.userId);
  if (page.status === "closed") return page;
  const strokes = (page.strokes ?? []) as InkStroke[];
  const contentHash = sha256(canonicalStrokes(strokes));

  let imageKey: string | null = null;
  const png = decodePng(params.renderedPng);
  if (png && strokes.length > 0) {
    imageKey = `.private/ink/${page.id}/render.png`;
    await (await objectStore()).uploadFile(imageKey, png, "image/png");
  }

  const [closed] = await db
    .update(inkPages)
    .set({
      status: "closed",
      closedAt: new Date(),
      contentHash,
      imageKey,
      imageMime: imageKey ? "image/png" : null,
      recognitionStatus: strokes.length > 0 && imageKey ? "processing" : "not_run",
    })
    .where(eq(inkPages.id, page.id))
    .returning();

  await logAuditEvent(params.userId, "handwritten_page_sealed", {
    caseId: closed.caseId ?? undefined,
    metadata: {
      inkPageId: closed.id,
      sessionId: closed.meetingSessionId,
      source: closed.source,
      contentHash,
      strokeCount: closed.strokeCount,
      dotCount: closed.dotCount,
      firstWrittenAt: closed.firstWrittenAt,
      lastWrittenAt: closed.lastWrittenAt,
      evidence: closed.evidence,
      clockCheck: closed.clockCheck,
    },
  });

  if (closed.recognitionStatus === "processing") void recognisePage(closed.id, params.userId);
  return closed;
}

export async function createPhotoPage(params: {
  storage: IStorage;
  userId: string;
  caseId?: string | null;
  meetingSessionId?: string | null;
  recordingType?: string | null;
  file: { buffer: Buffer; mimetype: string; size: number };
}): Promise<InkPage> {
  const { storage, userId, file } = params;
  await checkTarget(storage, userId, params.caseId, params.meetingSessionId);
  const meetingSessionId =
    params.caseId && !params.meetingSessionId
      ? await newHandwrittenSession(storage, userId, params.caseId, params.recordingType)
      : params.meetingSessionId ?? null;
  const format = file.mimetype === "image/png" ? "png" : file.mimetype === "image/jpeg" ? "jpeg" : null;
  if (!format) throw new InkError("Use a JPEG or PNG photo", 400, "bad_image");
  if (file.size > MAX_PHOTO_BYTES) throw new InkError("That photo is too large", 413, "too_large");

  const contentHash = sha256(file.buffer);
  const [page] = await db
    .insert(inkPages)
    .values({
      userId,
      caseId: params.caseId ?? null,
      meetingSessionId,
      source: "photo",
      status: "closed",
      closedAt: new Date(),
      contentHash,
      imageMime: file.mimetype,
      evidence: evidenceFor("photo", null),
      recognitionStatus: "processing",
    })
    .returning();
  const imageKey = `.private/ink/${page.id}/photo.${format === "png" ? "png" : "jpg"}`;
  await (await objectStore()).uploadFile(imageKey, file.buffer, file.mimetype);
  await db.update(inkPages).set({ imageKey }).where(eq(inkPages.id, page.id));

  await logAuditEvent(userId, "handwritten_page_sealed", {
    caseId: page.caseId ?? undefined,
    metadata: { inkPageId: page.id, sessionId: page.meetingSessionId, source: "photo", contentHash, byteSize: file.size },
  });
  void recognisePage(page.id, userId);
  return { ...page, imageKey };
}

const RECOGNITION_SYSTEM = [
  "You read a photographed or scanned page of a UK solicitor's handwritten notes and transcribe it.",
  "Transcribe exactly what is written, line by line, top to bottom. Do not correct, complete, summarise or interpret.",
  "Keep abbreviations as written. Ignore printed rules, dots and page furniture.",
  "Never drop crossed-out writing. Wrap each crossed-out word or phrase in ~~ ~~ exactly where it sits in the line, for example: \"Client said ~~Tuesday~~ Wednesday\". If you cannot read a crossed-out word, write ~~?~~.",
  "List any word you cannot read with confidence in that line's `uncertain` array, spelled exactly as you wrote it in `text`.",
  "For each line give `y`, the vertical centre of that line as a fraction of the page height, from 0 (top) to 1 (bottom).",
  'Reply with JSON only: {"lines":[{"text":"...","uncertain":["..."],"y":0.1}]}. If the page is blank, reply {"lines":[]}.',
].join("\n");

/**
 * Names to help read this page, from ONE matter: the matter it is filed to, or for an unfiled pen
 * page the matter of the meeting it was written in. Never names from any other matter.
 */
async function nameHintsFor(page: InkPage): Promise<{ caseId: string | null; names: string[] }> {
  const caseId = page.caseId ?? page.suggestedTarget?.caseId ?? null;
  if (!caseId) return { caseId: null, names: [] };
  const { cases, meetingSessions } = await import("@shared/schema");
  const [c] = await db
    .select({ clientName: cases.clientName, title: cases.title, matterReference: cases.matterReference })
    .from(cases)
    .where(eq(cases.id, caseId))
    .limit(1);
  if (!c) return { caseId: null, names: [] };
  const sessionId = page.meetingSessionId ?? (page.suggestedTarget?.kind === "session" ? page.suggestedTarget.id : null);
  let cast = null;
  if (sessionId) {
    const [s] = await db
      .select({ cast: meetingSessions.meetingCast })
      .from(meetingSessions)
      .where(and(eq(meetingSessions.id, sessionId), eq(meetingSessions.caseId, caseId)))
      .limit(1);
    cast = s?.cast ?? null;
  }
  return { caseId, names: matterNameHints({ ...c, cast }) };
}

export async function recognisePage(pageId: string, userId: string, reason: "sealed" | "filed_elsewhere" | "requested" = "sealed"): Promise<void> {
  const [page] = await db.select().from(inkPages).where(eq(inkPages.id, pageId)).limit(1);
  if (!page?.imageKey) return;
  try {
    const bytes = await (await objectStore()).getFile(page.imageKey);
    const hints = await nameHintsFor(page);
    const { privilegedComplete } = await import("./llm/privilegedComplete");
    const result = await privilegedComplete({
      systemPrompt: RECOGNITION_SYSTEM,
      userPrompt: hints.names.length
        ? [
            "Transcribe this page.",
            "Names that may be written on it, for spelling only. Use one only where the handwriting matches it; never add a name that is not written:",
            JSON.stringify(hints.names),
          ].join("\n")
        : "Transcribe this page.",
      maxTokens: 4000,
      responseFormat: "json_object",
      images: [{ format: page.imageMime === "image/png" ? "png" : "jpeg", bytes: new Uint8Array(bytes) }],
    });
    const parsed = JSON.parse(result.content.replace(/^```(?:json)?\s*|\s*```$/g, ""));
    let lines = parseInkLines(parsed?.lines);
    lines = timeLinesFromStrokes(lines, (page.strokes ?? []) as InkStroke[]);
    if (page.source === "photo") lines = lines.map((l) => ({ ...l, at: null }));
    await db.update(inkPages).set({ recognisedLines: lines, recognitionStatus: "done" }).where(eq(inkPages.id, page.id));
    await logAuditEvent(userId, "handwritten_page_recognised", {
      caseId: page.caseId ?? undefined,
      metadata: {
        inkPageId: page.id,
        lines: lines.length,
        uncertainWords: lines.reduce((n, l) => n + l.uncertain.length, 0),
        cost: result.cost,
        reason,
        // Which matter's names helped (a count, never the names themselves).
        nameHintsFromCaseId: hints.caseId,
        nameHints: hints.names.length,
      },
    });
  } catch (error: any) {
    console.error(`[INK] Recognition failed for page ${pageId}:`, error?.message || error);
    await db.update(inkPages).set({ recognitionStatus: "failed" }).where(eq(inkPages.id, pageId));
  }
}

/**
 * Convert to text on request: for a sealed page that was never read (a pen page sealed without a
 * picture) or whose reading failed. The browser draws the strokes; that picture is used only to read
 * the page. The strokes, their seal and any corrections the fee earner made are never changed.
 */
export async function requestRecognition(params: {
  storage: IStorage;
  userId: string;
  pageId: string;
  renderedPng?: unknown;
}): Promise<InkPage> {
  const page = await getOwnPage(params.storage, params.pageId, params.userId);
  if (page.status !== "closed") throw new InkError("Finish the page first, then it can be turned into text", 409, "still_open");
  if (page.recognitionStatus === "processing") return page;

  let imageKey = page.imageKey;
  let imageMime = page.imageMime;
  if (!imageKey) {
    const strokes = (page.strokes ?? []) as InkStroke[];
    const png = decodePng(params.renderedPng);
    if (strokes.length === 0 || !png) throw new InkError("There is no writing on this page to turn into text", 400, "nothing_to_read");
    imageKey = `.private/ink/${page.id}/render.png`;
    imageMime = "image/png";
    await (await objectStore()).uploadFile(imageKey, png, "image/png");
  }

  const [updated] = await db
    .update(inkPages)
    .set({ imageKey, imageMime, recognitionStatus: "processing" })
    .where(eq(inkPages.id, page.id))
    .returning();
  void recognisePage(updated.id, params.userId, "requested");
  return updated;
}

/** What the fee earner sees and edits: their corrections, else the recognised lines. */
export function currentLines(page: Pick<InkPage, "correctedLines" | "recognisedLines">): InkLine[] {
  return parseInkLines(page.correctedLines ?? page.recognisedLines ?? []);
}

/** The current lines with their times, for the Handwritten tab and the note. Reading only. */
export function linesWithTimes(page: Pick<InkPage, "correctedLines" | "recognisedLines" | "strokes" | "source">): InkLine[] {
  const strokes = page.source === "photo" ? [] : ((page.strokes ?? []) as InkStroke[]);
  return retimeLines(currentLines(page), parseInkLines(page.recognisedLines ?? []).length, strokes);
}

/** Corrections sit beside the recognised text; the strokes and the first reading are never changed. */
export async function saveCorrections(params: {
  storage: IStorage;
  userId: string;
  pageId: string;
  lines: unknown;
  includeInNote?: boolean;
}): Promise<InkPage> {
  const page = await getOwnPage(params.storage, params.pageId, params.userId);
  const previous = currentLines(page);
  const incoming = parseInkLines(params.lines).map((l, i) => ({
    ...l,
    // Times come from the strokes, never from the client.
    at: previous[i]?.at ?? null,
    audioSecond: previous[i]?.audioSecond ?? null,
  }));
  const [updated] = await db
    .update(inkPages)
    .set({
      correctedLines: incoming,
      verifiedAt: new Date(),
      ...(typeof params.includeInNote === "boolean" ? { includeInNote: params.includeInNote } : {}),
    })
    .where(eq(inkPages.id, page.id))
    .returning();
  await logAuditEvent(params.userId, "handwritten_page_verified", {
    caseId: updated.caseId ?? undefined,
    metadata: { inkPageId: updated.id, lines: incoming.length, includeInNote: updated.includeInNote },
  });
  return updated;
}

export async function listSessionPages(storage: IStorage, userId: string, caseId: string, sessionId: string): Promise<InkPage[]> {
  await checkTarget(storage, userId, caseId, sessionId);
  return db
    .select()
    .from(inkPages)
    .where(and(eq(inkPages.caseId, caseId), eq(inkPages.meetingSessionId, sessionId)))
    .orderBy(asc(inkPages.pageNumber), asc(inkPages.createdAt));
}

/** Every handwritten page filed to a matter, newest first, for the matter's Notes. Reading only. */
export async function listMatterPages(storage: IStorage, userId: string, caseId: string): Promise<InkPage[]> {
  const c = await storage.getCase(caseId, userId);
  if (!c) throw new InkError("Matter not found", 404, "case_not_found");
  return db
    .select()
    .from(inkPages)
    .where(and(eq(inkPages.caseId, caseId), eq(inkPages.status, "closed")))
    .orderBy(desc(inkPages.firstWrittenAt), desc(inkPages.createdAt));
}

/**
 * Live pen pages this fee earner left open with no writing for idleMs: the tab closed before
 * the meeting strip did. The client renders and seals them, so the note never misses a page.
 */
export async function listLeftOpenPenPages(userId: string, idleMs: number): Promise<InkPage[]> {
  const before = new Date(Date.now() - idleMs);
  return db
    .select()
    .from(inkPages)
    .where(
      and(
        eq(inkPages.userId, userId),
        eq(inkPages.status, "open"),
        eq(inkPages.source, "neolab_live"),
        sql`coalesce(${inkPages.lastWrittenAt}, ${inkPages.createdAt}) < ${before}`,
      ),
    )
    .orderBy(asc(inkPages.createdAt))
    .limit(50);
}

export async function listUnfiledPages(userId: string): Promise<InkPage[]> {
  return db
    .select()
    .from(inkPages)
    .where(
      and(
        eq(inkPages.userId, userId),
        isNull(inkPages.caseId),
        ne(inkPages.status, "discarded"),
        // A page sealed with nothing written on it (opened, then never used) is nothing to file
        // or read. It stays stored and audit-logged; it just does not sit in the list.
        or(ne(inkPages.status, "closed"), gt(inkPages.strokeCount, 0), eq(inkPages.source, "photo")),
      ),
    )
    .orderBy(asc(inkPages.createdAt));
}

/** How long a page must sit untouched before an open one can be discarded (not while writing). */
const DISCARD_IDLE_MS = 2 * 60_000;

/**
 * Discard a page waiting to file (a test page, or one written by mistake). Never deleted: it is
 * marked discarded, leaves every list, and the audit trail records it. Filed pages cannot be
 * discarded; they belong to the matter's record. Its strokes still count as seen, so a later pen
 * sync does not bring the same writing back.
 */
export async function discardPage(storage: IStorage, userId: string, pageId: string): Promise<void> {
  const page = await getOwnPage(storage, pageId, userId);
  if (page.caseId || page.meetingSessionId) throw new InkError("A filed page cannot be discarded", 409, "already_filed");
  if (page.status === "discarded") return;
  const last = (page.lastWrittenAt ?? page.createdAt).getTime();
  if (page.status === "open" && Date.now() - last < DISCARD_IDLE_MS) {
    throw new InkError("This page is still being written. Try again in a moment.", 409, "still_writing");
  }
  await db.update(inkPages).set({ status: "discarded" }).where(and(eq(inkPages.id, page.id), isNull(inkPages.caseId)));
  await logAuditEvent(userId, "handwritten_page_discarded", {
    metadata: { pageId: page.id, source: page.source, strokeCount: page.strokeCount, wasStatus: page.status },
  });
}

/** File an unfiled page to a matter, into an existing session or a new handwritten session. */
export async function filePage(params: {
  storage: IStorage;
  userId: string;
  pageId: string;
  caseId: string;
  meetingSessionId?: string | null;
  /** File into a bot meeting (it follows the recording into its session). */
  meetingImportId?: string | null;
  /** File to the meeting LegalNote suggested for this page, re-checked here (never taken from the browser). */
  useSuggestion?: boolean;
  recordingType?: string;
  sessionTitle?: string;
}): Promise<InkPage> {
  const { storage, userId } = params;
  const page = await getOwnPage(storage, params.pageId, userId);
  if (page.caseId) throw new InkError("This page is already filed", 409, "already_filed");
  if (page.status === "discarded") throw new InkError("This page was discarded", 409, "discarded");
  if (page.status !== "closed") throw new InkError("This page is still being saved. Try again in a moment.", 409, "not_closed");

  let caseId = params.caseId;
  let meetingSessionId = params.meetingSessionId ?? null;
  let meetingImportId: string | null = null;
  let scheduledMeetingId: string | null = null;
  let sessionTitle = params.sessionTitle;
  if (params.useSuggestion) {
    const s = page.suggestedTarget;
    const { ownMeetingWindow } = await import("./penRegister");
    const meeting = s ? await ownMeetingWindow(userId, s.kind, s.id) : null;
    if (!s || !meeting) throw new InkError("That meeting can no longer be found. Choose a matter instead.", 409, "suggestion_gone");
    if (meeting.kind === "import") {
      params = { ...params, meetingImportId: meeting.id };
    } else {
      if (!meeting.caseId) throw new InkError("That meeting is not on a matter yet. Choose a matter.", 409, "meeting_no_matter");
      caseId = meeting.caseId;
      if (meeting.kind === "session") meetingSessionId = meeting.id;
      else {
        scheduledMeetingId = meeting.id;
        sessionTitle = meeting.title;
        // Another page from this meeting already filed: join its session.
        meetingSessionId = await sessionForScheduledMeeting(storage, userId, meeting.id, meeting.caseId);
      }
    }
  }
  if (params.meetingImportId) {
    const r = await resolveImportTarget(storage, userId, params.meetingImportId);
    if (!r.caseId) throw new InkError("That meeting is not on a matter yet. Choose a matter.", 409, "meeting_no_matter");
    caseId = r.caseId;
    meetingImportId = r.meetingImportId;
    meetingSessionId = r.meetingSessionId;
  }
  await checkTarget(storage, userId, caseId, meetingSessionId);

  const sessionId =
    meetingImportId
      ? null
      : (meetingSessionId ??
        (await newHandwrittenSession(storage, userId, caseId, params.recordingType, sessionTitle, page.firstWrittenAt ?? page.createdAt)));

  const [updated] = await db
    .update(inkPages)
    .set({ caseId, meetingSessionId: sessionId, meetingImportId, scheduledMeetingId })
    .where(and(eq(inkPages.id, page.id), isNull(inkPages.caseId)))
    .returning();
  if (!updated) throw new InkError("This page is already filed", 409, "already_filed");
  // It was read with another matter's names (the suggested meeting's), or none: read it again with
  // this matter's, unless the fee earner has already checked the reading.
  const namesFrom = page.suggestedTarget?.caseId ?? null;
  if (namesFrom !== caseId && !page.correctedLines && page.imageKey && page.recognitionStatus !== "processing") {
    await db.update(inkPages).set({ recognitionStatus: "processing" }).where(eq(inkPages.id, page.id));
    void recognisePage(page.id, userId, "filed_elsewhere");
  }
  await logAuditEvent(userId, "handwritten_page_filed", {
    caseId,
    metadata: { inkPageId: page.id, sessionId, meetingImportId, scheduledMeetingId, contentHash: page.contentHash, suggested: page.suggestedTarget ? `${page.suggestedTarget.kind}:${page.suggestedTarget.id}` : null },
  });
  return updated;
}

/** Pages ready to inform a note: closed, read, and not switched off by the fee earner. */
export async function handwrittenPagesForNote(sessionId: string, audioClock?: AudioClock | null): Promise<HandwrittenPageForNote[]> {
  const pages = await db
    .select()
    .from(inkPages)
    .where(and(eq(inkPages.meetingSessionId, sessionId), eq(inkPages.status, "closed"), eq(inkPages.includeInNote, true)))
    .orderBy(asc(inkPages.pageNumber), asc(inkPages.createdAt));
  return pages
    .map((p) => ({ source: p.source as InkSource, lines: placeLinesOnAudio(linesWithTimes(p), audioClock) }))
    .filter((p) => p.lines.length > 0);
}

/**
 * A meeting with handwriting and no recording (consent declined, court, police station):
 * the handwriting becomes the source text for the note, attributed line by line.
 */
export async function createNoteFromHandwriting(params: {
  storage: IStorage;
  userId: string;
  caseId: string;
  sessionId: string;
}): Promise<{ jobId: string; transcriptId: string }> {
  const { storage, userId, caseId, sessionId } = params;
  await checkTarget(storage, userId, caseId, sessionId);
  const session = await storage.getMeetingSession(sessionId);
  if (!session) throw new InkError("Session not found", 404, "session_not_found");
  const existing = await storage.getAudioRecordingBySession(sessionId);
  if (existing) throw new InkError("This session has a recording. Its note uses the handwriting automatically.", 409, "has_recording");

  const pending = await db
    .select({ id: inkPages.id })
    .from(inkPages)
    .where(and(eq(inkPages.meetingSessionId, sessionId), eq(inkPages.recognitionStatus, "processing")));
  if (pending.length > 0) throw new InkError("Some pages are still being read. Try again in a moment.", 409, "still_reading");

  const pages = await handwrittenPagesForNote(sessionId, null);
  const text = handwrittenSourceText(pages);
  if (text.length < 20) throw new InkError("There is not enough readable handwriting to make a note yet", 400, "too_little");

  const transcript = await storage.createTranscript({
    caseId,
    meetingSessionId: sessionId,
    content: text,
    utterances: pages
      .flatMap((p) => p.lines)
      .map((l, i) => ({ speaker: "Fee earner (handwritten note)", text: l.text, start: i, end: i + 1, confidence: 1 })),
    speakerCount: 1,
  } as any);

  await storage.updateMeetingSession(sessionId, { status: "processing" } as any);
  await storage.updateCase(
    caseId,
    { status: "processing", aiProcessingMetadata: { status: "processing", progress: 5, currentStep: "Preparing the note from your handwriting..." } } as any,
    userId,
  );

  const { jobQueue } = await import("./jobQueue");
  const jobId = await jobQueue.addJob("derive-transcript", {
    caseId,
    userId,
    transcriptId: transcript.id,
    sessionId,
    recordingType: session.recordingType || "file_note",
    meetingTimestamp: (session.startedAt ?? new Date()).toISOString(),
    durationSeconds: session.durationSeconds ?? null,
    // Handwriting is the fee earner's own notes: no client letter by default.
    generateClientLetter: false,
  });

  await logAuditEvent(userId, "handwritten_note_requested", {
    caseId,
    transcriptId: transcript.id,
    metadata: { sessionId, pages: pages.length, lines: pages.reduce((n, p) => n + p.lines.length, 0), jobId },
  });
  return { jobId, transcriptId: transcript.id };
}

/**
 * The picture of a page. A photo is shown exactly as taken. Pen and screen writing is drawn from
 * its sealed strokes, starting at the top of the page wherever it began on the paper.
 */
export async function pageImage(storage: IStorage, userId: string, pageId: string): Promise<{ buffer: Buffer; mime: string } | null> {
  const page = await getOwnPage(storage, pageId, userId);
  if (!page.imageKey) return null;
  const strokes = (page.strokes ?? []) as InkStroke[];
  if (page.source !== "photo" && strokes.length > 0) {
    return { buffer: Buffer.from(publishedPageSvg(strokes), "utf8"), mime: "image/svg+xml" };
  }
  const buffer = await (await objectStore()).getFile(page.imageKey);
  return { buffer, mime: page.imageMime || "image/png" };
}

/**
 * When a bot recording becomes a session, pages written during that meeting move into it.
 * Called from recording processing with every part of the joined recording.
 */
export async function attachMeetingPagesToSession(params: {
  importIds: string[];
  caseId: string;
  sessionId: string;
}): Promise<number> {
  const { inArray } = await import("drizzle-orm");
  if (params.importIds.length === 0) return 0;
  const moved = await db
    .update(inkPages)
    .set({ caseId: params.caseId, meetingSessionId: params.sessionId })
    .where(inArray(inkPages.meetingImportId, params.importIds))
    .returning({ id: inkPages.id, userId: inkPages.userId });
  for (const p of moved) {
    await logAuditEvent(p.userId, "handwritten_page_filed", {
      caseId: params.caseId,
      metadata: { inkPageId: p.id, sessionId: params.sessionId, via: "meeting_recording" },
    });
  }
  return moved.length;
}
