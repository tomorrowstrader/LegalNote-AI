import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./recallService", () => ({ recallService: { setBotTile: vi.fn() } }));

import { showConsentConfirmedTile } from "./botTile";

afterEach(() => {
  vi.useRealTimers();
});

describe("showConsentConfirmedTile", () => {
  it("shows Consent confirmed, then Recording for notes after the pause", async () => {
    vi.useFakeTimers();
    const setBotTile = vi.fn().mockResolvedValue(undefined);
    await showConsentConfirmedTile("bot_1", 10_000, { setBotTile });
    expect(setBotTile).toHaveBeenCalledWith("bot_1", "consent_confirmed");
    expect(setBotTile).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(setBotTile).toHaveBeenLastCalledWith("bot_1", "recording_for_notes");
    expect(setBotTile).toHaveBeenCalledTimes(2);
  });

  it("never throws when Recall refuses the picture", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const setBotTile = vi.fn().mockRejectedValue(new Error("Recall API error: 500"));
    await expect(showConsentConfirmedTile("bot_1", 10_000, { setBotTile })).resolves.toBeUndefined();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(setBotTile).toHaveBeenCalledTimes(2);
  });
});
