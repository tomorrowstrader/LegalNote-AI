import { AssemblyAIService, formatDiarizedTranscript, type SpeakerUtterance } from './assemblyAIService';
import { removeAssemblyTranscriptAfterStorage } from './assemblyAIRetention';
import { TranscriptCorrectionService } from './transcriptCorrectionService';
import { IStorage } from '../storage';
import { logAuditEvent } from '../auditMiddleware';
import { buildKeytermsConfig } from './legalVocabulary';
import { deriveDocumentsFromTranscript } from './transcriptDerivationService';

export interface AIProcessingResult {
  success: boolean;
  caseId: string;
  transcriptId?: string;
  documentIds?: {
    summary: string;
    attendanceNote: string;
  };
  totalCost: number;
  error?: string;
}

export interface ProcessingMetadata {
  status: 'idle' | 'transcribing' | 'generating_documents' | 'completed' | 'failed';
  progress: number; // 0-100
  currentStep?: string;
  transcriptionCost?: number;
  documentGenerationCost?: number;
  totalCost?: number;
  totalTokens?: {
    input: number;
    output: number;
  };
  error?: string;
  completedAt?: string;
  /** AssemblyAI transcript id, kept so a retry or restart continues the same job. */
  assemblyTranscriptId?: string;
  /** When this transcription attempt started waiting on the provider. */
  transcriptionStartedAt?: string;
  /** Session this transcription belongs to, so a restart resumes the same recording. */
  meetingSessionId?: string;
}

export class AIProcessingPipeline {
  private assemblyAIService: AssemblyAIService;
  private correctionService: TranscriptCorrectionService;
  private storage: IStorage;

  constructor(storage: IStorage) {
    this.assemblyAIService = new AssemblyAIService();
    this.correctionService = new TranscriptCorrectionService();
    this.storage = storage;
    console.log('[AI Pipeline] AssemblyAI service initialized - speaker diarization enabled');
  }

  private async getLatestSessionForCase(caseId: string, userId: string): Promise<{ recordingType: string; sessionId: string | null }> {
    try {
      const sessions = await this.storage.getMeetingSessionsByCase(caseId, userId);
      if (sessions.length > 0) {
        return {
          recordingType: sessions[0].recordingType || 'full_meeting',
          sessionId: sessions[0].id,
        };
      }
    } catch (e) {
    }
    return { recordingType: 'full_meeting', sessionId: null };
  }

