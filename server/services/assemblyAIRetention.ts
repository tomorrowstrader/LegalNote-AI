/**
 * Delete AssemblyAI's copy of a transcript once LegalNote holds its own.
 * Mirrors removeRecallMediaAfterStorage in recallProcessing.ts.
 */
import type { IStorage } from '../storage';
import type { SpeakerUtterance } from './assemblyAIService';

export interface AssemblyTranscriptDeleter {
  deleteTranscript(transcriptId: string): Promise<void>;
}

/**
 * Re-read LegalNote's saved transcript and, if it matches what AssemblyAI returned,
 * delete AssemblyAI's transcript (which also removes the uploaded audio). Never throws:
 * a failure here must not stop the documents being produced, and AssemblyAI's own
 * retention limit still applies.
 */
export async function removeAssemblyTranscriptAfterStorage(params: {
  storage: Pick<IStorage, 'getTranscript' | 'createAuditLog'>;
  assemblyAI: AssemblyTranscriptDeleter;
  providerTranscriptId: string;
  /** LegalNote's own transcript row. */
  transcriptId: string;
  expectedContent: string;
  expectedUtterances: SpeakerUtterance[];
  userId: string;
  caseId?: string;
}): Promise<boolean> {
  const { storage, assemblyAI, providerTranscriptId, transcriptId, expectedContent, expectedUtterances, userId, caseId } = params;
  let error: string | undefined;
  try {
    const stored = await storage.getTranscript(transcriptId);
    if (!stored) {
      throw new Error('Saved transcript not found');
    }
    const storedUtterances = Array.isArray(stored.utterances) ? stored.utterances : [];
    if (stored.content !== expectedContent || storedUtterances.length !== expectedUtterances.length) {
      throw new Error('Saved transcript does not match the transcription result');
    }
    await assemblyAI.deleteTranscript(providerTranscriptId);
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
    console.error(`[AssemblyAIRetention] AssemblyAI transcript not deleted for transcript ${transcriptId}:`, error);
  }

  try {
    await storage.createAuditLog({
      eventType: error ? 'assemblyai_transcript_delete_failed' : 'assemblyai_transcript_deleted',
      userId,
      caseId,
      transcriptId,
      ipAddress: 'server-process',
      metadata: { providerTranscriptId, source: 'assemblyai', ...(error ? { error } : {}) },
      severity: error ? 'warning' : 'info',
    });
  } catch (auditErr) {
    console.error(`[AssemblyAIRetention] Could not log AssemblyAI deletion for transcript ${transcriptId}:`, auditErr);
  }
  return !error;
}
