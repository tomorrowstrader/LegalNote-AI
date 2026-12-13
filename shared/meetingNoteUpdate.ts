/**
 * When LegalNote goes back into a meeting after the note was made, the meeting's
 * recording is joined again and transcribed again. These rules decide what happens
 * to the note already on the file.
 *
 * Pure functions only, shared by the server and the matter page.
 */

export type NoteVersionLike = {
  versionType: string;
  status?: string | null;
  approvedAt?: Date | string | null;
};

/**
 * "update": the note is still LegalNote's own draft, so the next version is made
 * from the whole meeting. "offer": the fee earner has edited or adopted it, so it is
 * never changed; an updated version is offered instead.
 */
export function noteUpdateAction(versions: NoteVersionLike[]): "update" | "offer" {
  const touched = versions.some(
    (v) => v.versionType !== "system_generated" || v.status === "approved" || !!v.approvedAt,
  );
  return touched ? "offer" : "update";
}

export type TranscriptLike = { id: string; createdAt: Date | string };
export type ActiveNoteLike = {
  id: string;
  type: string;
  isActive: boolean;
  transcriptSnapshotId?: string | null;
};

const PRIMARY_NOTE_TYPES = ["attendance_note", "meeting_notes"];

/**
 * The note an updated version is waiting for: the session's newest transcript has no
 * note of its own, and the current note was made from an earlier transcript.
 * Null when the note is up to date.
 */
export function pendingNoteUpdate(
  transcripts: TranscriptLike[],
  notes: ActiveNoteLike[],
): { documentId: string; transcriptId: string } | null {
  if (transcripts.length < 2) return null;
  const newest = [...transcripts].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  )[0];
  const active = notes.filter((n) => n.isActive && PRIMARY_NOTE_TYPES.includes(n.type));
  if (active.some((n) => n.transcriptSnapshotId === newest.id)) return null;
  const current = active.find((n) => !!n.transcriptSnapshotId && n.transcriptSnapshotId !== newest.id);
  return current ? { documentId: current.id, transcriptId: newest.id } : null;
}
