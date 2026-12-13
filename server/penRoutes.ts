import crypto from "crypto";
import fs from "fs";
import path from "path";
import type { Express, NextFunction, Response } from "express";
import { eq } from "drizzle-orm";
import { pens, type Pen } from "@shared/schema";
import {
  clockConsistentWithHistory,
  evaluateClockCheck,
  onPenTestList,
  planPenBlocks,
  type ClockCheck,
  type PenClockReading,
} from "@shared/ink";
import { db } from "./db";
import { isAuthenticated } from "./replitAuth";
import { getAdminUserId } from "./accessAllowlist";
import { logAuditEvent } from "./auditMiddleware";
import { storage } from "./storage";
import { createPage, existingPenStrokeKeys, InkError } from "./services/inkService";
import { macOf, meetingWindowsFor, ownMeetingWindow, ownPen, PEN_PROOFS, type PenProof } from "./services/penRegister";

/**
 * NeoLAB smartpen, for testing only. The NeoLAB SDK is GPL and its commercial permission is not
 * signed, so the pen bundle is served only to accounts allowed to test it (the LegalNote admin,
 * plus PEN_TEST_USER_IDS: user ids or sign-in emails) and is never part of the public app bundle.
 * See vendor/neolab-web-sdk2.
 */
export function canTestPen(userId: string | undefined | null, email?: string | null): boolean {
  if (!userId) return false;
  if (userId === getAdminUserId()) return true;
  return onPenTestList(process.env.PEN_TEST_USER_IDS, userId, email);
}

const MAX_READINGS = 100;

function penOnly(req: any, res: Response, next: NextFunction) {
  if (!canTestPen(req.user?.claims?.sub, req.user?.claims?.email)) return res.status(404).json({ message: "Not found" });
  next();
}

const str = (v: unknown, max = 80) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

function view(pen: Pen) {
  const readings = pen.clockReadings ?? [];
  return {
    macAddress: pen.macAddress,
    deviceName: pen.deviceName,
    subName: pen.subName,
    firmware: pen.firmware,
    label: pen.label,
    passwordSet: pen.passwordSet,
    status: pen.status,
    registeredAt: pen.registeredAt,
    lastSeenAt: pen.lastSeenAt,
    lastReading: readings[readings.length - 1] ?? null,
  };
}

function fail(res: Response, next: NextFunction, error: unknown) {
  if (error instanceof InkError) return res.status(error.statusCode).json({ message: error.message, code: error.code });
  next(error);
}

let devBundle: Promise<string> | null = null;
async function penBundle(): Promise<string | null> {
  const built = path.resolve(process.cwd(), "dist/pen/neolab-pen.js");
  if (process.env.NODE_ENV === "production") return fs.existsSync(built) ? fs.readFileSync(built, "utf8") : null;
  // Development: build it in memory once, from the same settings as scripts/build-pen.mjs.
  devBundle ??= (async () => {
    const esbuild = await import("esbuild");
    // @ts-ignore plain .mjs build settings
    const { PEN_BUILD } = await import("../scripts/build-pen.mjs");
    const out = await esbuild.build({ ...PEN_BUILD, write: false, minify: false });
    const file = out.outputFiles?.[0];
    if (!file) throw new Error("Pen bundle build produced no output");
    return file.text;
  })();
  devBundle.catch(() => (devBundle = null));
  return devBundle;
}

