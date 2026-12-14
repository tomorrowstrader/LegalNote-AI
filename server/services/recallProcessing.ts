/**
 * Shared post-call processing for Recall.ai bot recordings.
 * Called by: webhook, cron poller, and manual trigger route.
 */
import { storage } from '../storage';
import { parseMarkedMoments, placeMomentsOnAudio, type MarkedMoment } from '@shared/markedMoments';
import type { AudioClock } from '@shared/ink';
import { ObjectStorageService } from '../objectStorage';
import { applyObjectLegalHoldForNewRecording } from './litigationHoldObjectLockService';
import { preserveConsentSegmentFromFullAudio } from './consentSegmentService';
import { recallService } from './recallService';
import { recordingDurationSeconds, resolveBotRecordingSession } from './botRecordingSession';
import {
  isAbandonedMeetingSubCode,
  messageForAbandonedSubCode,
  USER_CANCELLED_LIVE_BOT_MESSAGE,
  CONSENT_DECLINED_LIVE_BOT_MESSAGE,
  isTerminalImportFailureMessage,
  isUserCancelledImportMessage,
  isConsentDeclinedImportMessage,
} from '@shared/liveBotLifecycle';
import type { MeetingImport } from '@shared/schema';
import {
  combineRecordingParts,
  consentCutPoints,
  type RecordingPart,
} from '@shared/meetingBotRejoin';
import { joinMp3s, trimMp3Start } from './audioCutting';

/**
 * Delete Recall's copy once ours is proven identical. Never throws: a failure here must
 * not stop the recording being processed, and Recall's own retention limit still applies.
 */
export async function removeRecallMediaAfterStorage(params: {
  importId: string;
  botId: string;
  userId: string;
  caseId?: string;
  audioPath: string;
  audioBuffer: Buffer;
}): Promise<boolean> {
  const { importId, botId, userId, caseId, audioPath, audioBuffer } = params;
  let error: string | undefined;
  try {
    const stored = await new ObjectStorageService().getFile(audioPath);
    if (!stored.equals(audioBuffer)) {
      throw new Error('Stored audio does not match the downloaded recording');
    }
    await recallService.deleteBotMedia(botId);
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
    console.error(`[RecallProcessing] Recall media not deleted for import ${importId}:`, error);
  }

  try {
    await storage.createAuditLog({
      eventType: error ? 'recall_media_delete_failed' : 'recall_media_deleted',
      userId,
      caseId,
      ipAddress: 'server-process',
      metadata: { importId, botId, source: 'recall_bot', ...(error ? { error } : {}) },
      severity: error ? 'warning' : 'info',
    });
  } catch (auditErr) {
    console.error(`[RecallProcessing] Could not log Recall media deletion for import ${importId}:`, auditErr);
  }
  return !error;
}

function isConsentDeclinedImport(imp: MeetingImport): boolean {
  return (
    imp.botStatus === 'left_consent_declined' ||
    isConsentDeclinedImportMessage(imp.errorMessage)
  );
}

function isUserCancelledImport(imp: MeetingImport): boolean {
  return (
    imp.botStatus === 'left_user_cancelled' ||
    isUserCancelledImportMessage(imp.errorMessage)
  );
}

/**
 * Ensure cancelled / declined / abandoned imports are not left in pending/live
 * (which makes the client show "producing documents" indefinitely).
 */
export async function reconcileTerminalMeetingImport(
  importRecord: MeetingImport,
): Promise<MeetingImport> {
  const declined = isConsentDeclinedImport(importRecord);
  const cancelled = isUserCancelledImport(importRecord);
  const terminalFailure =
    importRecord.status === 'failed' &&
    isTerminalImportFailureMessage(importRecord.errorMessage);

  if (!declined && !cancelled && !terminalFailure) {
    return importRecord;
  }

  if (importRecord.status === 'discarded' || importRecord.status === 'completed') {
    return importRecord;
  }

  if (importRecord.status === 'failed' && importRecord.errorMessage) {
    return importRecord;
  }

  const errorMessage =
    importRecord.errorMessage ||
    (cancelled
      ? USER_CANCELLED_LIVE_BOT_MESSAGE
      : declined
        ? CONSENT_DECLINED_LIVE_BOT_MESSAGE
        : 'The meeting was not captured.');

  await storage.updateMeetingImport(importRecord.id, {
    status: 'failed',
    errorMessage,
    ...(declined ? { botStatus: 'left_consent_declined' } : {}),
    ...(cancelled && importRecord.botStatus !== 'left_user_cancelled'
      ? { botStatus: importRecord.botStatus || 'left_user_cancelled' }
      : {}),
  });

  return (await storage.getMeetingImport(importRecord.id)) || importRecord;
}

/**
 * Evidence for whether a signed-in bot is worth building: how often, why, and which
 * hosts' firms block LegalNote. Only the host's email domain is kept, not the address.
 */
async function recordBotJoinFailure(
  importRecord: MeetingImport,
  botId: string,
  subCode: string | undefined,
): Promise<void> {
  try {
    const [user, meeting] = await Promise.all([
      storage.getUser(importRecord.userId),
      storage.getScheduledMeetingByBotId(botId),
    ]);
    const attendees = Array.isArray(meeting?.attendees)
      ? (meeting.attendees as Array<{ email?: string; organizer?: boolean }>)
      : [];
    const hostDomain = attendees.find((a) => a.organizer)?.email?.split('@')[1]?.toLowerCase();

    await storage.createAuditLog({
      eventType: 'bot_join_failed',
      userId: importRecord.userId,
      caseId: importRecord.caseId || undefined,
      ipAddress: 'server-process',
      metadata: {
        importId: importRecord.id,
        botId,
        reason: subCode || 'unknown',
        platform: importRecord.meetingPlatform,
        firmId: user?.firmId ?? null,
        ...(hostDomain ? { hostDomain } : {}),
      },
      severity: 'warning',
    });
  } catch (err) {
    console.error(`[RecallProcessing] Could not record join failure for import ${importRecord.id}:`, err);
  }
}

