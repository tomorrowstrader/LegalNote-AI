/**
 * Rules for interrupted recordings: which ones are worth showing, which can be
 * cleared away quietly, and when a copy on the device may be uploaded.
 *
 * A recording session is created the moment record is pressed, before any audio
 * exists. Audio arrives in pieces every few seconds. A session that never got a
 * piece holds nothing to recover, so it is never shown.
 */

/** No piece for this long means nobody is recording into the session any more. */
export const RECOVERY_QUIET_MS = 2 * 60 * 1000;

/** A live recorder writes a heartbeat at least this often, even while paused. */
export const LIVE_HEARTBEAT_STALE_MS = 60 * 1000;

/** An empty copy on the device is removed once it has been quiet this long. */
export const EMPTY_DEVICE_SESSION_CLEAR_MS = 30 * 60 * 1000;

/**
 * An empty session on the server is closed after this long. Not sooner: another
 * device may still hold its audio and upload it when it next comes online.
 */
export const EMPTY_SERVER_SESSION_CANCEL_MS = 7 * 24 * 60 * 60 * 1000;

export function isQuiet(lastActivityAt: Date | string, now: Date): boolean {
  return now.getTime() - new Date(lastActivityAt).getTime() >= RECOVERY_QUIET_MS;
}

/** Only sessions holding audio are listed for recovery. */
export function serverSessionHasAudio(session: { chunksReceived: number }): boolean {
  return session.chunksReceived > 0;
}

export function shouldCancelEmptyServerSession(
  session: { chunksReceived: number; lastActivityAt: Date | string },
  now: Date,
): boolean {
  if (session.chunksReceived > 0) return false;
  return now.getTime() - new Date(session.lastActivityAt).getTime() >= EMPTY_SERVER_SESSION_CANCEL_MS;
}

export type DeviceSessionAction =
  /** Still being recorded, here or in another tab: leave it alone. */
  | "leave-live"
  /** No audio at all and long quiet: remove it. */
  | "clear-empty"
  /** No audio yet, but not long quiet: wait. */
  | "wait"
  /** Audio, but the device is offline: keep it and say so. */
  | "keep-offline"
  /** Audio, online, and quiet: upload it. */
  | "upload";

export function deviceSessionAction(input: {
  chunkCount: number;
  lastActivityAt: Date | string;
  heartbeatAt: number | null;
  online: boolean;
  now: Date;
}): DeviceSessionAction {
  const nowMs = input.now.getTime();
  if (input.heartbeatAt != null && nowMs - input.heartbeatAt < LIVE_HEARTBEAT_STALE_MS) {
    return "leave-live";
  }
  const quietFor = nowMs - new Date(input.lastActivityAt).getTime();
  if (input.chunkCount === 0) {
    return quietFor >= EMPTY_DEVICE_SESSION_CLEAR_MS ? "clear-empty" : "wait";
  }
  if (quietFor < RECOVERY_QUIET_MS) return "leave-live";
  return input.online ? "upload" : "keep-offline";
}

/**
 * The server holds every piece the device holds, with no gaps, so the copy on
 * the device can go.
 */
export function serverHoldsAllDeviceChunks(
  deviceChunkNumbers: number[],
  server: { recoverable: boolean; chunkCount: number; missingIndices: number[] } | null,
): boolean {
  if (!server || !server.recoverable) return false;
  if (deviceChunkNumbers.length === 0) return true;
  const highest = Math.max(...deviceChunkNumbers);
  return server.chunkCount >= highest + 1 && server.missingIndices.length === 0;
}
