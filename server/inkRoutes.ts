import type { Express, NextFunction, Response } from "express";
import { isInkSource, INK_SOURCES, placeLinesOnAudio } from "@shared/ink";
import type { InkPage } from "@shared/schema";
import { isAuthenticated } from "./replitAuth";
import { storage } from "./storage";
import {
  appendStrokes,
  closePage,
  createNoteFromHandwriting,
  createPage,
  createPhotoPage,
  currentLines,
  filePage,
  getOwnPage,
  InkError,
  listSessionPages,
  listLeftOpenPenPages,
  listMatterPages,
  discardPage,
  listUnfiledPages,
  linesWithTimes,
  pageImage,
  requestRecognition,
  saveCorrections,
} from "./services/inkService";

/** What the browser gets: never the raw strokes unless asked, and never the storage key. */
function view(page: InkPage, withStrokes = false) {
  return {
    id: page.id,
    caseId: page.caseId,
    meetingSessionId: page.meetingSessionId,
    meetingImportId: page.meetingImportId,
    source: page.source,
    pageNumber: page.pageNumber,
    status: page.status,
    strokeCount: page.strokeCount,
    firstWrittenAt: page.firstWrittenAt,
    lastWrittenAt: page.lastWrittenAt,
    closedAt: page.closedAt,
    contentHash: page.contentHash,
    hasImage: !!page.imageKey,
    evidence: page.evidence,
    clockCheck: page.clockCheck,
    recognitionStatus: page.recognitionStatus,
    lines: currentLines(page),
    recognisedLines: page.recognisedLines ?? null,
    corrected: !!page.correctedLines,
    verifiedAt: page.verifiedAt,
    includeInNote: page.includeInNote,
    deviceLabel: page.deviceLabel,
    suggestedTarget: page.suggestedTarget ?? null,
    createdAt: page.createdAt,
    ...(withStrokes ? { strokes: page.strokes } : {}),
  };
}

function fail(res: Response, next: NextFunction, error: unknown) {
  if (error instanceof InkError) return res.status(error.statusCode).json({ message: error.message, code: error.code });
  next(error);
}

/** No pen writing for this long and the page counts as left open (the tab closed mid-meeting). */
const LEFT_OPEN_IDLE_MS = 15 * 60_000;

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