/**
 * If the bot left without ever recording (waiting-room / no-one-joined timeout, etc.),
 * mark the import failed with a clear reason and skip Meeting-to-Matter.
 * Returns true when processing should stop.
 */
export async function markAbandonedIfNeverRecorded(
  importRecord: MeetingImport,
  opts?: { subCode?: string | null; botStatus?: string | null },
): Promise<{ abandoned: boolean; errorMessage?: string; subCode?: string }> {
  if (isConsentDeclinedImport(importRecord) || isUserCancelledImport(importRecord)) {
    return { abandoned: true, errorMessage: importRecord.errorMessage || undefined };
  }

  // Already failed with a never-started reason - do not re-enter processing
  if (
    importRecord.status === 'failed' &&
    typeof importRecord.errorMessage === 'string' &&
    /waiting room|nobody else joined|never started|not admitted|cancelled|no recording was captured/i.test(
      importRecord.errorMessage,
    )
  ) {
    return { abandoned: true, errorMessage: importRecord.errorMessage };
  }

  const botId = importRecord.recallBotId;
  if (!botId) return { abandoned: false };

  let subCode = opts?.subCode || undefined;
  let neverRecorded = false;
  let statusCode = opts?.botStatus || importRecord.botStatus || undefined;

  try {
    const bot = await recallService.getBot(botId);
    subCode = subCode || recallService.getBotSubCode(bot);
    neverRecorded = recallService.botNeverRecorded(bot);
    statusCode = recallService.getBotStatusCode(bot) || statusCode;
  } catch (err: any) {
    console.warn(
      `[RecallProcessing] Could not fetch bot ${botId} for abandon check:`,
      err.message,
    );
  }

  const terminal =
    statusCode === 'done' ||
    statusCode === 'recording_done' ||
    statusCode === 'call_ended' ||
    statusCode === 'fatal';

  const abandonedBySubCode = isAbandonedMeetingSubCode(subCode);
  // Fail fast when the bot finished without ever entering recording - covers
  // timeouts whose sub_code is missing from the payload.
  const abandonedSilent = terminal && neverRecorded;

  if (!abandonedBySubCode && !abandonedSilent) {
    return { abandoned: false, subCode };
  }

  const errorMessage = messageForAbandonedSubCode(subCode);
  console.log(
    `[RecallProcessing] Import ${importRecord.id} abandoned (subCode=${subCode || 'none'}, neverRecorded=${neverRecorded}) - skipping processing`,
  );
  await storage.updateMeetingImport(importRecord.id, {
    status: 'failed',
    botStatus: statusCode || importRecord.botStatus || 'call_ended',
    errorMessage,
  });
  await recordBotJoinFailure(importRecord, botId, subCode);
  return { abandoned: true, errorMessage, subCode };
}

/**
 * Download the recording media URL from Recall.ai's new API format.
 * Tries /recording/?bot_id=... endpoint, falls back to bot.recordings[].
 */
