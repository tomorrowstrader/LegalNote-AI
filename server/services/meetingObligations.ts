// Obligations belong to the meeting they were said in. Every meeting on a matter
// gets its own extraction; a meeting that already has obligations is never
// extracted again, so processing it twice cannot duplicate them.

import type { IStorage } from "../storage";
import type { ActionItem, Transcript } from "@shared/schema";
import { sourceStartMs, type SourceUtterance } from "@shared/obligationSource";

type TranscriptLookup = Pick<IStorage, "getTranscript">;

/** True when this transcript's meeting already has obligations taken from it. */
export async function meetingHasObligations(
  storage: TranscriptLookup,
  existingItems: Pick<ActionItem, "transcriptId">[],
  transcript: Pick<Transcript, "id" | "meetingSessionId">,
): Promise<boolean> {
  const fromTranscripts = new Set(
    existingItems.map((i) => i.transcriptId).filter((id): id is string => !!id),
  );
  if (fromTranscripts.has(transcript.id)) return true;
  // A meeting processed again gets a new transcript: its earlier one still counts.
  if (!transcript.meetingSessionId) return false;
  for (const id of Array.from(fromTranscripts)) {
    const earlier = await storage.getTranscript(id);
    if (earlier?.meetingSessionId === transcript.meetingSessionId) return true;
  }
  return false;
}

export type ObligationWithSource = ActionItem & {
  /** The meeting it was said in, when it came from one. */
  meetingSessionId: string | null;
  /** Where in that meeting's recording it was said, in milliseconds. */
  sourceStartMs: number | null;
};

/** Adds each obligation's meeting and moment, read from its own matter's transcripts only. */
export async function withObligationSources(
  storage: TranscriptLookup,
  caseId: string,
  items: ActionItem[],
): Promise<ObligationWithSource[]> {
  const transcripts = new Map<string, Transcript | null>();
  for (const id of Array.from(new Set(items.map((i) => i.transcriptId).filter((t): t is string => !!t)))) {
    const t = await storage.getTranscript(id);
    transcripts.set(id, t && t.caseId === caseId ? t : null);
  }
  return items.map((item) => {
    const t = item.transcriptId ? transcripts.get(item.transcriptId) ?? null : null;
    return {
      ...item,
      meetingSessionId: t?.meetingSessionId ?? null,
      sourceStartMs: sourceStartMs(
        Array.isArray(t?.utterances) ? (t!.utterances as SourceUtterance[]) : null,
        item.sourceUtteranceIndex,
      ),
    };
  });
}
