import { describe, expect, it } from "vitest";
import {
  deviceSessionAction,
  isQuiet,
  serverHoldsAllDeviceChunks,
  serverSessionHasAudio,
  shouldCancelEmptyServerSession,
} from "./recordingRecovery";

const now = new Date("2026-12-08T12:00:00Z");
const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000);

describe("serverSessionHasAudio", () => {
  it("hides sessions that never received audio", () => {
    expect(serverSessionHasAudio({ chunksReceived: 0 })).toBe(false);
    expect(serverSessionHasAudio({ chunksReceived: 1 })).toBe(true);
  });
});

describe("shouldCancelEmptyServerSession", () => {
  it("closes empty sessions only after seven days", () => {
    expect(shouldCancelEmptyServerSession({ chunksReceived: 0, lastActivityAt: minutesAgo(60 * 24) }, now)).toBe(false);
    expect(shouldCancelEmptyServerSession({ chunksReceived: 0, lastActivityAt: minutesAgo(60 * 24 * 7) }, now)).toBe(true);
  });

  it("never closes a session that holds audio", () => {
    expect(shouldCancelEmptyServerSession({ chunksReceived: 3, lastActivityAt: minutesAgo(60 * 24 * 30) }, now)).toBe(false);
  });
});

describe("isQuiet", () => {
  it("treats a session as quiet after two minutes without audio", () => {
    expect(isQuiet(minutesAgo(1), now)).toBe(false);
    expect(isQuiet(minutesAgo(2), now)).toBe(true);
  });
});

describe("deviceSessionAction", () => {
  const base = { chunkCount: 5, lastActivityAt: minutesAgo(10), heartbeatAt: null, online: true, now };

  it("leaves a recording alone while a recorder is still beating", () => {
    expect(deviceSessionAction({ ...base, heartbeatAt: now.getTime() - 20_000 })).toBe("leave-live");
  });

  it("ignores an old heartbeat", () => {
    expect(deviceSessionAction({ ...base, heartbeatAt: now.getTime() - 5 * 60_000 })).toBe("upload");
  });

  it("leaves a recording that had audio in the last two minutes", () => {
    expect(deviceSessionAction({ ...base, lastActivityAt: minutesAgo(1) })).toBe("leave-live");
  });

  it("keeps audio on the device while offline", () => {
    expect(deviceSessionAction({ ...base, online: false })).toBe("keep-offline");
  });

  it("clears an empty copy only after thirty minutes", () => {
    expect(deviceSessionAction({ ...base, chunkCount: 0, lastActivityAt: minutesAgo(5) })).toBe("wait");
    expect(deviceSessionAction({ ...base, chunkCount: 0, lastActivityAt: minutesAgo(30) })).toBe("clear-empty");
  });
});

describe("serverHoldsAllDeviceChunks", () => {
  it("is true only when the server has every piece with no gaps", () => {
    expect(serverHoldsAllDeviceChunks([0, 1, 2], { recoverable: true, chunkCount: 3, missingIndices: [] })).toBe(true);
    expect(serverHoldsAllDeviceChunks([0, 1, 2], { recoverable: true, chunkCount: 2, missingIndices: [] })).toBe(false);
    expect(serverHoldsAllDeviceChunks([0, 1, 2], { recoverable: false, chunkCount: 2, missingIndices: [1] })).toBe(false);
    expect(serverHoldsAllDeviceChunks([0, 1], null)).toBe(false);
  });
});