function parseRecallTime(value: string | null | undefined): Date | undefined {
  if (!value) return undefined;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

async function getRecordingUrl(botId: string): Promise<{ url: string; durationSeconds?: number; recordingId?: string; startedAt?: Date } | null> {
  const key = (process.env.RECALL_API_KEY || '')
    .replace(/^(Token|Bearer)\s+/i, '')
    .replace(/[^\x21-\x7E]/g, '')
    .trim();
  const region = process.env.RECALL_REGION || 'us-west-2';
  const base = `https://${region}.recall.ai/api/v1`;

  try {
    // Try the dedicated recordings list endpoint first
    const r = await fetch(`${base}/recording/?bot_id=${botId}`, {
      headers: { 'Authorization': `Token ${key}` },
      signal: AbortSignal.timeout(15000),
    });
    if (r.ok) {
      const data = await r.json() as {
        results?: Array<{
          id: string;
          duration?: number;
          started_at?: string | null;
          completed_at?: string | null;
          media_shortcuts?: {
            audio_only?: { data?: { download_url?: string } };
            audio_mixed?: { data?: { download_url?: string } };
          };
        }>;
      };
      const rec = data.results?.[0];
      if (rec) {
        // Audio only - never fall back to video_mixed (data minimisation).
        const url =
          rec.media_shortcuts?.audio_only?.data?.download_url
          || rec.media_shortcuts?.audio_mixed?.data?.download_url;
        if (url) {
          const startedAt = parseRecallTime(rec.started_at);
          const durationSeconds = recordingDurationSeconds({
            duration: rec.duration,
            startedAt,
            completedAt: parseRecallTime(rec.completed_at),
          });
          return { url, durationSeconds, recordingId: rec.id, startedAt };
        }
      }
    }

    // Fallback: read recordings embedded on the bot object
    const botR = await fetch(`${base}/bot/${botId}/`, {
      headers: { 'Authorization': `Token ${key}` },
      signal: AbortSignal.timeout(15000),
    });
    if (botR.ok) {
      const bot = await botR.json() as {
        recordings?: Array<{
          id: string;
          started_at?: string | null;
          completed_at?: string | null;
          media_shortcuts?: {
            audio_only?: { data?: { url?: string } };
            audio_mixed?: { data?: { url?: string } };
          };
        }>;
      };
      const rec = bot.recordings?.[0];
      if (rec) {
        const url =
          rec.media_shortcuts?.audio_only?.data?.url
          || rec.media_shortcuts?.audio_mixed?.data?.url;
        if (url) {
          const startedAt = parseRecallTime(rec.started_at);
          const durationSeconds = recordingDurationSeconds({
            startedAt,
            completedAt: parseRecallTime(rec.completed_at),
          });
          return { url, durationSeconds, recordingId: rec.id, startedAt };
        }
      }
    }
  } catch (err) {
    console.error(`[RecallProcessing] Failed to get recording URL for bot ${botId}:`, err);
  }
  return null;
}

/**
 * Whether this bot's recording should be made into a note now. LegalNote makes the note
 * as soon as it leaves, whatever the reason; there is no waiting for a rejoin. If it is
 * sent back in, the later part joins the whole meeting and updates the same note.
 * - A later bot already sent back into the same meeting makes the note for all parts.
 * - The client declined when LegalNote went back in: nothing is made from this part.
 */
export async function rejoinGate(imp: MeetingImport): Promise<'wait' | 'go' | 'declined'> {
  const later = await storage.getMeetingImportContinuations(imp.id);
  if (later.some((p) => isConsentDeclinedImport(p))) return 'declined';
  const laterStillCounts = later.some(
    (p) => !(p.status === 'failed' || p.status === 'discarded' || isUserCancelledImport(p)),
  );
  return laterStillCounts ? 'wait' : 'go';
}

/** Where each part's own, untrimmed audio is kept. */
function rawPartPath(importId: string): string {
  return `.private/imports/${importId}/part.mp3`;
}

/** A processed part's own length: the last entry of its audio clock is the part itself. */
export function rawPartLengthSeconds(part: Pick<MeetingImport, 'audioClock'>): number | null {
  const clock = part.audioClock as AudioClock | null | undefined;
  const own = clock?.parts?.[clock.parts.length - 1];
  return typeof own?.lengthSeconds === 'number' && own.lengthSeconds > 0 ? own.lengthSeconds : null;
}

/** The parts of one meeting, first bot first, ending with `tail`. */
async function meetingParts(tail: MeetingImport): Promise<MeetingImport[]> {
  const parts: MeetingImport[] = [tail];
  let cursor = tail;
  while (cursor.continuesImportId && parts.length < 20) {
    const prev = await storage.getMeetingImport(cursor.continuesImportId);
    if (!prev || prev.userId !== tail.userId) break;
    parts.unshift(prev);
    cursor = prev;
  }
  return parts;
}

export type PreparedMeetingAudio = {
  buffer: Buffer;
  durationSeconds?: number;
  recordingStartedAt?: Date;
  recordingId?: string;
  /** Seconds from the start of `buffer` to just after consent, for the consent clip. */
  consentClipSeconds: number | null;
  /** Seconds of small talk dropped before the consent script. */
  trimmedSeconds: number;
  partIds: string[];
  /** Points flagged from the meeting strip, placed on the kept audio. */
  markedMoments: MarkedMoment[];
};

/**
 * Fetch every part of the meeting, join them, and drop the audio before the
 * consent script when it was marked. Each part's copy is stored before Recall's
 * is deleted. Returns null when the last part has no recording.
 */
export async function prepareMeetingAudio(tail: MeetingImport): Promise<PreparedMeetingAudio | null> {
  const parts = await meetingParts(tail);
  const storageService = new ObjectStorageService();
  const buffers: Buffer[] = [];
  const timing: RecordingPart[] = [];
  const usedIds: string[] = [];
  const usedMoments: MarkedMoment[][] = [];
  let tailRecordingId: string | undefined;

  for (const part of parts) {
    const isTail = part.id === tail.id;
    let buffer: Buffer | null = null;
    // A part whose note was already made holds the joined, trimmed meeting in its own
    // recording and length. Its raw audio and raw length are what get joined again.
    const processedBefore = !isTail && !!part.audioClock;
    let durationSeconds = (processedBefore ? rawPartLengthSeconds(part) : part.durationSeconds) ?? undefined;
    let startedAt = part.recordingStartedAt ? new Date(part.recordingStartedAt) : undefined;

    if (!isTail) {
      const rawPath = rawPartPath(part.id);
      const candidates = [rawPath, ...(part.audioStoragePath === rawPath || processedBefore ? [] : [part.audioStoragePath])];
      for (const path of candidates) {
        if (!path || buffer) continue;
        try {
          buffer = await storageService.getFile(path);
        } catch (err: any) {
          console.warn(`[RecallProcessing] Stored part ${part.id} unreadable at ${path}:`, err.message);
        }
      }
    }
    if (!buffer) {
      const recording = part.recallBotId ? await getRecordingUrl(part.recallBotId) : null;
      if (!recording?.url) {
        if (isTail) return null;
        console.warn(`[RecallProcessing] Earlier part ${part.id} has no recording - joining without it`);
        continue;
      }
      const resp = await fetch(recording.url, { signal: AbortSignal.timeout(120000) });
      if (!resp.ok) throw new Error(`Download failed: ${resp.status}`);
      buffer = Buffer.from(await resp.arrayBuffer());
      durationSeconds = recording.durationSeconds ?? durationSeconds;
      startedAt = recording.startedAt ?? startedAt;
      if (isTail) tailRecordingId = recording.recordingId;

      const partPath = rawPartPath(part.id);
      await storageService.uploadFile(partPath, buffer, 'audio/mpeg');
      await storage.updateMeetingImport(part.id, {
        recallRecordingId: recording.recordingId,
        ...(durationSeconds ? { durationSeconds } : {}),
        ...(startedAt ? { recordingStartedAt: startedAt } : {}),
        // Earlier parts keep their own file so a retry need not fetch again.
        ...(!isTail ? { audioStoragePath: partPath } : {}),
      });
      await removeRecallMediaAfterStorage({
        importId: part.id,
        botId: part.recallBotId,
        userId: part.userId,
        caseId: part.caseId || undefined,
        audioPath: partPath,
        audioBuffer: buffer,
      });
    }

    buffers.push(buffer);
    usedIds.push(part.id);
    // A processed part carries the moments of the parts before it too: keep each once.
    const seenMoments = new Set(usedMoments.flat().map((m) => m.id));
    usedMoments.push(parseMarkedMoments(part.markedMoments).filter((m) => !seenMoments.has(m.id)));
    timing.push({
      durationSeconds,
      recordingStartedAt: startedAt,
      consentConfirmedAt: part.consentConfirmedAt,
      // After processing this holds the consent clip length, not seconds into this part.
      consentElapsedSeconds: processedBefore ? null : part.consentElapsedSeconds,
      consentScriptStartedAt: part.consentScriptStartedAt,
    });
  }

  const joined = await joinMp3s(buffers);
  const timeline = combineRecordingParts(timing);
  let cut = consentCutPoints(timeline);
  let buffer = joined.buffer;
  let trimmedSeconds = 0;

  if (cut.trimStartSecond > 0) {
    const trimmed = await trimMp3Start(buffer, cut.trimStartSecond);
    if (trimmed) {
      buffer = trimmed;
      trimmedSeconds = cut.trimStartSecond;
    } else {
      // Keep the whole recording rather than lose the meeting; say so in the audit trail.
      cut = consentCutPoints({ consentSecond: timeline.consentSecond, scriptStartSecond: null });
      await storage.createAuditLog({
        eventType: 'pre_script_audio_not_removed',
        userId: tail.userId,
        caseId: tail.caseId || undefined,
        ipAddress: 'server-process',
        metadata: { importId: tail.id, scriptStartSecond: timeline.scriptStartSecond, reason: 'audio_trim_unavailable' },
        severity: 'warning',
      });
    }
  }

  if (usedIds.length > 1) {
    await storage.createAuditLog({
      eventType: 'meeting_recording_parts_joined',
      userId: tail.userId,
      caseId: tail.caseId || undefined,
      ipAddress: 'server-process',
      metadata: {
        importId: tail.id,
        partImportIds: usedIds,
        partOffsetsSeconds: timeline.partOffsets,
        joinMethod: joined.method,
      },
      severity: 'info',
    });
  }
  if (trimmedSeconds > 0) {
    await storage.createAuditLog({
      eventType: 'pre_script_audio_removed',
      userId: tail.userId,
      caseId: tail.caseId || undefined,
      ipAddress: 'server-process',
      metadata: { importId: tail.id, secondsRemoved: trimmedSeconds },
      severity: 'info',
    });
  }

  // A part's offset is only right when every earlier part's length is known.
  let lengthsKnown = true;
  const markedMoments = placeMomentsOnAudio(
    usedMoments.map((moments, i) => {
      const offsetSeconds = lengthsKnown ? timeline.partOffsets[i] : null;
      const length = timing[i].durationSeconds;
      if (!(typeof length === 'number' && length > 0)) lengthsKnown = false;
      return { moments, recordingStartedAt: timing[i].recordingStartedAt, offsetSeconds };
    }),
    trimmedSeconds,
  );
  if (markedMoments.length > 0) {
    // Kept on the last part so a recording filed later (assign) still has them.
    await storage.updateMeetingImport(tail.id, { markedMoments });
  }

  // How server time maps onto the kept audio, so handwritten lines (shared/ink.ts) can be
  // placed on it whenever they arrive, including pages synced after processing.
  {
    let known = true;
    const audioClock: AudioClock = {
      trimmedSeconds,
      parts: timing.map((t, i) => {
        const offsetSeconds = known ? timeline.partOffsets[i] : null;
        if (!(typeof t.durationSeconds === 'number' && t.durationSeconds > 0)) known = false;
        return {
          recordingStartedAt: t.recordingStartedAt ? new Date(t.recordingStartedAt).toISOString() : null,
          offsetSeconds: typeof offsetSeconds === 'number' ? offsetSeconds : null,
          // Each part's own length, kept so a later rejoin can join this part again.
          lengthSeconds: typeof t.durationSeconds === 'number' && t.durationSeconds > 0 ? t.durationSeconds : null,
        };
      }),
    };
    await storage.updateMeetingImport(tail.id, { audioClock });
  }

  const firstStart = timing.find((t) => t.recordingStartedAt)?.recordingStartedAt;
  return {
    buffer,
    durationSeconds: timeline.totalSeconds !== null ? Math.max(1, timeline.totalSeconds - trimmedSeconds) : undefined,
    recordingStartedAt: firstStart ? new Date(firstStart) : undefined,
    recordingId: tailRecordingId,
    consentClipSeconds: cut.consentClipSeconds,
    trimmedSeconds,
    partIds: usedIds,
    markedMoments,
  };
}

/** Earlier parts are now inside the last part's recording; take them off the live list. */
async function markEarlierPartsJoined(prepared: PreparedMeetingAudio, tailId: string): Promise<void> {
  for (const id of prepared.partIds) {
    if (id === tailId) continue;
    await storage.updateMeetingImport(id, { status: 'completed' });
  }
}

/**
 * The matter on the meeting card LegalNote was sent from, when the recording has none of its own.
 * Only the same user's card and a matter that user can open.
 */
export async function matterFromMeetingCard(importRecord: MeetingImport): Promise<string | null> {
  if (!importRecord.scheduledMeetingId) return null;
  try {
    const meeting = await storage.getScheduledMeeting(importRecord.scheduledMeetingId);
    if (!meeting?.caseId || meeting.userId !== importRecord.userId) return null;
    const matter = await storage.getCase(meeting.caseId, importRecord.userId);
    return matter ? matter.id : null;
  } catch (err: any) {
    console.warn(`[RecallProcessing] Could not read the meeting card for import ${importRecord.id}:`, err.message);
    return null;
  }
}

/**
 * Process a completed bot recording: download, store, and trigger transcription + doc generation.
 * Safe to call multiple times - guarded by import status check.
 */
export async function processBotRecording(
  importRecord: MeetingImport,
  options: { sessionId?: string } = {},
): Promise<void> {
  const { id: importId, recallBotId: botId, userId } = importRecord;
  // A matter linked to the meeting card after LegalNote joined: the recording goes to it,
  // instead of waiting to be assigned by hand.
  const caseId = importRecord.caseId || (await matterFromMeetingCard(importRecord));
  if (caseId && !importRecord.caseId) {
    await storage.updateMeetingImport(importId, { caseId });
    importRecord = { ...importRecord, caseId };
  }

  if (isConsentDeclinedImport(importRecord) || isUserCancelledImport(importRecord)) {
    console.log(`[RecallProcessing] Import ${importId} declined/cancelled - skipping processing`);
    await reconcileTerminalMeetingImport(importRecord);
    return;
  }

  const abandon = await markAbandonedIfNeverRecorded(importRecord);
  if (abandon.abandoned) {
    return;
  }

  if (!botId) {
    console.warn(`[RecallProcessing] Import ${importId} has no botId - skipping`);
    return;
  }

  // Already joined into a later part's recording.
  if (importRecord.status === 'completed') return;
  const gate = await rejoinGate(importRecord);
  if (gate === 'wait') return;
  if (gate === 'declined') {
    await storage.updateMeetingImport(importId, {
      status: 'failed',
      botStatus: 'left_consent_declined',
      errorMessage: CONSENT_DECLINED_LIVE_BOT_MESSAGE,
    });
    return;
  }

  if (!caseId) {
    // No case linked yet - store the recording and await assignment
    console.log(`[RecallProcessing] Import ${importId} has no caseId - storing recording and awaiting assignment`);
    await storage.updateMeetingImport(importId, { status: 'pending' });

    // All parts of the meeting, joined, with small talk before the consent script removed.
    let prepared: PreparedMeetingAudio | null;
    try {
      prepared = await prepareMeetingAudio(importRecord);
    } catch (err: any) {
      console.error(`[RecallProcessing] Download error for unlinked import ${importId}:`, err.message);
      await storage.updateMeetingImport(importId, { status: 'failed', errorMessage: `Recording download failed: ${err.message}` });
      return;
    }
    if (!prepared) {
      console.error(`[RecallProcessing] No recording URL for bot ${botId} (unlinked import)`);
      const abandon = await markAbandonedIfNeverRecorded(importRecord);
      await storage.updateMeetingImport(importId, {
        status: 'failed',
        errorMessage:
          abandon.errorMessage ||
          'Recording not available - the call may have been too short or LegalNote was not admitted',
      });
      return;
    }

    const metaUpdate: Partial<MeetingImport> = { recallRecordingId: prepared.recordingId, importedAt: new Date() };
    if (prepared.recordingStartedAt && !importRecord.meetingStartTime) metaUpdate.meetingStartTime = prepared.recordingStartedAt;
    if (prepared.durationSeconds) {
      metaUpdate.durationSeconds = prepared.durationSeconds;
      const hours = prepared.durationSeconds / 3600;
      metaUpdate.recallCostUSD = ((0.70 + 0.15) * hours).toFixed(4);
    }
    // The consent clip length is measured on the stored (joined, trimmed) audio.
    if (prepared.consentClipSeconds !== null) metaUpdate.consentElapsedSeconds = prepared.consentClipSeconds;
    await storage.updateMeetingImport(importId, metaUpdate);

    const audioBuffer = prepared.buffer;
    const audioPath = `.private/imports/${importId}/recording.mp3`;
    const mimeType = 'audio/mpeg';
    try {
      const storageService = new ObjectStorageService();
      await storageService.uploadFile(audioPath, audioBuffer, mimeType);
      console.log(`[RecallProcessing] Uploaded audio to ${audioPath} (awaiting assignment)`);
    } catch (err: any) {
      console.error(`[RecallProcessing] Upload failed for unlinked import ${importId}:`, err.message);
      await storage.updateMeetingImport(importId, { status: 'failed', errorMessage: `Upload failed: ${err.message}` });
      return;
    }

    await storage.updateMeetingImport(importId, {
      status: 'awaiting_assignment',
      audioStoragePath: audioPath,
    });
    await markEarlierPartsJoined(prepared, importId);

    await storage.createAuditLog({
      eventType: 'meeting_import_awaiting_assignment',
      userId,
      caseId: undefined,
      ipAddress: 'server-process',
      metadata: { importId, botId, source: 'recall_bot' },
      severity: 'info',
    });

    console.log(`[RecallProcessing] Import ${importId} stored - awaiting matter assignment`);
    return;
  }

  // Prevent double-processing - allow retrying failed imports and newly assigned ones
  const fresh = await storage.getMeetingImport(importId);
  if (!fresh || !['live', 'pending', 'failed'].includes(fresh.status)) {
    console.log(`[RecallProcessing] Import ${importId} already in status "${fresh?.status}" - skipping`);
    return;
  }
  if (isConsentDeclinedImport(fresh) || isUserCancelledImport(fresh)) {
    console.log(`[RecallProcessing] Import ${importId} declined/cancelled - skipping processing`);
    await reconcileTerminalMeetingImport(fresh);
    return;
  }

  console.log(`[RecallProcessing] Starting processing for import ${importId} (bot ${botId})`);
  await storage.updateMeetingImport(importId, { status: 'pending' });

  let audioPath: string;
  let mimeType: string;
  let audioBufferForConsent: Buffer | null = null;
  // Every part of this meeting, so handwritten pages written during any part move into its session.
  let partIdsForInk: string[] = [importId];
  // Seconds from the start of the stored audio to just after consent.
  let consentClipSeconds: number | null =
    fresh.consentElapsedSeconds != null && fresh.consentElapsedSeconds >= 0 ? fresh.consentElapsedSeconds : null;

  // If the recording was previously stored (e.g. was awaiting_assignment), use that file
  // rather than trying to re-fetch from Recall (the URL may have expired)
  if (fresh.audioStoragePath) {
    console.log(`[RecallProcessing] Using pre-stored recording at ${fresh.audioStoragePath} for import ${importId}`);
    audioPath = fresh.audioStoragePath;
    mimeType = audioPath.endsWith('.mp4') ? 'video/mp4' : 'audio/mpeg';
    if (fresh.consentConfirmed && fresh.consentElapsedSeconds != null && fresh.consentElapsedSeconds >= 0) {
      try {
        const storageService = new ObjectStorageService();
        audioBufferForConsent = await storageService.getFile(audioPath);
      } catch (err: any) {
        console.warn(`[RecallProcessing] Could not load stored audio for consent segment:`, err.message);
      }
    }
  } else {
    // Fresh import - fetch every part of the meeting from Recall, joined, with the
    // small talk before the consent script removed.
    console.log(`[RecallProcessing] Downloading recording for import ${importId}`);
    let prepared: PreparedMeetingAudio | null;
    try {
      prepared = await prepareMeetingAudio(fresh);
    } catch (err: any) {
      console.error(`[RecallProcessing] Download error for import ${importId}:`, err.message);
      await storage.updateMeetingImport(importId, { status: 'failed', errorMessage: `Recording download failed: ${err.message}` });
      return;
    }
    if (!prepared) {
      console.error(`[RecallProcessing] No recording URL for bot ${botId}`);
      const abandon = await markAbandonedIfNeverRecorded(fresh);
      await storage.updateMeetingImport(importId, {
        status: 'failed',
        errorMessage:
          abandon.errorMessage ||
          'Recording not available - the call may have been too short or LegalNote was not admitted',
      });
      return;
    }

    const metaUpdate: Partial<MeetingImport> = {
      recallRecordingId: prepared.recordingId,
      importedAt: new Date(),
    };
    if (prepared.recordingStartedAt && !fresh.meetingStartTime) metaUpdate.meetingStartTime = prepared.recordingStartedAt;
    if (prepared.durationSeconds) {
      metaUpdate.durationSeconds = prepared.durationSeconds;
      const hours = prepared.durationSeconds / 3600;
      metaUpdate.recallCostUSD = ((0.70 + 0.15) * hours).toFixed(4);
    }
    if (prepared.consentClipSeconds !== null) metaUpdate.consentElapsedSeconds = prepared.consentClipSeconds;
    await storage.updateMeetingImport(importId, metaUpdate);
    consentClipSeconds = prepared.consentClipSeconds;

    const audioBuffer = prepared.buffer;
    mimeType = 'audio/mpeg';
    audioPath = `.private/imports/${importId}/recording.mp3`;
    try {
      const storageService = new ObjectStorageService();
      await storageService.uploadFile(audioPath, audioBuffer, mimeType);
      console.log(`[RecallProcessing] Uploaded audio to ${audioPath}`);
    } catch (err: any) {
      console.error(`[RecallProcessing] Upload failed for import ${importId}:`, err.message);
      await storage.updateMeetingImport(importId, { status: 'failed', errorMessage: `Upload failed: ${err.message}` });
      return;
    }

    await storage.updateMeetingImport(importId, { audioStoragePath: audioPath });
    await markEarlierPartsJoined(prepared, importId);
    partIdsForInk = Array.from(new Set([importId, ...prepared.partIds]));
    audioBufferForConsent = audioBuffer;
  }

  // Reuse the existing audio_recordings row for this import's stored file if one
  // already exists (e.g. a retried/re-processed import), rather than inserting a
  // new row every time. A fresh row here would orphan any sealed consent log that
  // was already linked to the original recording's id, breaking assertSealedConsent.
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + 7);
  const caseRecordings = await storage.getAudioRecordingsByCaseId(caseId);
  const existingForThisFile = caseRecordings.find((r) => r.filePath === audioPath);

  // LegalNote went back into a meeting whose note was already made: this part joins
  // that meeting's session, so the meeting keeps one note, which is then updated.
  let earlierSessionId: string | undefined;
  if (!existingForThisFile && fresh.continuesImportId) {
    const earlier = (await meetingParts(fresh)).filter((p) => p.id !== importId).reverse();
    for (const part of earlier) {
      const rec = caseRecordings.find(
        (r) => r.filePath === `.private/imports/${part.id}/recording.mp3` && !!r.meetingSessionId,
      );
      if (rec?.meetingSessionId) {
        earlierSessionId = rec.meetingSessionId;
        break;
      }
    }
  }

  // Each bot recording is its own session on the matter. Without this the
  // pipeline filed the new meeting under the matter's latest existing session.
  const latestImport = (await storage.getMeetingImport(importId)) ?? fresh;
  let sessionId: string;
  let meetingStart: Date;
  try {
    const resolved = await resolveBotRecordingSession({
      storage,
      importRecord: latestImport,
      caseId,
      userId,
      assignedSessionId: options.sessionId,
      linkedSessionId: existingForThisFile?.meetingSessionId ?? earlierSessionId,
    });
    sessionId = resolved.sessionId;
    meetingStart = resolved.meetingStart;
    if (earlierSessionId && sessionId === earlierSessionId) {
      // The session now covers every part of the meeting.
      if (latestImport.durationSeconds) {
        await storage.updateMeetingSession(sessionId, { durationSeconds: latestImport.durationSeconds });
      }
      await storage.createAuditLog({
        eventType: 'meeting_note_continued',
        userId,
        caseId,
        ipAddress: 'server-process',
        metadata: { importId, botId, sessionId, continuesImportId: fresh.continuesImportId },
        severity: 'info',
      });
    }
    // Points flagged from the meeting strip go with the session, for the attendance note.
    const flagged = parseMarkedMoments(latestImport.markedMoments).filter((m) => m.audioSecond != null);
    if (flagged.length > 0) {
      await storage.updateMeetingSession(sessionId, { markedMoments: flagged });
    }
    if (latestImport.audioClock) {
      await storage.updateMeetingSession(sessionId, { audioClock: latestImport.audioClock });
    }
    try {
      const { attachMeetingPagesToSession } = await import('./inkService');
      await attachMeetingPagesToSession({ importIds: partIdsForInk, caseId, sessionId });
    } catch (err: any) {
      console.error(`[RecallProcessing] Could not move handwritten pages into session ${sessionId}:`, err.message);
    }
    if (resolved.created) {
      await storage.createAuditLog({
        eventType: 'meeting_session_created',
        userId,
        caseId,
        ipAddress: 'server-process',
        metadata: { importId, botId, sessionId, source: 'recall_bot' },
        severity: 'info',
      });
    }
  } catch (err: any) {
    console.error(`[RecallProcessing] Could not create a session for import ${importId}:`, err.message);
    await storage.updateMeetingImport(importId, {
      status: 'failed',
      errorMessage: `Could not add this recording as a session: ${err.message}`,
    });
    return;
  }

  const audioRecord = existingForThisFile
    ? (await storage.updateAudioRecording(existingForThisFile.id, {
        mimeType,
        // latestImport holds the length saved above; fresh was read before it.
        duration: latestImport.durationSeconds || existingForThisFile.duration || undefined,
        expiresAt,
        meetingSessionId: sessionId,
      })) ?? existingForThisFile
    : await storage.createAudioRecording({
        caseId,
        meetingSessionId: sessionId,
        filePath: audioPath,
        mimeType,
        duration: latestImport.durationSeconds || undefined,
        expiresAt,
      });
  // The note is dated from the recording; use when the meeting happened, not when it was processed.
  await storage.updateAudioRecording(audioRecord.id, { recordedAt: meetingStart });

  let consentSegmentPath: string | undefined;
  let consentDurationSeconds: number | undefined;
  const consentNow = (await storage.getMeetingImport(importId)) ?? fresh;
  if (
    consentNow.consentConfirmed &&
    consentClipSeconds != null &&
    audioBufferForConsent
  ) {
    try {
      const preserved = await preserveConsentSegmentFromFullAudio({
        audioBuffer: audioBufferForConsent,
        mimeType,
        consentDurationSeconds: consentClipSeconds,
      });
      if (preserved) {
        consentSegmentPath = preserved.consentSegmentPath;
        consentDurationSeconds = preserved.consentDurationSeconds;
        await storage.updateAudioRecording(audioRecord.id, {
          consentSegmentPath,
          consentDurationSeconds,
        });
        console.log(`[RecallProcessing] Preserved consent segment for import ${importId}: ${consentSegmentPath}`);
      }
    } catch (err: any) {
      console.error(`[RecallProcessing] Failed to preserve consent segment for import ${importId}:`, err.message);
    }
  }

  await applyObjectLegalHoldForNewRecording({
    caseId,
    audioRecordingId: audioRecord.id,
    filePath: audioPath,
    consentSegmentPath,
    userId,
  });

  const { assertSealedConsent, SealedConsentError } = await import('./assertSealedConsent');
  const { requiresSealedConsentForProcessing } = await import('@shared/schema');
  const caseForConsent = await storage.getCase(caseId, userId);
  if (requiresSealedConsentForProcessing(
    (caseForConsent as { matterKind?: string } | undefined)?.matterKind,
    (caseForConsent as { hasExternalAttendees?: boolean } | undefined)?.hasExternalAttendees,
  )) {
    try {
      await assertSealedConsent(caseId, userId, audioRecord.id);
    } catch (error: any) {
      if (error instanceof SealedConsentError) {
        console.error(`[RecallProcessing] Sealed consent gate failed for case ${caseId}:`, error.message);
        await storage.updateMeetingImport(importId, {
          status: 'failed',
          errorMessage: error.message,
        });
        return;
      }
      throw error;
    }
  }

  await storage.updateMeetingImport(importId, {
    status: 'transcribing',
    audioStoragePath: audioPath,
  });

  await storage.updateMeetingSession(sessionId, { status: 'processing' });

  await storage.updateCase(caseId, {
    status: 'processing',
    aiProcessingMetadata: {
      status: 'processing',
      progress: 0,
      currentStep: 'Queued for processing...',
      processingQueuedAt: new Date().toISOString(),
    },
  }, userId);

  // Enqueue the AI processing job (transcription + document generation)
  const { jobQueue } = await import('./jobQueue');
  const { AI_PROCESSING_MAX_ATTEMPTS } = await import('./transcriptionWait');
  const jobId = await jobQueue.addJob(
    'ai-processing',
    // A rejoin updates the meeting's existing note rather than adding a second one.
    { caseId, userId, sessionId, updateEarlierNote: !!earlierSessionId && sessionId === earlierSessionId },
    { maxAttempts: AI_PROCESSING_MAX_ATTEMPTS },
  );
  console.log(`[RecallProcessing] Enqueued AI processing job ${jobId} for import ${importId}`);

  // Listen for job completion/failure to update import status
  const onCompleted = async (job: { id: string }) => {
    if (job.id !== jobId) return;
    jobQueue.off('job:completed', onCompleted);
    jobQueue.off('job:failed', onFailed);
    await storage.updateMeetingImport(importId, { status: 'completed' });
    await storage.createAuditLog({
      eventType: 'meeting_import_completed',
      userId,
      caseId,
      ipAddress: 'server-process',
      metadata: { importId, botId, source: 'recall_bot' },
      severity: 'info',
    });
    console.log(`[RecallProcessing] Import ${importId} completed successfully`);
  };
  const onFailed = async (job: { id: string; error?: string }) => {
    if (job.id !== jobId) return;
    jobQueue.off('job:completed', onCompleted);
    jobQueue.off('job:failed', onFailed);
    console.error(`[RecallProcessing] Processing pipeline failed for import ${importId}:`, job.error);
    await storage.updateMeetingImport(importId, { status: 'failed', errorMessage: job.error || 'Processing failed' });
    try {
      await storage.createAuditLog({
        eventType: 'meeting_recording_failed',
        userId,
        caseId,
        ipAddress: 'server-process',
        metadata: {
          importId,
          botId,
          reason: job.error || 'Processing failed',
          source: 'recall_bot',
        },
        severity: 'warning',
      });
    } catch (auditErr) {
      console.warn('[RecallProcessing] Failed to write recording failure audit:', auditErr);
    }
  };
  jobQueue.on('job:completed', onCompleted);
  jobQueue.on('job:failed', onFailed);
}

