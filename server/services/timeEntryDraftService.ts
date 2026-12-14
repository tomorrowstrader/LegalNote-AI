import { storage } from "../storage";
import type { TimeEntry } from "@shared/schema";
import { isClientMatterKind } from "@shared/matterKinds";

const SIX_MINUTE_UNIT = 6;

/**
 * Record the time for a completed session on the matter's ledger, once per meetingSessionId.
 * LegalNote's own recording length is the measure, so it goes on as confirmed time: the fee
 * earner can still change or delete it. When LegalNote is sent back in and the meeting grows,
 * the same entry grows with it, unless the fee earner has changed it or it is already in Clio.
 */
export async function ensureDraftTimeEntryForSession(params: {
  caseId: string;
  userId: string;
  sessionId: string;
  durationSeconds?: number | null;
  description?: string;
}): Promise<TimeEntry | null> {
  const { caseId, userId, sessionId, durationSeconds, description } = params;

  const existing = await storage.getTimeEntriesByCase(caseId);
  const linked = existing.find((e) => e.meetingSessionId === sessionId) ?? null;

  const session = await storage.getMeetingSession(sessionId);
  if (!session || session.caseId !== caseId) {
    return null;
  }

  const caseRecord = await storage.getCase(caseId, userId);
  if (!caseRecord || !isClientMatterKind(caseRecord.matterKind)) {
    return null;
  }

  const recording = await storage.getAudioRecordingBySession(sessionId);
  const seconds = [durationSeconds, session.durationSeconds, recording?.duration].find((s) => s != null && s > 0);
  if (seconds == null) {
    // A made-up time would end up on a bill, so leave this for the fee earner to enter.
    console.warn(`[TimeEntryDraft] No duration known for session ${sessionId}; no draft created.`);
    return null;
  }
  const durationMinutes = Math.ceil(seconds / 60);

  const sessionTitle = session.sessionTitle?.trim();
  const entryDescription =
    description?.trim() ||
    (sessionTitle ? `Meeting: ${sessionTitle}` : "Meeting time (recorded by LegalNote)");

  if (linked) {
    const untouched =
      !linked.clioTimeEntryId &&
      (linked.description === entryDescription || linked.description === "Meeting time (auto-drafted from session)");
    if (!untouched || linked.durationMinutes >= durationMinutes) return linked;
    const grown = await storage.updateTimeEntry(linked.id, { durationMinutes });
    await storage.createAuditLog({
      eventType: "time_entry_updated",
      userId,
      caseId,
      ipAddress: "server-process",
      metadata: {
        timeEntryId: linked.id,
        meetingSessionId: sessionId,
        before: { durationMinutes: linked.durationMinutes },
        after: { durationMinutes },
        units: Math.ceil(durationMinutes / SIX_MINUTE_UNIT),
        sourceDurationSeconds: seconds,
        action: "auto_extend",
      },
      severity: "info",
    });
    return grown ?? linked;
  }

  const user = await storage.getUser(userId);
  const hourlyRate = user?.hourlyRate ?? "0.00";

  const entry = await storage.createTimeEntry({
    caseId,
    userId,
    meetingSessionId: sessionId,
    durationMinutes,
    description: entryDescription,
    hourlyRate,
    status: "confirmed",
  });

  await storage.createAuditLog({
    eventType: "time_entry_created",
    userId,
    caseId,
    ipAddress: "server-process",
    metadata: {
      timeEntryId: entry.id,
      meetingSessionId: sessionId,
      durationMinutes: entry.durationMinutes,
      units: Math.ceil(entry.durationMinutes / SIX_MINUTE_UNIT),
      sourceDurationSeconds: seconds,
      action: "auto_record",
      status: "confirmed",
    },
    severity: "info",
  });

  return entry;
}
