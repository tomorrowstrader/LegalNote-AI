import { and, eq, gte, lte } from "drizzle-orm";
import { meetingImports, meetingSessions, pens, scheduledMeetings, type Pen } from "@shared/schema";
import type { MeetingWindow } from "@shared/ink";
import { db } from "../db";
import { InkError } from "./inkService";

const MAC_RE = /^[0-9a-f]{12}$/;
export const macOf = (v: unknown): string | null => {
  const m = typeof v === "string" ? v.toLowerCase().replace(/[^0-9a-f]/g, "") : "";
  return MAC_RE.test(m) ? m : null;
};

/** A connection stays usable this long; after that the pen must connect (and prove protection) again. */
export const PEN_CONNECTION_TTL_MS = 18 * 3_600_000;
export const PEN_PROOFS = ["pen_asked", "set_now", "changed", "none"] as const;
export type PenProof = (typeof PEN_PROOFS)[number];

/**
 * The fee earner's own registered pen. With requirePassword, the writing must come through the
 * pen's current connection, and on that connection the pen must have shown it is protected
 * (it asked for its password, or one was set on it just then). Pages on an unprotected pen can be
 * read by anyone nearby, so it is not used for writing.
 */
export async function ownPen(
  userId: string,
  macAddress: unknown,
  opts: { requirePassword?: boolean; connectionId?: unknown } = {},
): Promise<Pen> {
  const mac = macOf(macAddress);
  if (!mac) throw new InkError("Connect your pen again.", 400, "pen_missing");
  const [pen] = await db.select().from(pens).where(eq(pens.macAddress, mac)).limit(1);
  if (!pen) throw new InkError("Connect your pen again so LegalNote can register it.", 404, "pen_not_registered");
  if (pen.userId !== userId) throw new InkError("This pen is registered to someone else. Ask your firm to move it to you.", 409, "pen_other_user");
  if (pen.status !== "active") throw new InkError("This pen is marked lost. Ask your firm to restore it.", 409, "pen_lost");
  if (opts.requirePassword) {
    if (!pen.passwordSet || !pen.connectionProof || pen.connectionProof === "none") {
      throw new InkError("Set a pen password before writing with this pen.", 403, "pen_password_required");
    }
    const fresh = pen.connectedAt && Date.now() - pen.connectedAt.getTime() < PEN_CONNECTION_TTL_MS;
    if (!pen.connectionId || opts.connectionId !== pen.connectionId || !fresh) {
      throw new InkError("The pen connected somewhere else, or a while ago. Connect it again here.", 409, "pen_reconnect");
    }
  }
  return pen;
}

const HOUR = 3_600_000;
const endOr = (start: Date, end: Date | null | undefined, durationSeconds?: number | null) =>
  end ? end.getTime() : durationSeconds ? start.getTime() + durationSeconds * 1000 : start.getTime() + HOUR;

/** The fee earner's meetings around a span of time: calendar, bot meetings and sessions. */
export async function meetingWindowsFor(userId: string, fromMs: number, toMs: number): Promise<MeetingWindow[]> {
  const from = new Date(fromMs - 12 * HOUR);
  const to = new Date(toMs + HOUR);
  const out: MeetingWindow[] = [];

  const imports = await db
    .select({
      id: meetingImports.id,
      title: meetingImports.meetingTitle,
      caseId: meetingImports.caseId,
      start: meetingImports.meetingStartTime,
      end: meetingImports.meetingEndTime,
      duration: meetingImports.durationSeconds,
      status: meetingImports.status,
      scheduledMeetingId: meetingImports.scheduledMeetingId,
    })
    .from(meetingImports)
    .where(and(eq(meetingImports.userId, userId), gte(meetingImports.meetingStartTime, from), lte(meetingImports.meetingStartTime, to)));
  const coveredScheduled = new Set<string>();
  for (const i of imports) {
    if (!i.start) continue;
    if (i.scheduledMeetingId) coveredScheduled.add(i.scheduledMeetingId);
    const end = i.status === "live" && !i.end ? Math.max(Date.now(), i.start.getTime()) : endOr(i.start, i.end, i.duration);
    out.push({ kind: "import", id: i.id, title: i.title || "Meeting", caseId: i.caseId ?? null, start: i.start.getTime(), end });
  }

  const sessions = await db
    .select({
      id: meetingSessions.id,
      title: meetingSessions.sessionTitle,
      caseId: meetingSessions.caseId,
      start: meetingSessions.startedAt,
      duration: meetingSessions.durationSeconds,
    })
    .from(meetingSessions)
    .where(and(eq(meetingSessions.createdBy, userId), gte(meetingSessions.startedAt, from), lte(meetingSessions.startedAt, to)));
  for (const s of sessions) {
    out.push({ kind: "session", id: s.id, title: s.title || "Session", caseId: s.caseId, start: s.start.getTime(), end: endOr(s.start, null, s.duration) });
  }

  const scheduled = await db
    .select({ id: scheduledMeetings.id, title: scheduledMeetings.title, caseId: scheduledMeetings.caseId, start: scheduledMeetings.startTime, end: scheduledMeetings.endTime })
    .from(scheduledMeetings)
    .where(and(eq(scheduledMeetings.userId, userId), gte(scheduledMeetings.startTime, from), lte(scheduledMeetings.startTime, to)));
  for (const m of scheduled) {
    if (coveredScheduled.has(m.id)) continue;
    out.push({ kind: "scheduled", id: m.id, title: m.title, caseId: m.caseId ?? null, start: m.start.getTime(), end: endOr(m.start, m.end) });
  }
  return out;
}

/** One of the fee earner's own meetings, re-checked from the database (never trusted from the browser). */
export async function ownMeetingWindow(userId: string, kind: unknown, id: unknown): Promise<MeetingWindow | null> {
  if (typeof id !== "string" || !id) return null;
  if (kind === "import") {
    const [i] = await db.select().from(meetingImports).where(and(eq(meetingImports.id, id), eq(meetingImports.userId, userId))).limit(1);
    return i?.meetingStartTime
      ? { kind, id, title: i.meetingTitle || "Meeting", caseId: i.caseId ?? null, start: i.meetingStartTime.getTime(), end: endOr(i.meetingStartTime, i.meetingEndTime, i.durationSeconds) }
      : null;
  }
  if (kind === "session") {
    const [s] = await db.select().from(meetingSessions).where(and(eq(meetingSessions.id, id), eq(meetingSessions.createdBy, userId))).limit(1);
    return s ? { kind, id, title: s.sessionTitle || "Session", caseId: s.caseId, start: s.startedAt.getTime(), end: endOr(s.startedAt, null, s.durationSeconds) } : null;
  }
  if (kind === "scheduled") {
    const [m] = await db.select().from(scheduledMeetings).where(and(eq(scheduledMeetings.id, id), eq(scheduledMeetings.userId, userId))).limit(1);
    return m ? { kind, id, title: m.title, caseId: m.caseId ?? null, start: m.startTime.getTime(), end: endOr(m.startTime, m.endTime) } : null;
  }
  return null;
}
