import { describe, expect, it } from "vitest";
import { initialBotTileState, shouldShowConsentConfirmedTile } from "./botTile";

describe("initialBotTileState", () => {
  it("asks for consent when it will be taken in the meeting", () => {
    expect(initialBotTileState({ consentMode: "in_meeting", consentConfirmed: false })).toBe("awaiting_consent");
  });

  it("goes straight to recording on a rejoin where consent carried over", () => {
    expect(initialBotTileState({ consentMode: "in_meeting", consentConfirmed: true })).toBe("recording_for_notes");
  });

  it("goes straight to recording when consent was confirmed before the meeting", () => {
    expect(initialBotTileState({ consentMode: "pre_confirmed", consentConfirmed: false })).toBe("recording_for_notes");
    expect(initialBotTileState({ consentMode: null, consentConfirmed: false })).toBe("recording_for_notes");
  });
});

describe("shouldShowConsentConfirmedTile", () => {
  const live = { status: "live", recallBotId: "bot_1", consentConfirmed: false };

  it("changes the tile when a live bot gets consent for the first time", () => {
    expect(shouldShowConsentConfirmedTile(live)).toBe(true);
  });

  it("leaves it alone when consent was already confirmed", () => {
    expect(shouldShowConsentConfirmedTile({ ...live, consentConfirmed: true })).toBe(false);
  });

  it("leaves it alone after the meeting or without a bot", () => {
    expect(shouldShowConsentConfirmedTile({ ...live, status: "transcribing" })).toBe(false);
    expect(shouldShowConsentConfirmedTile({ ...live, recallBotId: null })).toBe(false);
  });
});