export async function registerInkRoutes(app: Express): Promise<void> {
  const multer = (await import("multer")).default;
  const photoUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 15 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, cb) => cb(null, file.mimetype === "image/jpeg" || file.mimetype === "image/png"),
  });

  // Open a page: for a matter's session, a live bot meeting, or unfiled.
  app.post("/api/ink/pages", isAuthenticated, async (req: any, res, next) => {
    try {
      const source = req.body?.source;
      if (!isInkSource(source)) return res.status(400).json({ message: `Source must be one of ${INK_SOURCES.join(", ")}` });
      if (source === "neolab_offline") return res.status(400).json({ message: "Pages from the pen's memory come in through the pen sync" });
      let deviceLabel = str(req.body?.deviceLabel);
      if (source === "neolab_live") {
        // Only a registered, password-protected pen, for an account allowed to test the pen.
        const { canTestPen } = await import("./penRoutes");
        if (!canTestPen(req.user.claims.sub, req.user.claims.email)) return res.status(404).json({ message: "Not found" });
        const { ownPen } = await import("./services/penRegister");
        const pen = await ownPen(req.user.claims.sub, req.body?.macAddress, { requirePassword: true, connectionId: req.body?.connectionId });
        deviceLabel = [pen.subName || pen.deviceName, pen.label].filter(Boolean).join(" · ") || "Smartpen";
      }
      const page = await createPage({
        storage,
        userId: req.user.claims.sub,
        source,
        caseId: str(req.body?.caseId),
        meetingSessionId: str(req.body?.meetingSessionId),
        meetingImportId: str(req.body?.meetingImportId),
        scheduledMeetingId: str(req.body?.scheduledMeetingId),
        recordingType: str(req.body?.recordingType),
        pageRef: str(req.body?.pageRef),
        deviceLabel,
        penClockMs: null,
      });
      res.status(201).json(view(page));
    } catch (error) {
      fail(res, next, error);
    }
  });

  app.post("/api/ink/pages/:id/strokes", isAuthenticated, async (req: any, res, next) => {
    try {
      const result = await appendStrokes({
        storage,
        userId: req.user.claims.sub,
        pageId: req.params.id,
        strokes: req.body?.strokes,
        sentAtDeviceMs: Number(req.body?.sentAt),
      });
      res.json(result);
    } catch (error) {
      fail(res, next, error);
    }
  });

  app.post("/api/ink/pages/:id/close", isAuthenticated, async (req: any, res, next) => {
    try {
      const page = await closePage({ storage, userId: req.user.claims.sub, pageId: req.params.id, renderedPng: req.body?.png });
      res.json(view(page));
    } catch (error) {
      fail(res, next, error);
    }
  });

  /** Turn a sealed page into text: one never read, or one whose reading failed. */
  app.post("/api/ink/pages/:id/recognise", isAuthenticated, async (req: any, res, next) => {
    try {
      const page = await requestRecognition({ storage, userId: req.user.claims.sub, pageId: req.params.id, renderedPng: req.body?.png });
      res.json(view(page));
    } catch (error) {
      fail(res, next, error);
    }
  });

  app.post("/api/ink/photos", isAuthenticated, photoUpload.single("photo"), async (req: any, res, next) => {
    try {
      if (!req.file) return res.status(400).json({ message: "Choose a JPEG or PNG photo of the page" });
      const page = await createPhotoPage({
        storage,
        userId: req.user.claims.sub,
        caseId: str(req.body?.caseId),
        meetingSessionId: str(req.body?.meetingSessionId),
        recordingType: str(req.body?.recordingType),
        file: req.file,
      });
      res.status(201).json(view(page));
    } catch (error) {
      fail(res, next, error);
    }
  });

  app.get("/api/ink/pages/:id", isAuthenticated, async (req: any, res, next) => {
    try {
      const page = await getOwnPage(storage, req.params.id, req.user.claims.sub);
      res.json(view(page, req.query.strokes === "1"));
    } catch (error) {
      fail(res, next, error);
    }
  });

  app.get("/api/ink/pages/:id/image", isAuthenticated, async (req: any, res, next) => {
    try {
      const img = await pageImage(storage, req.user.claims.sub, req.params.id);
      if (!img) return res.status(404).json({ message: "No image for this page" });
      res.setHeader("Content-Type", img.mime);
      res.setHeader("Cache-Control", "private, no-store");
      res.send(img.buffer);
    } catch (error) {
      fail(res, next, error);
    }
  });

  app.put("/api/ink/pages/:id/lines", isAuthenticated, async (req: any, res, next) => {
    try {
      const page = await saveCorrections({
        storage,
        userId: req.user.claims.sub,
        pageId: req.params.id,
        lines: req.body?.lines,
        includeInNote: typeof req.body?.includeInNote === "boolean" ? req.body.includeInNote : undefined,
      });
      res.json(view(page));
    } catch (error) {
      fail(res, next, error);
    }
  });

  app.get("/api/cases/:caseId/sessions/:sessionId/ink", isAuthenticated, async (req: any, res, next) => {
    try {
      const pages = await listSessionPages(storage, req.user.claims.sub, req.params.caseId, req.params.sessionId);
      // Each line's place in the recording, so it can be played from the moment it was written.
      const session = await storage.getMeetingSession(req.params.sessionId);
      const clock = session && session.caseId === req.params.caseId ? session.audioClock : null;
      res.json(pages.map((p) => ({ ...view(p), lines: placeLinesOnAudio(linesWithTimes(p), clock) })));
    } catch (error) {
      fail(res, next, error);
    }
  });

  /** Handwritten pages filed to the matter, for its Notes. */
  app.get("/api/cases/:caseId/ink", isAuthenticated, async (req: any, res, next) => {
    try {
      const pages = await listMatterPages(storage, req.user.claims.sub, req.params.caseId);
      res.json(pages.map((p) => view(p)));
    } catch (error) {
      fail(res, next, error);
    }
  });

  /** Pen pages left open (the tab closed mid-meeting), for the client to seal. */
  app.get("/api/ink/left-open", isAuthenticated, async (req: any, res, next) => {
    try {
      const pages = await listLeftOpenPenPages(req.user.claims.sub, LEFT_OPEN_IDLE_MS);
      res.json(pages.map((p) => view(p, true)));
    } catch (error) {
      fail(res, next, error);
    }
  });

  app.get("/api/ink/unfiled", isAuthenticated, async (req: any, res, next) => {
    try {
      const pages = await listUnfiledPages(req.user.claims.sub);
      res.json(pages.filter((p) => !p.meetingImportId).map((p) => view(p)));
    } catch (error) {
      fail(res, next, error);
    }
  });

  app.post("/api/ink/pages/:id/discard", isAuthenticated, async (req: any, res, next) => {
    try {
      await discardPage(storage, req.user.claims.sub, req.params.id);
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/ink/pages/:id/file", isAuthenticated, async (req: any, res, next) => {
    try {
      const caseId = str(req.body?.caseId);
      const meetingImportId = str(req.body?.meetingImportId);
      const useSuggestion = req.body?.useSuggestion === true;
      if (!caseId && !meetingImportId && !useSuggestion) return res.status(400).json({ message: "Choose a matter" });
      const page = await filePage({
        storage,
        userId: req.user.claims.sub,
        pageId: req.params.id,
        caseId: caseId ?? "",
        meetingSessionId: str(req.body?.meetingSessionId),
        meetingImportId,
        useSuggestion,
        recordingType: str(req.body?.recordingType) ?? undefined,
        sessionTitle: str(req.body?.sessionTitle) ?? undefined,
      });
      res.json(view(page));
    } catch (error) {
      fail(res, next, error);
    }
  });

  // A meeting with handwriting and no recording: make the note from the handwriting.
  app.post("/api/cases/:caseId/sessions/:sessionId/ink/note", isAuthenticated, async (req: any, res, next) => {
    try {
      const result = await createNoteFromHandwriting({
        storage,
        userId: req.user.claims.sub,
        caseId: req.params.caseId,
        sessionId: req.params.sessionId,
      });
      res.status(202).json(result);
    } catch (error) {
      fail(res, next, error);
    }
  });
}