/**
 * Scan all live imports, poll Recall.ai, and trigger processing for completed ones.
 * Runs on the 5-minute cron.
 */
export async function checkLiveImports(): Promise<void> {
  const liveImports = await storage.getLiveMeetingImports();
  if (!liveImports.length) return;

  console.log(`[RecallProcessing] Checking ${liveImports.length} live import(s)`);

  for (const imp of liveImports) {
    if (!imp.recallBotId) continue;
    try {
      const bot = await recallService.getBot(imp.recallBotId);
      const statusCode = recallService.getBotStatusCode(bot) || null;
      const subCode = recallService.getBotSubCode(bot);
      console.log(
        `[RecallProcessing] Import ${imp.id} bot ${imp.recallBotId}: ${statusCode}${subCode ? ` (${subCode})` : ''}`,
      );

      if (statusCode === 'done' || statusCode === 'recording_done' || statusCode === 'call_ended') {
        await storage.updateMeetingImport(imp.id, { botStatus: statusCode });
        const refreshed = (await storage.getMeetingImport(imp.id)) || imp;
        const abandon = await markAbandonedIfNeverRecorded(
          { ...refreshed, botStatus: statusCode },
          { subCode, botStatus: statusCode },
        );
        if (abandon.abandoned) {
          await reconcileTerminalMeetingImport(
            (await storage.getMeetingImport(imp.id)) || refreshed,
          );
          continue;
        }
        if (statusCode === 'done' || statusCode === 'recording_done') {
          await processBotRecording({ ...refreshed, botStatus: statusCode });
        }
      } else if (statusCode === 'fatal') {
        const abandon = await markAbandonedIfNeverRecorded(
          { ...imp, botStatus: 'fatal' },
          { subCode, botStatus: 'fatal' },
        );
        if (!abandon.abandoned) {
          await storage.updateMeetingImport(imp.id, {
            botStatus: 'fatal',
            status: 'failed',
            errorMessage: 'LegalNote ran into an error it could not recover from',
          });
          try {
            await storage.createAuditLog({
              eventType: 'meeting_recording_failed',
              userId: imp.userId,
              caseId: imp.caseId || undefined,
              ipAddress: 'server-process',
              metadata: {
                importId: imp.id,
                botId: imp.recallBotId,
                reason: subCode
                  ? `Bot fatal error (${subCode})`
                  : 'LegalNote ran into an error it could not recover from',
                source: 'recall_bot',
              },
              severity: 'warning',
            });
          } catch (auditErr) {
            console.warn('[RecallProcessing] Failed to write fatal-bot audit:', auditErr);
          }
        }
      } else if (statusCode) {
        await storage.updateMeetingImport(imp.id, { botStatus: statusCode });
      }
    } catch (err: any) {
      console.error(`[RecallProcessing] Error checking import ${imp.id}:`, err.message);
    }
  }
}
