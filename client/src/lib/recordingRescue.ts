import { indexedDBBackup, type StoredSession } from "@/lib/indexedDBBackup";
import {
  LIVE_HEARTBEAT_STALE_MS,
  deviceSessionAction,
  isQuiet,
  serverHoldsAllDeviceChunks,
} from "@shared/recordingRecovery";

/**
 * Interrupted recordings: upload audio left on this device as soon as it is online,
 * recover whatever the server then holds in full, and list only what still needs
 * the solicitor.
 */

export interface IncompleteServerSession {
  id: string;
  caseId: string | null;
  caseName: string | null;
  clientName: string | null;
  status: string;
  chunksReceived: number;
  totalBytes: number;
  startedAt: string;
  lastActivityAt: string;
  durationSeconds: number;
}

export interface Recoverability {
  recoverable: boolean;
  chunkCount: number;
  missingIndices: number[];
  totalBytes: number;
  status: string | null;
}

export interface RecoveryResult {
  success: boolean;
  caseId?: string;
  audioRecordingId?: string;
  durationSeconds?: number;
  hasConsent?: boolean;
  message: string;
}

/** One recording waiting for the solicitor, wherever its audio is. */
export interface InterruptedRecording {
  /** The server session id, or the device id when the audio has not reached the server. */
  id: string;
  /** The copy on this device, if there is one. */
  deviceSessionId: string | null;
  /** The audio is only on this device. */
  deviceOnly: boolean;
  title: string | null;
  startedAt: string;
  durationSeconds: number;
}

const CHUNK_SECONDS = 10;
const HEARTBEAT_PREFIX = "legalnote_live_recording:";

/* ---------- live recording heartbeat (shared across tabs) ---------- */

export function beatLiveRecording(ids: Array<string | null | undefined>): void {
  const at = String(Date.now());
  for (const id of ids) {
    if (!id) continue;
    try {
      localStorage.setItem(HEARTBEAT_PREFIX + id, at);
    } catch {
      /* private mode or quota */
    }
  }
}

export function endLiveRecording(ids: Array<string | null | undefined>): void {
  for (const id of ids) {
    if (!id) continue;
    try {
      localStorage.removeItem(HEARTBEAT_PREFIX + id);
    } catch {
      /* ignore */
    }
  }
}

function heartbeatFor(ids: Array<string | null | undefined>): number | null {
  let latest: number | null = null;
  for (const id of ids) {
    if (!id) continue;
    try {
      const raw = localStorage.getItem(HEARTBEAT_PREFIX + id);
      const at = raw ? Number(raw) : NaN;
      if (Number.isFinite(at)) latest = latest == null ? at : Math.max(latest, at);
    } catch {
      /* ignore */
    }
  }
  return latest;
}

function isLive(ids: Array<string | null | undefined>): boolean {
  const at = heartbeatFor(ids);
  return at != null && Date.now() - at < LIVE_HEARTBEAT_STALE_MS;
}

/* ---------- server calls ---------- */

export function friendlyRecoveryError(message: string | undefined): string {
  if (!message) return "The recording couldn't be recovered. Try again.";
  if (/insert into|values \(|returning "/i.test(message)) {
    return "The recovered matter couldn't be created. Try again.";
  }
  if (/session not found/i.test(message)) {
    return "The recording couldn't be found on the server. If it was made on another device, open LegalNote there while online.";
  }
  return message.length > 180 ? `${message.slice(0, 180)}…` : message;
}

async function fetchIncompleteServerSessions(): Promise<IncompleteServerSession[]> {
  const response = await fetch("/api/audio/incomplete-sessions", { credentials: "include" });
  if (!response.ok) throw new Error(`Could not list interrupted recordings (${response.status})`);
  const data = await response.json();
  return Array.isArray(data) ? data : [];
}

async function fetchRecoverability(sessionId: string): Promise<Recoverability | null> {
  const response = await fetch(`/api/audio/incomplete-sessions/${sessionId}/recoverability`, {
    credentials: "include",
  });
  return response.ok ? response.json() : null;
}

async function createServerSession(device: StoredSession): Promise<string> {
  const response = await fetch("/api/audio/chunk-session", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mimeType: device.mimeType,
      caseId: device.caseId || undefined,
      deviceStartedAt: new Date(device.startedAt).toISOString(),
      deviceNow: new Date().toISOString(),
    }),
  });
  if (!response.ok) throw new Error(`Could not open a server session (${response.status})`);
  const { sessionId } = await response.json();
  return sessionId;
}

