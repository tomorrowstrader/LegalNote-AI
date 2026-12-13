import { clientNameForNote, parseMeetingCast } from "@shared/meetingCast";
import { mergeUndertakingCandidates } from "@shared/undertakingCandidates";
import { parseMarkedMoments } from "@shared/markedMoments";
import { earliestMeetingTime, formatUkLongDate, toUkIsoDate } from "@shared/meetingTime";
import { parseInstructionStatus, resolveInstructionsTaken } from "@shared/instructionStatus";
import { DocumentService, type CaseMetadata } from "./documentService";
import { formatDiarizedTranscript, type SpeakerUtterance } from "./assemblyAIService";
import { logDocumentGovernanceViolations } from "./documentGovernanceGate";
import { meetingHasObligations } from "./meetingObligations";
import {
  extractAndComputeRelationshipDurations,
  practiceAreaNeedsRelationshipDurations,
  toIsoDate,
} from "./relationshipDateExtraction";
import type { IStorage } from "../storage";
import { getFirmProfileForCase } from "../firmBranding";
import { logAuditEvent } from "../auditMiddleware";
import {
  type User,
  type MeetingSession,
  type InsertDocument,
  type Document,
  type InsertActionItem,
  type Transcript,
} from "@shared/schema";
import { noteRoleTitle } from "@shared/professionalIdentity";
import { isFeatureVisible } from "@shared/featureVisibility";
import { repairRtfTranscriptContent } from "./normalizeUploadedTranscript";
import { generateDocumentHash } from "../utils/documentHash";
import { looksLikeRtf } from "@shared/stripRtf";
import { shouldGenerateClientLetter } from "@shared/recordingTypes";
import { noteUpdateAction } from "@shared/meetingNoteUpdate";

export interface ProcessingMetadata {
  status: "idle" | "transcribing" | "generating_documents" | "completed" | "failed" | "processing";
  progress: number;
  currentStep?: string;
  transcriptionCost?: number;
  documentGenerationCost?: number;
  totalCost?: number;
  totalTokens?: { input: number; output: number };
  error?: string;
  completedAt?: string;
  undertakingCandidates?: unknown[];
  amlTriggers?: unknown[];
}

export interface DeriveFromTranscriptParams {
  storage: IStorage;
  caseId: string;
  userId: string;
  transcriptId: string;
  sessionId?: string | null;
  /** Override session recording type when known at import time */
  recordingType?: string;
  meetingTimestamp?: Date;
  durationSeconds?: number | null;
  generateClientLetter?: boolean;
  /** Pass-through from audio transcription path for cost totals */
  transcriptionCost?: number;
  /**
   * LegalNote went back into a meeting whose note was already made. The session's note
   * (and letter) are updated from this transcript of the whole meeting while still
   * LegalNote's own draft; once edited or adopted they are left alone and the update is offered.
   */
  updateEarlierNote?: boolean;
}

export interface DeriveFromTranscriptResult {
  success: boolean;
  caseId: string;
  transcriptId: string;
  documentIds: {
    attendanceNote: string;
    clientLetter?: string;
  };
  totalCost: number;
  error?: string;
}

function format24HourTime(date: Date): string {
  return date.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Europe/London",
  });
}

