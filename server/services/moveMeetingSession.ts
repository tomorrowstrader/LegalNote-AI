import type { Request } from "express";
import type { Case, ConsentLog } from "@shared/schema";
import type { IStorage, SessionMoveRecords } from "../storage";
import { checkRecoveredMoveTarget } from "@shared/recoveredRecordingMove";
import {
  normaliseMoveReason,
  SESSION_MOVE_MESSAGES,
  sessionMoveBlock,
  sessionMoveHoldReason,
} from "@shared/sessionMove";
import type { RecordConsentEventInput } from "./recordConsentEvent";

type MoveStorage = Pick<
  IStorage,
  | "getCase"
  | "updateCase"
  | "getMeetingSession"
  | "getMeetingSessionsByCase"
  | "getDocumentsByCase"
  | "getConsentLogsByCase"
  | "getAudioRecordingsByCaseId"
  | "countSessionlessRecords"
  | "moveMeetingSessionRecords"
  | "createAuditLog"
>;

export interface MoveMeetingSessionDeps {
  storage: MoveStorage;
  recordConsent(input: RecordConsentEventInput): Promise<unknown>;
  /** Applies the storage-level hold to every recording on a held matter. */
  syncObjectHolds(caseId: string, userId: string, req?: Request): Promise<unknown>;
  clearGraceWindow(caseId: string, userId: string, req?: Request): Promise<unknown>;
  now?: () => Date;
}

export interface MoveMeetingSessionInput {
  sessionId: string;
  targetCaseId: unknown;
  practiceArea?: unknown;
  reason: unknown;
  userId: string;
  practiceAreas: readonly string[];
  req?: Request;
}

export type MoveMeetingSessionResult =
  | {
      ok: true;
      fromCaseId: string;
      toCaseId: string;
      sessionId: string;
      holdCarried: boolean;
      consentCarried: number;
      consentError: string | null;
      moved: SessionMoveRecords["counts"];
    }
  | { ok: false; status: number; message: string };

const sealedConsentFor = (logs: ConsentLog[], audioIds: Set<string>) =>
  logs.filter((log) => !!log.audioRecordingId && audioIds.has(log.audioRecordingId) && log.sealingStatus === "sealed");

/**
 * Moves a filed session to another matter in the firm, with its recording, transcript,
 * documents (adopted ones too), handwriting and time. Sealed consent cannot change, so it is
 * carried: a new sealed record on the destination keeps the original wording, time and
 * solicitor, and points back to the original. Both matters' audit trails record the move.
 */