class SessionGoneError extends Error {}

async function uploadChunk(sessionId: string, chunkNumber: number, data: Blob): Promise<void> {
  const form = new FormData();
  form.append("chunk", data, `chunk_${chunkNumber}.webm`);
  form.append("chunkNumber", chunkNumber.toString());
  const response = await fetch(`/api/audio/recovery-chunk/${sessionId}`, {
    method: "POST",
    credentials: "include",
    body: form,
  });
  if (response.ok) return;
  const text = await response.text().catch(() => "");
  if (/not found|already finalized/i.test(text)) throw new SessionGoneError(text);
  throw new Error(text.slice(0, 160) || `Upload failed (${response.status})`);
}

export async function recoverSessionRequest(sessionId: string): Promise<RecoveryResult> {
  const response = await fetch(`/api/audio/recover-session/${sessionId}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  const text = await response.text();
  let result: RecoveryResult;
  try {
    result = JSON.parse(text);
  } catch {
    throw new Error(text.slice(0, 160) || `Recovery failed (${response.status})`);
  }
  if (!result.success) throw new Error(friendlyRecoveryError(result.message));
  return result;
}

export async function discardServerSession(sessionId: string): Promise<void> {
  await fetch(`/api/audio/recover-session/${sessionId}`, {
    method: "DELETE",
    credentials: "include",
  }).catch(() => {});
}

/* ---------- uploading audio left on this device ---------- */

/**
 * Send the audio held on this device to the server. A copy that never had a server
 * session (recorded offline), or whose session was closed, gets a new one.
 * Returns the server session id, or null if nothing could be uploaded.
 */
export async function uploadDeviceSession(
  device: StoredSession,
  onProgress?: (uploaded: number, total: number) => void,
): Promise<string | null> {
  const chunks = await indexedDBBackup.getSessionChunks(device.id);
  if (chunks.length === 0) return null;

  let target: string | null = device.cloudSessionId ?? (device.id.startsWith("local_") ? null : device.id);

  const sendAll = async (sessionId: string, onlyPending: boolean) => {
    const toSend = onlyPending ? chunks.filter((c) => !c.uploaded) : chunks;
    let sent = 0;
    for (const chunk of toSend) {
      await uploadChunk(sessionId, chunk.chunkNumber, chunk.data);
      sent += 1;
      onProgress?.(sent, toSend.length);
      await indexedDBBackup.markChunkUploaded(device.id, chunk.chunkNumber).catch(() => {});
    }
  };

  if (target) {
    try {
      await sendAll(target, true);
      const server = await fetchRecoverability(target);
      if (!serverHoldsAllDeviceChunks(chunks.map((c) => c.chunkNumber), server)) {
        // Pieces marked as sent may not have reached durable storage: send them all.
        await sendAll(target, false);
      }
      return target;
    } catch (error) {
      if (!(error instanceof SessionGoneError)) throw error;
      target = null;
    }
  }

  target = await createServerSession(device);
  await indexedDBBackup.setCloudSessionId(device.id, target);
  await sendAll(target, false);
  return target;
}

/** Remove the device copy once the server is known to hold all of it. */
async function clearDeviceCopyIfSafe(device: StoredSession, serverId: string): Promise<void> {
  const chunks = await indexedDBBackup.getSessionChunks(device.id);
  const server = await fetchRecoverability(serverId);
  if (serverHoldsAllDeviceChunks(chunks.map((c) => c.chunkNumber), server)) {
    await indexedDBBackup.clearSession(device.id);
  }
}

function serverIdsFor(device: StoredSession): string[] {
  return [device.id, device.cloudSessionId].filter((x): x is string => !!x);
}

/* ---------- the quiet pass on sign-in and on reconnect ---------- */

export interface RescueOutcome {
  recovered: Array<{ caseId: string; durationSeconds: number; hasConsent: boolean }>;
  waiting: InterruptedRecording[];
}

let rescueInFlight: Promise<RescueOutcome> | null = null;
let markFirstRescueDone: () => void = () => {};
const firstRescueDone = new Promise<void>((resolve) => {
  markFirstRescueDone = resolve;
});

/**
 * Resolves once the first quiet pass has finished (or after a while regardless),
 * so the dashboard doesn't flash recordings that are about to be recovered.
 */
export function afterFirstRescue(): Promise<void> {
  return Promise.race([firstRescueDone, new Promise<void>((resolve) => setTimeout(resolve, 20_000))]);
}

/** Runs at most once at a time; a second caller shares the first run. */
export function runRecordingRescue(): Promise<RescueOutcome> {
  if (!rescueInFlight) {
    rescueInFlight = doRescue().finally(() => {
      rescueInFlight = null;
      markFirstRescueDone();
    });
  }
  return rescueInFlight;
}

async function doRescue(): Promise<RescueOutcome> {
  const now = new Date();
  const online = typeof navigator === "undefined" ? true : navigator.onLine;
  const recovered: RescueOutcome["recovered"] = [];

  // 1. Audio on this device: upload it, or clear copies that hold nothing.
  const deviceSessions = await indexedDBBackup.getInterruptedSessions().catch(() => [] as StoredSession[]);
  const liveIds = new Set<string>();
  for (const device of deviceSessions) {
    const chunks = await indexedDBBackup.getSessionChunks(device.id).catch(() => []);
    const action = deviceSessionAction({
      chunkCount: chunks.length,
      lastActivityAt: device.lastActivityAt,
      heartbeatAt: heartbeatFor(serverIdsFor(device)),
      online,
      now,
    });
    if (action === "leave-live" || action === "wait") {
      serverIdsFor(device).forEach((id) => liveIds.add(id));
      continue;
    }
    if (action === "clear-empty") {
      await indexedDBBackup.clearSession(device.id).catch(() => {});
      continue;
    }
    if (action === "upload") {
      try {
        await uploadDeviceSession(device);
      } catch (error) {
        console.warn(`[Recovery] Upload from this device failed for ${device.id}:`, error);
      }
    }
  }

  // 2. Recover anything the server now holds in full, unless it is still being recorded.
  let serverSessions: IncompleteServerSession[] = [];
  if (online) {
    try {
      serverSessions = await fetchIncompleteServerSessions();
    } catch (error) {
      console.warn("[Recovery] Could not list interrupted recordings:", error);
    }
  }

  const remainingServer: IncompleteServerSession[] = [];
  for (const session of serverSessions) {
    if (liveIds.has(session.id) || isLive([session.id])) continue;
    if (!isQuiet(session.lastActivityAt, now)) continue;
    try {
      const server = await fetchRecoverability(session.id);
      if (!server?.recoverable) {
        remainingServer.push(session);
        continue;
      }
      const result = await recoverSessionRequest(session.id);
      if (result.success && result.caseId) {
        recovered.push({
          caseId: result.caseId,
          durationSeconds: result.durationSeconds ?? 0,
          hasConsent: !!result.hasConsent,
        });
        const device = deviceSessions.find((d) => serverIdsFor(d).includes(session.id));
        if (device) await indexedDBBackup.clearSession(device.id).catch(() => {});
      } else {
        remainingServer.push(session);
      }
    } catch (error) {
      console.warn(`[Recovery] Automatic recovery failed for ${session.id}:`, error);
      remainingServer.push(session);
    }
  }

  // 3. Device copies that the server now holds in full can go.
  for (const device of deviceSessions) {
    const serverId = device.cloudSessionId ?? (device.id.startsWith("local_") ? null : device.id);
    if (serverId && remainingServer.some((s) => s.id === serverId)) {
      await clearDeviceCopyIfSafe(device, serverId).catch(() => {});
    }
  }

  return { recovered, waiting: await listInterruptedRecordings(remainingServer, liveIds) };
}

/**
 * Everything still waiting for the solicitor: server sessions that could not be
 * recovered automatically, and audio that has not left this device.
 */
export async function listInterruptedRecordings(
  serverSessions?: IncompleteServerSession[],
  liveIds: Set<string> = new Set(),
): Promise<InterruptedRecording[]> {
  const now = new Date();
  const online = typeof navigator === "undefined" ? true : navigator.onLine;
  let server = serverSessions;
  if (!server) {
    server = online ? await fetchIncompleteServerSessions().catch(() => []) : [];
  }
  const deviceSessions = await indexedDBBackup.getInterruptedSessions().catch(() => [] as StoredSession[]);

  const items: InterruptedRecording[] = [];
  for (const session of server) {
    if (liveIds.has(session.id) || isLive([session.id]) || !isQuiet(session.lastActivityAt, now)) continue;
    const device = deviceSessions.find((d) => serverIdsFor(d).includes(session.id));
    items.push({
      id: session.id,
      deviceSessionId: device?.id ?? null,
      deviceOnly: false,
      title: session.caseName || session.clientName || null,
      startedAt: session.startedAt,
      durationSeconds: Math.max(session.durationSeconds, (device?.chunksStored ?? 0) * CHUNK_SECONDS),
    });
  }

  for (const device of deviceSessions) {
    if (serverIdsFor(device).some((id) => liveIds.has(id))) continue;
    if (serverIdsFor(device).some((id) => items.some((i) => i.id === id))) continue;
    const chunks = await indexedDBBackup.getSessionChunks(device.id).catch(() => []);
    if (chunks.length === 0) continue;
    if (!isQuiet(device.lastActivityAt, now)) continue;
    if (isLive(serverIdsFor(device))) continue;
    items.push({
      id: device.cloudSessionId ?? device.id,
      deviceSessionId: device.id,
      deviceOnly: true,
      title: device.caseName || device.clientName || null,
      startedAt: new Date(device.startedAt).toISOString(),
      durationSeconds: chunks.length * CHUNK_SECONDS,
    });
  }

  return items.sort((a, b) => new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime());
}

/** Recover one recording into a matter, uploading from this device first if needed. */
export async function recoverInterruptedRecording(
  item: InterruptedRecording,
  onProgress?: (percent: number, status: string) => void,
): Promise<RecoveryResult> {
  let serverId: string | null = item.deviceOnly ? null : item.id;

  if (item.deviceSessionId) {
    const device = await indexedDBBackup.getSession(item.deviceSessionId);
    if (device) {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        throw new Error("You're offline. The recording is safe on this device. Reconnect, then recover it.");
      }
      onProgress?.(5, "Uploading from this device…");
      serverId = await uploadDeviceSession(device, (sent, total) => {
        onProgress?.(5 + Math.round((sent / total) * 65), `Uploading part ${sent} of ${total}…`);
      });
    }
  }

  if (!serverId) throw new Error(friendlyRecoveryError("Session not found"));

  onProgress?.(75, "Putting the recording together…");
  const result = await recoverSessionRequest(serverId);
  if (item.deviceSessionId) await indexedDBBackup.clearSession(item.deviceSessionId).catch(() => {});
  onProgress?.(100, "Recovered");
  return result;
}

/** Delete a recording the solicitor does not want, here and on the server. */
export async function discardInterruptedRecording(item: InterruptedRecording): Promise<void> {
  if (item.deviceSessionId) await indexedDBBackup.clearSession(item.deviceSessionId);
  if (!item.deviceOnly || item.id !== item.deviceSessionId) await discardServerSession(item.id);
}
