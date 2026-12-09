/**
 * Moving a filed session to the matter it belongs to: the rules that decide whether it can move.
 * Anyone in the firm who can open both matters may move it. Everything tied to the session moves,
 * adopted documents included, and both matters' audit trails record it.
 */

export type SessionMoveBlock =
  | "processing"
  | "sessionless_records"
  | "consent_withdrawn"
  | "no_reason";

export const SESSION_MOVE_MESSAGES: Record<SessionMoveBlock, string> = {
  processing: "This meeting is still being processed. Wait until it finishes, then move it.",
  sessionless_records:
    "This matter holds older records that are not tied to a meeting, so this meeting cannot be moved automatically.",
  consent_withdrawn:
    "Consent for this recording was withdrawn. It stays on this matter, where the withdrawal is recorded.",
  no_reason: "Say briefly why the meeting is moving. It goes on both matters' audit trails.",
};

export const SESSION_MOVE_REASON_MAX = 300;

export interface SessionMoveFacts {
  sessionStatus: string | null | undefined;
  caseStatus: string | null | undefined;
  /** Sessionless transcripts, documents or recordings on the source matter. */
  sessionlessRecordCount: number;
  /** Sessions on the source matter, this one included. */
  sessionCount: number;
  consentWithdrawn: boolean;
  reason: unknown;
}

export function normaliseMoveReason(reason: unknown): string {
  return typeof reason === "string" ? reason.trim().slice(0, SESSION_MOVE_REASON_MAX) : "";
}

export function sessionMoveBlock(facts: SessionMoveFacts): SessionMoveBlock | null {
  if (facts.sessionStatus === "processing" || facts.caseStatus === "processing") return "processing";
  // With one session, older sessionless records could belong to it, so a move would split them.
  if (facts.sessionlessRecordCount > 0 && facts.sessionCount <= 1) return "sessionless_records";
  if (facts.consentWithdrawn) return "consent_withdrawn";
  if (normaliseMoveReason(facts.reason).length < 3) return "no_reason";
  return null;
}

/** The hold reason written on the destination matter when a hold travels with a moved meeting. */
export function sessionMoveHoldReason(sourceTitle: string, sourceReason: string | null | undefined): string {
  const original = sourceReason?.trim() ? ` Original reason: ${sourceReason.trim()}` : "";
  return `Carried over with a meeting moved from "${sourceTitle}".${original}`;
}