export async function moveMeetingSession(
  deps: MoveMeetingSessionDeps,
  input: MoveMeetingSessionInput,
): Promise<MoveMeetingSessionResult> {
  const { storage, now = () => new Date() } = deps;
  const { userId, req } = input;
  const ip = req?.ip || req?.socket?.remoteAddress;

  if (typeof input.targetCaseId !== "string" || !input.targetCaseId) {
    return { ok: false, status: 400, message: "Choose the matter to move this meeting to." };
  }

  const session = await storage.getMeetingSession(input.sessionId);
  if (!session) return { ok: false, status: 404, message: "Meeting not found." };
  // Firm-scoped: the user must be able to open both matters.
  const source = await storage.getCase(session.caseId, userId);
  if (!source) return { ok: false, status: 404, message: "Meeting not found." };
  const target = await storage.getCase(input.targetCaseId, userId);

  const targetCheck = checkRecoveredMoveTarget({
    sourceCaseId: source.id,
    target: target ?? null,
    recordingType: session.recordingType,
    practiceArea: input.practiceArea,
    practiceAreas: input.practiceAreas,
  });
  if (!targetCheck.ok) return targetCheck;
  const targetCase = target!;

  // Consent and document reads are scoped to the matter's creator. Access for this user was
  // checked firm-wide above, so read them as the creator, or a colleague's move would miss them.
  const ownerId = source.createdBy;
  const [sessions, consentLogs, sessionlessRecordCount, sourceDocs, sourceAudio] = await Promise.all([
    storage.getMeetingSessionsByCase(source.id, userId),
    storage.getConsentLogsByCase(source.id, ownerId),
    storage.countSessionlessRecords(source.id),
    storage.getDocumentsByCase(source.id, ownerId),
    storage.getAudioRecordingsByCaseId(source.id),
  ]);
  const sessionDocs = sourceDocs.filter((doc) => doc.meetingSessionId === session.id);
  const sessionAudioIds = new Set(sourceAudio.filter((a) => a.meetingSessionId === session.id).map((a) => a.id));
  const sessionConsent = sealedConsentFor(consentLogs, sessionAudioIds);
  const reason = normaliseMoveReason(input.reason);

  const block = sessionMoveBlock({
    sessionStatus: session.status,
    caseStatus: source.status,
    sessionlessRecordCount,
    sessionCount: sessions.length,
    consentWithdrawn: sessionConsent.some((log) => log.consentWithdrawn),
    reason,
  });
  if (block) return { ok: false, status: block === "no_reason" ? 400 : 409, message: SESSION_MOVE_MESSAGES[block] };

  if (targetCheck.setPracticeArea) {
    await storage.updateCase(targetCase.id, { practiceArea: targetCheck.setPracticeArea as Case["practiceArea"] }, userId);
  }

  // The hold goes first, so the audio is never on an unheld matter while it moves.
  let holdCarried = false;
  if (source.litigationHold && !targetCase.litigationHold) {
    const holdReason = sessionMoveHoldReason(source.title, source.litigationHoldReason);
    await storage.updateCase(
      targetCase.id,
      {
        litigationHold: true,
        litigationHoldAppliedAt: now(),
        litigationHoldAppliedBy: userId,
        litigationHoldReason: holdReason,
        litigationHoldReleasedAt: null,
        litigationHoldReleasedBy: null,
      },
      userId,
    );
    await deps.clearGraceWindow(targetCase.id, userId, req);
    await storage.createAuditLog({
      eventType: "litigation_hold_applied",
      userId,
      caseId: targetCase.id,
      ipAddress: ip,
      metadata: {
        reason: holdReason,
        appliedBy: userId,
        carriedFromCaseId: source.id,
        previousHoldStatus: false,
        caseTitle: targetCase.title,
        actionTimestamp: now().toISOString(),
      },
      severity: "critical",
    });
    holdCarried = true;
  }

  const moved = await storage.moveMeetingSessionRecords(session.id, source.id, targetCase.id);
  if (!moved) return { ok: false, status: 409, message: "This meeting was changed while you were moving it. Nothing was moved." };

  if (holdCarried || targetCase.litigationHold) {
    await deps.syncObjectHolds(targetCase.id, userId, req);
  }

  const movedAudio = new Set(moved.audioRecordingIds);
  const toCarry = sessionConsent.filter((log) => log.consentGiven && movedAudio.has(log.audioRecordingId!));

  const adoptedDocumentIds = sessionDocs.filter((doc) => doc.status === "approved").map((doc) => doc.id);
  const auditBase = {
    fromCaseId: source.id,
    toCaseId: targetCase.id,
    sessionId: session.id,
    movedBy: userId,
    reason,
    moved: moved.counts,
    audioRecordingIds: moved.audioRecordingIds,
    documentIds: moved.documentIds,
    adoptedDocumentIds,
    sealedConsentLogIds: toCarry.map((log) => log.id),
    holdCarried,
    sessionStartedAt: session.startedAt ? new Date(session.startedAt).toISOString() : null,
    actionTimestamp: now().toISOString(),
  };
  await storage.createAuditLog({
    eventType: "meeting_session_moved",
    userId,
    caseId: targetCase.id,
    ipAddress: ip,
    metadata: { ...auditBase, direction: "in" },
    severity: "warning",
  });
  await storage.createAuditLog({
    eventType: "meeting_session_moved",
    userId,
    caseId: source.id,
    ipAddress: ip,
    metadata: { ...auditBase, direction: "out" },
    severity: "warning",
  });

  let consentCarried = 0;
  let consentError: string | null = null;
  for (const log of toCarry) {
    try {
      await deps.recordConsent({
        caseId: targetCase.id,
        audioRecordingId: log.audioRecordingId,
        solicitorId: log.solicitorId,
        consentGiven: true,
        consentTimestamp: new Date(log.consentTimestamp),
        disclaimerScriptVersion: log.disclaimerScriptVersion,
        disclaimerWordingText: log.disclaimerWordingText,
        consentModality: log.consentModality as RecordConsentEventInput["consentModality"],
        lawfulBasis: (log.lawfulBasis ?? null) as RecordConsentEventInput["lawfulBasis"],
        recordingPurpose: log.recordingPurpose,
        ipAddress: log.ipAddress,
        source: "meeting_session_move",
        matterAccessCheckedForUserId: userId,
        req,
        auditMetadataExtras: {
          carriedFromConsentLogId: log.id,
          movedFromCaseId: source.id,
          movedBy: userId,
          sessionId: session.id,
        },
      });
      consentCarried++;
    } catch {
      consentError = "The meeting moved, but its consent record could not be carried. Record consent on this matter before producing anything again.";
    }
  }

  return {
    ok: true,
    fromCaseId: source.id,
    toCaseId: targetCase.id,
    sessionId: session.id,
    holdCarried,
    consentCarried,
    consentError,
    moved: moved.counts,
  };
}