export function registerPenRoutes(app: Express): void {
  app.get("/api/pen/access", isAuthenticated, (req: any, res) => {
    res.json({ enabled: canTestPen(req.user?.claims?.sub, req.user?.claims?.email) });
  });

  // The NeoLAB bundle itself: only to pen testers, never cached by anything shared.
  app.get("/api/pen/sdk.js", isAuthenticated, penOnly, async (_req, res, next) => {
    try {
      const code = await penBundle();
      if (!code) return res.status(503).json({ message: "The pen bundle has not been built" });
      res.setHeader("Content-Type", "application/javascript; charset=utf-8");
      res.setHeader("Cache-Control", "private, no-store");
      res.send(code);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/pen/pens", isAuthenticated, penOnly, async (req: any, res) => {
    const rows = await db.select().from(pens).where(eq(pens.userId, req.user.claims.sub));
    res.json(rows.map(view));
  });

  // Called on every connection: registers a new pen to this fee earner, or refuses someone else's.
  app.post("/api/pen/register", isAuthenticated, penOnly, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const mac = macOf(req.body?.macAddress);
      if (!mac) return res.status(400).json({ message: "Pen address missing" });
      const details = {
        deviceName: str(req.body?.deviceName),
        subName: str(req.body?.subName),
        firmware: str(req.body?.firmware, 20),
        protocol: str(req.body?.protocol, 20),
        lastSeenAt: new Date(),
      };
      // What the pen itself showed on this connection. The digits never reach LegalNote.
      const proof: PenProof = (PEN_PROOFS as readonly string[]).includes(req.body?.proof) ? req.body.proof : "none";
      const connection = {
        passwordSet: proof !== "none",
        connectionId: crypto.randomUUID(),
        connectionProof: proof,
        connectedAt: new Date(),
      };
      const [existing] = await db.select().from(pens).where(eq(pens.macAddress, mac)).limit(1);
      if (existing && existing.userId !== userId) {
        throw new InkError("This pen is registered to someone else. Ask your firm to move it to you.", 409, "pen_other_user");
      }
      if (existing?.status === "lost") throw new InkError("This pen is marked lost. Ask your firm to restore it.", 409, "pen_lost");
      let pen: Pen;
      if (existing) {
        [pen] = await db.update(pens).set({ ...details, ...connection }).where(eq(pens.id, existing.id)).returning();
      } else {
        [pen] = await db.insert(pens).values({ userId, macAddress: mac, ...details, ...connection }).returning();
        await logAuditEvent(userId, "pen_registered", { metadata: { penId: pen.id, deviceName: pen.deviceName, subName: pen.subName, firmware: pen.firmware } });
      }
      if (proof === "set_now") await logAuditEvent(userId, "pen_password_set", { metadata: { penId: pen.id } });
      else if (proof === "changed") await logAuditEvent(userId, "pen_password_changed", { metadata: { penId: pen.id } });
      else await logAuditEvent(userId, "pen_connected", { metadata: { penId: pen.id, protected: proof === "pen_asked" } });
      res.json({ ...view(pen), connectionId: pen.connectionId });
    } catch (error) {
      fail(res, next, error);
    }
  });

  // A clock reading, stamped with server time on arrival. "on_connect" must be sent before any reset.
  app.post("/api/pen/clock", isAuthenticated, penOnly, async (req: any, res, next) => {
    try {
      // The browser says how long ago it received the reading from the pen (a duration, so its own
      // clock does not matter); server time of the reading is arrival time minus that.
      const readAgoMs = Math.max(0, Math.min(10_000, Number(req.body?.readAgoMs) || 0));
      const serverMs = Math.round(Date.now() - readAgoMs);
      const userId = req.user.claims.sub;
      const mac = macOf(req.body?.macAddress);
      const penClockMs = Number(req.body?.penClockMs);
      const label = req.body?.label;
      if (!mac || !Number.isFinite(penClockMs) || !["on_connect", "after_reset", "reread"].includes(label)) {
        return res.status(400).json({ message: "Clock reading incomplete" });
      }
      const pen = await ownPen(userId, mac);
      const history = pen.clockReadings ?? [];
      const reading: PenClockReading = {
        id: crypto.randomUUID(),
        label,
        penClockMs,
        serverMs,
        offsetMs: Math.round(penClockMs - serverMs),
        at: new Date(serverMs).toISOString(),
      };
      const consistent = clockConsistentWithHistory(reading.offsetMs, history, serverMs);
      await db
        .update(pens)
        .set({ clockReadings: [...history, reading].slice(-MAX_READINGS), lastSeenAt: new Date(serverMs) })
        .where(eq(pens.id, pen.id));
      await logAuditEvent(userId, "pen_clock_checked", {
        metadata: { penId: pen.id, label, offsetMs: reading.offsetMs, consistentWithHistory: consistent },
      });
      res.json({ reading, consistentWithHistory: consistent });
    } catch (error) {
      fail(res, next, error);
    }
  });

  // Plan pages written away from LegalNote: correct their times by the clock reading taken on
  // connect, drop strokes already stored, and split them so no block spans two meetings.
  app.post("/api/pen/offline/plan", isAuthenticated, penOnly, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const pen = await ownPen(userId, req.body?.macAddress, { requirePassword: true, connectionId: req.body?.connectionId });
      const pageRef = str(req.body?.pageRef, 64);
      const strokes: unknown = req.body?.strokes;
      if (!pageRef || !Array.isArray(strokes)) return res.status(400).json({ message: "Page and strokes needed" });
      const check = clockCheckFor(pen, str(req.body?.clockReadingId, 64));
      const offset = check?.offsetMs ?? 0;
      const seen = await existingPenStrokeKeys(userId, pageRef);
      const fresh = strokes
        .filter((x: any) => x && typeof x.key === "string" && Number.isFinite(Number(x.d)) && !seen.has(x.key))
        .map((x: any) => ({ key: x.key as string, at: Number(x.d) - offset }));
      if (fresh.length === 0) return res.json({ blocks: [], clockChecked: !!check });
      const from = Math.min(...fresh.map((f) => f.at));
      const to = Math.max(...fresh.map((f) => f.at));
      const windows = await meetingWindowsFor(userId, from, to);
      res.json({ blocks: planPenBlocks(fresh, windows), clockChecked: !!check });
    } catch (error) {
      fail(res, next, error);
    }
  });

  // Open one block of synced pen writing as its own page. It always waits in Unfiled pages, with
  // the meeting it was written in offered as a suggestion: nothing reaches a matter until the fee
  // earner confirms where it belongs.
  app.post("/api/pen/offline/pages", isAuthenticated, penOnly, async (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;
      const pen = await ownPen(userId, req.body?.macAddress, { requirePassword: true, connectionId: req.body?.connectionId });
      const pageRef = str(req.body?.pageRef, 64);
      if (!pageRef) return res.status(400).json({ message: "Page needed" });
      const clockCheck = clockCheckFor(pen, str(req.body?.clockReadingId, 64));
      const s = req.body?.suggestion;
      const w = s ? await ownMeetingWindow(userId, s.kind, s.id) : null;
      const page = await createPage({
        storage,
        userId,
        source: "neolab_offline",
        pageRef,
        deviceLabel: [pen.subName || pen.deviceName, pen.label].filter(Boolean).join(" · ") || "Smartpen",
        clockCheck,
        suggestedTarget: w ? { ...w, afterEnd: s?.afterEnd === true } : null,
      });
      res.status(201).json({ id: page.id, meetingSessionId: page.meetingSessionId, caseId: page.caseId, evidence: page.evidence });
    } catch (error) {
      fail(res, next, error);
    }
  });
}

/** The clock check for pages synced on this connection: only a reading taken on connect, before any reset. */
function clockCheckFor(pen: Pen, readingId: string | null): ClockCheck | null {
  const history = pen.clockReadings ?? [];
  const idx = readingId ? history.findIndex((r) => r.id === readingId) : -1;
  if (idx < 0 || history[idx].label !== "on_connect") return null;
  const r = history[idx];
  return {
    ...evaluateClockCheck(r.penClockMs, r.serverMs),
    measuredBeforeReset: true,
    consistentWithHistory: clockConsistentWithHistory(r.offsetMs, history.slice(0, idx), r.serverMs),
  };
}