function formatDurationMinutes(totalMinutes: number): string {
  if (totalMinutes < 60) {
    return `${totalMinutes} minute${totalMinutes === 1 ? "" : "s"}`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (mins === 0) {
    return `${hours} hour${hours === 1 ? "" : "s"}`;
  }
  return `${hours} hour${hours === 1 ? "" : "s"} ${mins} minutes`;
}

function resolveFeeEarnerTitle(user: User): string | null {
  return noteRoleTitle(user);
}

function buildFeeEarnerInitials(user: User): string {
  const parts: string[] = [];
  if (user.firstName?.trim()) parts.push(user.firstName.trim().charAt(0).toUpperCase());
  if (user.lastName?.trim()) parts.push(user.lastName.trim().charAt(0).toUpperCase());
  if (parts.length > 0) return parts.join(".") + ".";
  if (user.email) return user.email.split("@")[0].slice(0, 2).toUpperCase();
  return "S";
}

function buildFeeEarnerDisplayName(user: User, showFullSolicitorName: boolean): string {
  const title = resolveFeeEarnerTitle(user);
  if (showFullSolicitorName) {
    const name =
      [user.firstName, user.lastName].filter(Boolean).join(" ").trim() ||
      user.email ||
      "Fee earner";
    return title ? `${name}, ${title}` : name;
  }
  const initials = buildFeeEarnerInitials(user);
  return title ? `${initials}, ${title}` : initials;
}

function buildFeeEarnerPlainName(user: User): string {
  return (
    [user.firstName, user.lastName].filter(Boolean).join(" ").trim() ||
    user.email ||
    "Fee earner"
  );
}

async function updateProcessingStatus(
  storage: IStorage,
  caseId: string,
  userId: string,
  metadata: Partial<ProcessingMetadata>,
): Promise<void> {
  const caseData = await storage.getCase(caseId, userId);
  if (!caseData) return;

  const currentMetadata = (caseData.aiProcessingMetadata as ProcessingMetadata) || {};
  const updatedMetadata = { ...currentMetadata, ...metadata };

  const caseUpdate: { aiProcessingMetadata: ProcessingMetadata; status?: string } = {
    aiProcessingMetadata: updatedMetadata,
  };
  if (metadata.status === "failed") {
    caseUpdate.status = "failed";
  }

  await storage.updateCase(caseId, caseUpdate, userId);
}

async function buildMetadata(
  storage: IStorage,
  params: {
    caseData: {
      title: string;
      clientName: string;
      matterReference?: string | null;
      templateId?: string | null;
      practiceArea?: string | null;
      assignedToUserId?: string | null;
      createdBy: string;
      instructionStatus?: string | null;
    };
    meetingSession: MeetingSession | null | undefined;
    meetingTimestamp?: Date;
    durationSeconds?: number | null;
    showFullSolicitorName: boolean;
    firmName?: string;
  },
): Promise<CaseMetadata> {
  const feeEarnerUserId =
    params.meetingSession?.createdBy ??
    params.caseData.assignedToUserId ??
    params.caseData.createdBy;

  const meetingCast = parseMeetingCast(params.meetingSession?.meetingCast);
  const feeEarnerUser = await storage.getUser(feeEarnerUserId);
  const feeEarnerDisplayName = feeEarnerUser
    ? buildFeeEarnerDisplayName(feeEarnerUser, params.showFullSolicitorName)
    : undefined;
  const feeEarnerName = feeEarnerUser ? buildFeeEarnerPlainName(feeEarnerUser) : undefined;
  const feeEarnerTitle = feeEarnerUser ? resolveFeeEarnerTitle(feeEarnerUser) ?? undefined : undefined;

  const meetingTimestamp = earliestMeetingTime(params.meetingTimestamp, params.meetingSession?.startedAt);

  const durationSeconds =
    params.durationSeconds ?? params.meetingSession?.durationSeconds ?? null;

  let durationMinutes: number | undefined;
  let units: number | undefined;
  let durationDisplay: string | undefined;
  if (durationSeconds != null && durationSeconds > 0) {
    durationMinutes = Math.ceil(durationSeconds / 60);
    units = Math.ceil(durationMinutes / 6);
    durationDisplay = formatDurationMinutes(durationMinutes);
  }

  return {
    title: params.caseData.title,
    clientName: clientNameForNote(params.caseData.clientName, meetingCast),
    matterClientName: params.caseData.clientName,
    meetingCast,
    markedMoments: parseMarkedMoments(params.meetingSession?.markedMoments),
    handwrittenNotes: params.meetingSession?.id
      ? await (await import("./inkService")).handwrittenPagesForNote(params.meetingSession.id, params.meetingSession.audioClock)
      : [],
    instructionsTaken: resolveInstructionsTaken(
      parseInstructionStatus(params.caseData.instructionStatus),
      params.meetingSession?.instructionsTaken,
    ),
    matterReference: params.caseData.matterReference || undefined,
    recordingDate: meetingTimestamp
      ? formatUkLongDate(meetingTimestamp)
      : formatUkLongDate(new Date()),
    recordingDateIso: toUkIsoDate(meetingTimestamp ?? new Date()),
    datePrepared: formatUkLongDate(new Date()),
    meetingStartTime: meetingTimestamp ? format24HourTime(meetingTimestamp) : undefined,
    durationDisplay,
    units,
    feeEarnerDisplayName,
    feeEarnerTitle,
    feeEarnerName,
    firmName: params.firmName,
    templateId: params.caseData.templateId || undefined,
    practiceArea: params.caseData.practiceArea || undefined,
  };
}

/**
 * Derive attendance note (+ optional client letter) from an existing transcript.
 * Shared by the audio pipeline (after transcription) and transcript-upload imports.
 */
export async function deriveDocumentsFromTranscript(
  params: DeriveFromTranscriptParams,
): Promise<DeriveFromTranscriptResult> {
  const {
    storage,
    caseId,
    userId,
    transcriptId,
    sessionId,
    generateClientLetter: generateClientLetterParam,
    transcriptionCost = 0,
    updateEarlierNote = false,
  } = params;

  const documentService = new DocumentService();

  try {
    const caseData = await storage.getCase(caseId, userId);
    if (!caseData) {
      throw new Error("Case not found");
    }

    let transcript = await storage.getTranscript(transcriptId);
    if (!transcript || transcript.caseId !== caseId) {
      throw new Error("Transcript not found for this case");
    }

    // Repair TextEdit / Word RTF that was stored before stripping (or pasted raw)
    if (looksLikeRtf(transcript.content)) {
      try {
        const repaired = repairRtfTranscriptContent(transcript.content);
        if (repaired) {
          const contentHash = generateDocumentHash(repaired.content);
          const updated = await storage.updateTranscript(
            transcript.id,
            {
              content: repaired.content,
              utterances: repaired.utterances ?? [],
              speakerCount: repaired.speakerCount ?? null,
              contentHash,
            } as Partial<Transcript>,
            userId,
          );
          transcript = updated ?? {
            ...transcript,
            content: repaired.content,
            utterances: repaired.utterances ?? [],
            speakerCount: repaired.speakerCount ?? null,
            contentHash,
          };
          console.log(
            `[DeriveTranscript] Stripped RTF markup from transcript ${transcript.id} (${repaired.characterCount} chars plain text)`,
          );
        }
      } catch (rtfErr: any) {
        // Still strip for generation even if below min-length / other normalize errors
        const { stripRtfToPlainText } = await import("@shared/stripRtf");
        const plain = stripRtfToPlainText(transcript.content);
        console.warn(
          `[DeriveTranscript] Could not fully repair RTF transcript ${transcript.id}:`,
          rtfErr?.message || rtfErr,
        );
        if (plain && plain !== transcript.content) {
          transcript = { ...transcript, content: plain, utterances: [] };
        }
      }
    }

    const effectiveSessionId = sessionId ?? transcript.meetingSessionId ?? null;
    let meetingSession: MeetingSession | undefined;
    if (effectiveSessionId) {
      meetingSession = await storage.getMeetingSession(effectiveSessionId);
    }

    const recordingType =
      params.recordingType ||
      meetingSession?.recordingType ||
      "full_meeting";

    const instructionsTaken = resolveInstructionsTaken(
      parseInstructionStatus(caseData.instructionStatus),
      meetingSession?.instructionsTaken,
    );
    const generateClientLetter = instructionsTaken && shouldGenerateClientLetter({
      matterKind: (caseData as { matterKind?: string }).matterKind,
      recordingType,
      explicit: generateClientLetterParam,
    });

    // Idempotency: if an active attendance note already exists for this transcript, reuse it
    const existingDocs = effectiveSessionId
      ? await storage.getDocumentsBySession(effectiveSessionId)
      : await storage.getDocumentsByCase(caseId, userId);
    let existingAttendance = existingDocs.find(
      (d) =>
        d.isActive &&
        (d.type === "attendance_note" || d.type === "meeting_notes") &&
        d.transcriptSnapshotId === transcriptId,
    );
    let existingLetter = existingDocs.find(
      (d) =>
        d.isActive &&
        (d.type === "client_letter" || d.type === "summary") &&
        d.transcriptSnapshotId === transcriptId,
    );

    // After a rejoin: update the meeting's note, or leave it and offer the update.
    let updateAttendanceFrom: Document | undefined;
    let updateLetterFrom: Document | undefined;
    // The note is left as it is: nothing new is produced (not even a letter).
    let leaveNoteAsIs = false;
    if (!updateEarlierNote && effectiveSessionId && !existingAttendance) {
      // A first part's note finishing after the rejoin's note was made: the whole-meeting
      // note is already on the file, so don't add an older, shorter one beside it.
      const sessionTranscripts = await storage.getTranscriptsBySession(effectiveSessionId);
      const newerIds = new Set(
        sessionTranscripts
          .filter((t) => new Date(t.createdAt).getTime() > new Date(transcript!.createdAt).getTime())
          .map((t) => t.id),
      );
      const newerNote = existingDocs.find(
        (d) =>
          d.isActive &&
          (d.type === "attendance_note" || d.type === "meeting_notes") &&
          !!d.transcriptSnapshotId &&
          newerIds.has(d.transcriptSnapshotId),
      );
      if (newerNote) {
        existingAttendance = newerNote;
        leaveNoteAsIs = true;
      }
    }
    if (updateEarlierNote && effectiveSessionId && !existingAttendance) {
      const isPrimary = (d: Document) => d.type === "attendance_note" || d.type === "meeting_notes";
      const isLetter = (d: Document) => d.type === "client_letter" || d.type === "summary";
      const earlierNote = existingDocs.find((d) => d.isActive && isPrimary(d));
      const earlierLetter = existingDocs.find((d) => d.isActive && isLetter(d));
      if (earlierNote) {
        const noteAction = noteUpdateAction(existingDocs.filter(isPrimary));
        if (noteAction === "update") {
          updateAttendanceFrom = earlierNote;
        } else {
          // Edited or adopted: never changed here. The matter page offers the update.
          existingAttendance = earlierNote;
          leaveNoteAsIs = true;
        }
        await logAuditEvent(userId, noteAction === "update" ? "document_regenerated" : "meeting_note_update_offered", {
          caseId,
          documentId: earlierNote.id,
          metadata: { action: noteAction === "update" ? "meeting_continued_update" : "meeting_continued_offer", transcriptId, sessionId: effectiveSessionId },
        });
      }
      if (earlierLetter) {
        // A letter follows its note: updated only when both are still untouched.
        if (updateAttendanceFrom && noteUpdateAction(existingDocs.filter(isLetter)) === "update") {
          updateLetterFrom = earlierLetter;
        } else {
          existingLetter = earlierLetter;
        }
      }
    }

    if (existingAttendance && (!generateClientLetter || existingLetter || leaveNoteAsIs)) {
      await updateProcessingStatus(storage, caseId, userId, {
        status: "completed",
        progress: 100,
        currentStep: "Processing complete",
        completedAt: new Date().toISOString(),
      });
      await storage.updateCase(caseId, { status: "review_required" }, userId);
      if (effectiveSessionId) {
        await storage.updateMeetingSession(effectiveSessionId, { status: "completed" });
        try {
          const session = await storage.getMeetingSession(effectiveSessionId);
          const { ensureDraftTimeEntryForSession } = await import("./timeEntryDraftService");
          await ensureDraftTimeEntryForSession({
            caseId,
            userId,
            sessionId: effectiveSessionId,
            durationSeconds: params.durationSeconds ?? session?.durationSeconds ?? null,
          });
        } catch (draftErr) {
          console.warn("[TranscriptDerivation] Failed to auto-draft time entry:", draftErr);
        }
      }
      return {
        success: true,
        caseId,
        transcriptId,
        documentIds: {
          attendanceNote: existingAttendance.id,
          clientLetter: existingLetter?.id,
        },
        totalCost: 0,
      };
    }

    const transcriptText = transcript.content;
    const transcriptUtterances = Array.isArray(transcript.utterances)
      ? (transcript.utterances as SpeakerUtterance[])
      : [];

    const transcriptForDocGen =
      transcriptUtterances.length > 0
        ? formatDiarizedTranscript(transcriptUtterances)
        : transcriptText;

    const firmProfile = await getFirmProfileForCase(caseData, storage);
    const showFullSolicitorName = firmProfile?.showFullSolicitorName ?? true;

    const metadata = await buildMetadata(storage, {
      caseData,
      meetingSession,
      meetingTimestamp: params.meetingTimestamp,
      durationSeconds: params.durationSeconds,
      showFullSolicitorName,
      firmName: firmProfile?.firmName ?? undefined,
    });

    const firmPreferences = {
      includeLocation: firmProfile?.includeLocation ?? true,
      showFullSolicitorName,
      includeClientConfirmation: firmProfile?.includeClientConfirmation ?? false,
    };

    await updateProcessingStatus(storage, caseId, userId, {
      status: "generating_documents",
      progress: 40,
      currentStep: "Producing attendance note...",
      transcriptionCost,
    });

    let relationshipDurationCost = 0;
    if (practiceAreaNeedsRelationshipDurations(metadata.practiceArea)) {
      await updateProcessingStatus(storage, caseId, userId, {
        status: "generating_documents",
        progress: 42,
        currentStep: "Extracting relationship dates...",
      });
      try {
        const durationResult = await extractAndComputeRelationshipDurations(transcriptForDocGen, {
          asOfIso: metadata.recordingDateIso ?? toIsoDate(new Date()),
          clientName: metadata.clientName,
          matterReference: metadata.matterReference,
          title: metadata.title,
        });
        metadata.relationshipDurations = durationResult.durations;
        relationshipDurationCost = durationResult.cost;
      } catch (durationError) {
        console.warn(
          "[TranscriptDerivation] Relationship duration extraction failed; continuing without duration facts:",
          durationError,
        );
      }
    }

    let attendanceDoc = existingAttendance;
    let attendanceResult: Awaited<ReturnType<DocumentService["generateDocumentByRecordingType"]>> | undefined;
    let attendanceVerification: Awaited<
      ReturnType<DocumentService["verifyDocumentAgainstTranscript"]>
    > | undefined;

    if (!attendanceDoc) {
      const primaryDocType =
        recordingType === "internal_meeting" ? "meeting_notes" : "attendance_note";
      console.log(
        `[TranscriptDerivation] Producing ${primaryDocType} for case ${caseId} (type: ${recordingType}, session: ${effectiveSessionId})`,
      );
      attendanceResult = await documentService.generateDocumentByRecordingType(
        recordingType,
        transcriptForDocGen,
        metadata,
        firmPreferences,
        transcriptUtterances.length > 0 ? transcriptUtterances : undefined,
      );

      logDocumentGovernanceViolations(attendanceResult.content, recordingType, { caseId });

      await updateProcessingStatus(storage, caseId, userId, {
        status: "generating_documents",
        progress: 55,
        currentStep:
          recordingType === "internal_meeting"
            ? "Verifying meeting note against transcript..."
            : "Verifying attendance note against transcript...",
      });

      attendanceVerification = await documentService.verifyDocumentAgainstTranscript(
        attendanceResult.content,
        transcriptForDocGen,
        {
          clientName: metadata.clientName,
          feeEarnerName: metadata.feeEarnerName,
          relationshipDurations: metadata.relationshipDurations,
        },
      );

      if (updateAttendanceFrom) {
        // The next version of the meeting's note, now covering the whole meeting.
        const next = await storage.createDocumentVersion(
          updateAttendanceFrom.id,
          attendanceResult.content,
          "system_generated",
          userId,
          {
            verificationWarnings:
              attendanceVerification.warnings.length > 0 ? attendanceVerification.warnings : undefined,
            transcriptSnapshotId: transcript.id,
            ...(primaryDocType !== updateAttendanceFrom.type ? { type: primaryDocType } : {}),
          },
        );
        if (!next) throw new Error("Could not update the meeting's note (access or litigation hold)");
        attendanceDoc = next;
      } else {
        attendanceDoc = await storage.createDocument({
          caseId,
          transcriptSnapshotId: transcript.id,
          type: primaryDocType,
          content: attendanceResult.content,
          version: 1,
          versionType: "system_generated",
          createdBy: userId,
          isActive: true,
          verificationWarnings:
            attendanceVerification.warnings.length > 0 ? attendanceVerification.warnings : undefined,
          meetingSessionId: effectiveSessionId ?? undefined,
        } as InsertDocument);
      }

      await logAuditEvent(userId, "document_generated", {
        caseId,
        documentId: attendanceDoc.id,
        metadata: {
          documentType: primaryDocType,
          inputTokens: attendanceResult.inputTokens,
          outputTokens: attendanceResult.outputTokens,
          cost: attendanceResult.cost,
          source: "transcript_derivation",
        },
      });
    }

    let clientLetterDoc = existingLetter;
    let clientLetterResult: Awaited<ReturnType<DocumentService["generateSummary"]>> | undefined;
    let clientLetterVerification: Awaited<
      ReturnType<DocumentService["verifyDocumentAgainstTranscript"]>
    > | undefined;

    if (generateClientLetter && !clientLetterDoc) {
      await updateProcessingStatus(storage, caseId, userId, {
        status: "generating_documents",
        progress: 70,
        currentStep: "Producing client letter...",
      });

      console.log(`[TranscriptDerivation] Producing client letter for case ${caseId}...`);
      clientLetterResult = await documentService.generateSummary(attendanceDoc.content, metadata);

      logDocumentGovernanceViolations(clientLetterResult.content, "client_letter", { caseId });

      await updateProcessingStatus(storage, caseId, userId, {
        status: "generating_documents",
        progress: 85,
        currentStep: "Verifying client letter against attendance note...",
      });

      clientLetterVerification = await documentService.verifyDocumentAgainstTranscript(
        clientLetterResult.content,
        attendanceDoc.content,
      );

      const letterWarnings =
        clientLetterVerification.warnings.length > 0 ? clientLetterVerification.warnings : undefined;
      if (updateLetterFrom) {
        const next = await storage.createDocumentVersion(
          updateLetterFrom.id,
          clientLetterResult.content,
          "system_generated",
          userId,
          { verificationWarnings: letterWarnings, transcriptSnapshotId: transcript.id },
        );
        if (!next) throw new Error("Could not update the meeting's client letter (access or litigation hold)");
        clientLetterDoc = next;
      } else {
        clientLetterDoc = await storage.createDocument({
          caseId,
          transcriptSnapshotId: transcript.id,
          type: "client_letter",
          content: clientLetterResult.content,
          version: 1,
          versionType: "system_generated",
          createdBy: userId,
          isActive: true,
          verificationWarnings: letterWarnings,
          meetingSessionId: effectiveSessionId ?? undefined,
        } as InsertDocument);
      }

      await logAuditEvent(userId, "document_generated", {
        caseId,
        documentId: clientLetterDoc.id,
        metadata: {
          documentType: "client_letter",
          inputTokens: clientLetterResult.inputTokens,
          outputTokens: clientLetterResult.outputTokens,
          cost: clientLetterResult.cost,
          source: "transcript_derivation",
        },
      });
    }

    const verificationCost =
      (attendanceVerification?.cost ?? 0) + (clientLetterVerification?.cost ?? 0);
    const docGenCost =
      (attendanceResult?.cost ?? 0) +
      (clientLetterResult?.cost ?? 0) +
      verificationCost +
      relationshipDurationCost;
    const totalCost = transcriptionCost + docGenCost;

    const totalTokens = {
      input:
        (attendanceResult?.inputTokens ?? 0) +
        (clientLetterResult?.inputTokens ?? 0) +
        (attendanceVerification?.inputTokens ?? 0) +
        (clientLetterVerification?.inputTokens ?? 0),
      output:
        (attendanceResult?.outputTokens ?? 0) +
        (clientLetterResult?.outputTokens ?? 0) +
        (attendanceVerification?.outputTokens ?? 0) +
        (clientLetterVerification?.outputTokens ?? 0),
    };

    await updateProcessingStatus(storage, caseId, userId, {
      status: "completed",
      progress: 100,
      currentStep: "Processing complete",
      transcriptionCost,
      documentGenerationCost: docGenCost,
      totalCost,
      totalTokens,
      completedAt: new Date().toISOString(),
    });

    await storage.updateCase(caseId, { status: "review_required" }, userId);

    if (effectiveSessionId) {
      try {
        await storage.updateMeetingSession(effectiveSessionId, {
          status: "completed",
          durationSeconds:
            params.durationSeconds != null
              ? Math.round(params.durationSeconds)
              : meetingSession?.durationSeconds ?? undefined,
        });

        const completedSeconds =
          params.durationSeconds != null
            ? Math.round(params.durationSeconds)
            : meetingSession?.durationSeconds ?? null;
        const { ensureDraftTimeEntryForSession } = await import("./timeEntryDraftService");
        await ensureDraftTimeEntryForSession({
          caseId,
          userId,
          sessionId: effectiveSessionId,
          durationSeconds: completedSeconds,
        });
      } catch (e) {
        console.warn("[TranscriptDerivation] Failed to update session status:", e);
      }
    }

    // Post-processing: undertakings, AML, obligations (non-blocking individually)
    try {
      const undertakingResult = await documentService.extractUndertakings(
        transcriptForDocGen,
        metadata,
      );
      if (undertakingResult.items.length > 0) {
        // Added to the matter's earlier meetings' suggestions, never replacing them.
        const current = await storage.getCase(caseId, userId);
        const existing = ((current?.aiProcessingMetadata as ProcessingMetadata) || {}).undertakingCandidates;
        await updateProcessingStatus(storage, caseId, userId, {
          undertakingCandidates: mergeUndertakingCandidates(
            existing,
            undertakingResult.items.map((item) => ({
              wording: item.wording,
              speaker: item.speaker,
              sourceQuote: item.sourceQuote,
              deadline: item.deadline,
              meetingSessionId: effectiveSessionId ?? undefined,
            })),
            effectiveSessionId,
          ),
        });
      }
    } catch (undertakingError) {
      console.error("[TranscriptDerivation] Undertaking detection failed:", undertakingError);
    }

    if (isFeatureVisible("amlCompliance")) {
      try {
        const pipelineUser = await storage.getUser(userId);
        if (pipelineUser?.complianceThread) {
          const { detectAmlTriggersAI, getAmlRiskSuggestion } = await import("./amlTriggerService");
          const triggers = await detectAmlTriggersAI(transcriptText);
          if (triggers.length > 0) {
            const suggestedRisk = getAmlRiskSuggestion(triggers);
            const currentCase = await storage.getCase(caseId, userId);
            if (!currentCase?.riskLevel && suggestedRisk) {
              await storage.updateCase(caseId, { riskLevel: suggestedRisk }, userId);
            }
            await updateProcessingStatus(storage, caseId, userId, { amlTriggers: triggers });
          }
        }
      } catch (amlError) {
        console.error("[TranscriptDerivation] AML detection failed:", amlError);
      }
    }

    try {
      // Each meeting gets its own obligations; only skip one that already has them.
      const existingItems = await storage.getActionItemsByCase(caseId, userId);
      if (!(await meetingHasObligations(storage, existingItems, transcript))) {
        const obligationResult = await documentService.extractActionItems(transcriptForDocGen, {
          title: caseData.title,
          clientName: caseData.clientName,
          matterReference: caseData.matterReference || undefined,
          recordingDate: new Date().toISOString().split("T")[0],
          recordingDateIso: metadata.recordingDateIso,
          feeEarnerName: metadata.feeEarnerName,
          feeEarnerTitle: metadata.feeEarnerTitle,
        }, { internalMeeting: recordingType === "internal_meeting", utterances: transcriptUtterances });
        for (const item of obligationResult.items) {
          await storage.createActionItem({
            caseId,
            transcriptId: transcript.id,
            description: item.description,
            originalDescription: item.description,
            assignee: item.assignee || undefined,
            dueDate: item.dueDate ? new Date(item.dueDate) : undefined,
            priority: item.priority || "medium",
            status: "draft",
            completed: false,
            sourceUtteranceIndex: item.sourceUtteranceIndex ?? undefined,
          } as InsertActionItem);
        }
      }
    } catch (obligationError) {
      console.error("[TranscriptDerivation] Obligation extraction failed:", obligationError);
    }

    return {
      success: true,
      caseId,
      transcriptId,
      documentIds: {
        attendanceNote: attendanceDoc.id,
        clientLetter: clientLetterDoc?.id,
      },
      totalCost,
    };
  } catch (error: any) {
    console.error(`[TranscriptDerivation] Failed for case ${caseId}:`, error);
    await logAuditEvent(userId, "ai_processing_failed", {
      caseId,
      metadata: { error: error.message, source: "transcript_derivation" },
      severity: "critical",
    });
    await updateProcessingStatus(storage, caseId, userId, {
      status: "failed",
      progress: 0,
      error: error.message,
    });
    if (params.sessionId) {
      try {
        await storage.updateMeetingSession(params.sessionId, { status: "failed" });
      } catch {
        /* ignore */
      }
    }
    return {
      success: false,
      caseId,
      transcriptId,
      documentIds: { attendanceNote: "" },
      totalCost: 0,
      error: error.message,
    };
  }
}