  /**
   * Process a case: transcribe audio → generate documents
   */
  async processCase(
    caseId: string,
    userId: string,
    sessionId?: string,
    options: { updateEarlierNote?: boolean } = {},
  ): Promise<AIProcessingResult> {
    console.log(`Starting AI processing for case ${caseId}${sessionId ? ` (session ${sessionId})` : ''}`);

    try {
      const caseData = await this.storage.getCase(caseId, userId);
      if (!caseData) {
        throw new Error('Case not found');
      }

      let audio;
      if (sessionId) {
        audio = await this.storage.getAudioRecordingBySession(sessionId);
      }
      if (!audio) {
        audio = await this.storage.getAudioRecordingByCase(caseId, userId);
      }
      if (!audio) {
        throw new Error('No audio recording found for case');
      }

      // Never guess which session a recording belongs to. Falling back to the
      // matter's latest session files a new meeting under an earlier one.
      if (!sessionId && audio.meetingSessionId) {
        sessionId = audio.meetingSessionId;
      }
      if (!sessionId) {
        const existingSessions = await this.storage.getMeetingSessionsByCase(caseId, userId);
        if (existingSessions.length > 0) {
          throw new Error(
            'This recording is not linked to a session, and the matter already has sessions. Processing stopped so it is not filed under the wrong meeting.',
          );
        }
      }

      if (!audio.filePath) {
        throw new Error('Audio file path not found');
      }

      // Update status: processing started
      await this.updateProcessingStatus(caseId, userId, {
        status: 'transcribing',
        progress: 10,
        currentStep: 'Downloading audio file...',
      });

      await logAuditEvent(userId, "ai_processing_started", {
        caseId,
        audioRecordingId: audio.id,
        metadata: { audioId: audio.id },
      });

      // Step 1: Transcribe audio (with diarization if AssemblyAI available)
      console.log(`Transcribing audio for case ${caseId}...`);
      await this.updateProcessingStatus(caseId, userId, {
        status: 'transcribing',
        progress: 20,
        currentStep: 'Converting speech to text with speaker identification...',
      });

      let transcriptText: string;
      let transcriptUtterances: SpeakerUtterance[] = [];
      let speakerCount: number | undefined;
      let transcriptionCost: number;

      // Resolve session type early so it can be passed to the keyterms config for native prompting
      let earlySessionType: string | undefined;
      if (sessionId) {
        try {
          const earlySession = await this.storage.getMeetingSession(sessionId);
          earlySessionType = earlySession?.recordingType || undefined;
        } catch {
        }
      }
      if (!earlySessionType) {
        try {
          const sessions = await this.storage.getMeetingSessionsByCase(caseId, userId);
          earlySessionType = sessions[0]?.recordingType || undefined;
        } catch {
        }
      }

      const keytermsConfig = buildKeytermsConfig({
        clientName: caseData.clientName,
        title: caseData.title,
        matterReference: caseData.matterReference || undefined,
        practiceArea: caseData.practiceArea || undefined,
        sessionType: earlySessionType,
      });

      const priorMeta = (caseData.aiProcessingMetadata as ProcessingMetadata) || {};
      const transcriptionStartedAt = new Date().toISOString();
      let lastProgressWrite = 0;
      const audioDurationSec = audio.duration || 0;

      const diarizedResult = await this.assemblyAIService.transcribeWithDiarization(
        audio.filePath,
        audioDurationSec,
        undefined,
        keytermsConfig,
        {
          resumeTranscriptId: priorMeta.assemblyTranscriptId,
          onTranscriptStarted: async (assemblyTranscriptId) => {
            await this.updateProcessingStatus(caseId, userId, {
              status: 'transcribing',
              progress: 20,
              currentStep: 'Converting speech to text with speaker identification...',
              assemblyTranscriptId,
              transcriptionStartedAt,
              meetingSessionId: sessionId,
            });
          },
          onPollTick: async (elapsedMs, waitMs) => {
            const now = Date.now();
            if (now - lastProgressWrite < 30_000) return;
            lastProgressWrite = now;
            const fraction = waitMs > 0 ? Math.min(1, elapsedMs / waitMs) : 0;
            const progress = 20 + Math.floor(fraction * 12);
            const waitedMin = Math.max(1, Math.round(elapsedMs / 60_000));
            const budgetMin = Math.max(1, Math.round(waitMs / 60_000));
            await this.updateProcessingStatus(caseId, userId, {
              status: 'transcribing',
              progress,
              currentStep: `Converting speech to text with speaker identification (${waitedMin} of ${budgetMin} min)...`,
              transcriptionStartedAt,
              meetingSessionId: sessionId,
            });
          },
        },
      );
      // Meeting-bot audio often arrives without a length. The transcription
      // service measures the file, so record that length on the recording and
      // its session; otherwise the note and time draft have no duration.
      const measuredSeconds = Math.round(diarizedResult.duration || 0);
      if (!audio.duration && measuredSeconds > 0) {
        await this.storage.updateAudioRecording(audio.id, { duration: measuredSeconds });
        audio = { ...audio, duration: measuredSeconds };
        const owningSessionId = sessionId ?? audio.meetingSessionId;
        if (owningSessionId) {
          const owningSession = await this.storage.getMeetingSession(owningSessionId);
          if (owningSession && !owningSession.durationSeconds) {
            await this.storage.updateMeetingSession(owningSessionId, { durationSeconds: measuredSeconds });
          }
        }
      }
      transcriptText = diarizedResult.text;
      transcriptUtterances = diarizedResult.utterances;
      speakerCount = diarizedResult.speakerCount;
      transcriptionCost = diarizedResult.cost;
      console.log(`[Diarization] Detected ${speakerCount} speakers, ${transcriptUtterances.length} utterances`);

      // Step 1.5: Apply GPT post-processing for context-aware error correction
      await this.updateProcessingStatus(caseId, userId, {
        status: 'transcribing',
        progress: 35,
        currentStep: 'Applying context-aware corrections...',
      });

      let correctionCost = 0;
      try {
        const textToCorrect = transcriptUtterances.length > 0
          ? formatDiarizedTranscript(transcriptUtterances)
          : transcriptText;
        
        const correctionResult = await this.correctionService.correctTranscript(
          textToCorrect,
          {
            clientName: caseData.clientName,
            matterReference: caseData.matterReference || undefined,
            caseTitle: caseData.title,
          }
        );

        // Account for the correction pass even when it correctly determines
        // that no changes are required.
        correctionCost = correctionResult.cost;
        if (correctionResult.corrections.length > 0) {
          transcriptText = correctionResult.correctedText;
          console.log(`[AI Pipeline] Applied ${correctionResult.corrections.length} corrections`);
          // Note: We intentionally do NOT update transcriptUtterances with corrected text.
          // The utterances preserve original timing/speaker/confidence data from AssemblyAI.
          // Corrected text is used for document generation via transcriptText.
          // Attempting to re-align corrected text to utterances by index is fragile
          // if GPT adds/removes/merges segments.
        }
      } catch (correctionError) {
        console.warn('[AI Pipeline] Correction pass failed, using original transcript:', correctionError);
      }
      
      transcriptionCost += correctionCost;

      let sessionInfo: { recordingType: string; sessionId: string | null };
      if (sessionId) {
        const session = await this.storage.getMeetingSession(sessionId);
        sessionInfo = {
          recordingType: session?.recordingType || 'full_meeting',
          sessionId,
        };
      } else {
        sessionInfo = await this.getLatestSessionForCase(caseId, userId);
      }

      // Save transcript with diarization data if available
      const transcript = await this.storage.createTranscript({
        caseId,
        content: transcriptText,
        utterances: transcriptUtterances.length > 0 ? transcriptUtterances : undefined,
        speakerCount: speakerCount,
        meetingSessionId: sessionInfo.sessionId ?? undefined,
      });

      await logAuditEvent(userId, "transcription_completed", {
        caseId,
        transcriptId: transcript.id,
        metadata: {
          textLength: transcriptText.length,
          cost: transcriptionCost,
          hasDiarization: transcriptUtterances.length > 0,
          speakerCount: speakerCount,
        },
      });

      // LegalNote now holds the transcript: delete AssemblyAI's copy and the uploaded
      // audio. Drop the saved job id too, so a retry never resumes a deleted job.
      const providerDeleted = await removeAssemblyTranscriptAfterStorage({
        storage: this.storage,
        assemblyAI: this.assemblyAIService,
        providerTranscriptId: diarizedResult.providerTranscriptId,
        transcriptId: transcript.id,
        expectedContent: transcriptText,
        expectedUtterances: transcriptUtterances,
        userId,
        caseId,
      });
      if (providerDeleted) {
        await this.updateProcessingStatus(caseId, userId, { assemblyTranscriptId: undefined });
      }

      // Step 2+: Derive attendance note + client letter via shared derivation engine
      const deriveResult = await deriveDocumentsFromTranscript({
        storage: this.storage,
        caseId,
        userId,
        transcriptId: transcript.id,
        sessionId: sessionInfo.sessionId,
        recordingType: sessionInfo.recordingType,
        meetingTimestamp: audio.recordedAt ? new Date(audio.recordedAt) : undefined,
        durationSeconds: audio.duration ?? null,
        generateClientLetter: true,
        transcriptionCost,
        updateEarlierNote: options.updateEarlierNote === true,
      });

      if (!deriveResult.success) {
        throw new Error(deriveResult.error || 'Document derivation failed');
      }

      console.log(`AI processing completed for case ${caseId}. Total cost: $${deriveResult.totalCost.toFixed(4)}`);

      return {
        success: true,
        caseId,
        transcriptId: transcript.id,
        documentIds: {
          summary: deriveResult.documentIds.clientLetter ?? '',
          attendanceNote: deriveResult.documentIds.attendanceNote,
        },
        totalCost: deriveResult.totalCost,
      };
    } catch (error: any) {
      console.error(`AI processing failed for case ${caseId}:`, error);

      // Log failure
      await logAuditEvent(userId, "ai_processing_failed", {
        caseId,
        metadata: { error: error.message },
        severity: "critical",
      });

      // Update status with error
      await this.updateProcessingStatus(caseId, userId, {
        status: 'failed',
        progress: 0,
        error: error.message,
      });

      return {
        success: false,
        caseId,
        totalCost: 0,
        error: error.message,
      };
    }
  }

  /**
   * Update case processing metadata
   */
  private async updateProcessingStatus(
    caseId: string,
    userId: string,
    metadata: Partial<ProcessingMetadata>
  ): Promise<void> {
    const caseData = await this.storage.getCase(caseId, userId);
    if (!caseData) return;

    const currentMetadata = (caseData.aiProcessingMetadata as ProcessingMetadata) || {};
    const updatedMetadata = { ...currentMetadata, ...metadata };
    if (metadata.status && metadata.status !== 'failed') {
      delete updatedMetadata.error;
    }

    const caseUpdate: { aiProcessingMetadata: ProcessingMetadata; status?: string } = {
      aiProcessingMetadata: updatedMetadata,
    };
    if (metadata.status === 'failed') {
      caseUpdate.status = 'failed';
    } else if (metadata.status === 'transcribing') {
      // A retry starts from a failed matter. Put it back into processing so the
      // progress card stays up for the whole transcription wait.
      caseUpdate.status = 'processing';
    }

    await this.storage.updateCase(caseId, caseUpdate, userId);
  }
}

