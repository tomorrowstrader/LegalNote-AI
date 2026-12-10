import { describe, expect, it } from "vitest";
import { botStillInMeeting, needsRecoveryPrompt } from "./videoBotRecovery";
import { USER_CANCELLED_LIVE_BOT_MESSAGE, messageForAbandonedSubCode } from "./liveBotLifecycle";

describe("video call recovery prompt", () => {
  it("leaves out a call LegalNote is still in", () => {
    const imp = { status: "live", botStatus: "in_call_recording" };
    expect(botStillInMeeting(imp)).toBe(true);
    expect(needsRecoveryPrompt(imp)).toBe(false);
  });

  it("keeps a call that ended but was not processed", () => {
    expect(needsRecoveryPrompt({ status: "live", botStatus: "call_ended" })).toBe(true);
    expect(needsRecoveryPrompt({ status: "pending" })).toBe(true);
  });

  it("leaves out failures where nothing was recorded", () => {
    expect(needsRecoveryPrompt({ status: "failed", errorMessage: USER_CANCELLED_LIVE_BOT_MESSAGE })).toBe(false);
    expect(
      needsRecoveryPrompt({ status: "failed", errorMessage: messageForAbandonedSubCode("timeout_exceeded_waiting_room") }),
    ).toBe(false);
  });

  it("keeps failures that may still have a recording", () => {
    expect(needsRecoveryPrompt({ status: "failed", errorMessage: "Transcription service error" })).toBe(true);
  });
});
