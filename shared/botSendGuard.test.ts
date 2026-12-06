import { describe, expect, it } from "vitest";
import { activeBotRefusalMessage, isBotStillActive, isSameMeetingLink, meetingLinkKey } from "./botSendGuard";

describe("isBotStillActive", () => {
  const now = Date.parse("2026-12-04T10:00:00Z");

  it("counts a bot joining, waiting or in the call", () => {
    for (const botStatus of ["ready", "joining", "joining_call", "in_waiting_room", "in_call_not_recording", "in_call_recording"]) {
      expect(isBotStillActive({ status: "live", botStatus }, now)).toBe(true);
    }
  });

  it("does not count a bot that has left or a finished recording", () => {
    expect(isBotStillActive({ status: "live", botStatus: "call_ended" }, now)).toBe(false);
    expect(isBotStillActive({ status: "live", botStatus: "done" }, now)).toBe(false);
    expect(isBotStillActive({ status: "live", botStatus: "fatal" }, now)).toBe(false);
    expect(isBotStillActive({ status: "transcribing", botStatus: "in_call_recording" }, now)).toBe(false);
    expect(isBotStillActive({ status: "failed", botStatus: "joining" }, now)).toBe(false);
  });

  it("treats a just-sent bot with no status yet as on its way in", () => {
    expect(isBotStillActive({ status: "live", botStatus: null, createdAt: new Date(now - 60_000) }, now)).toBe(true);
    expect(isBotStillActive({ status: "live", botStatus: null, createdAt: new Date(now - 2 * 3600_000) }, now)).toBe(false);
  });
});

describe("isSameMeetingLink", () => {
  it("matches a Meet link with Google's extra parameters", () => {
    expect(
      isSameMeetingLink("https://meet.google.com/ekj-zjkj-tzd?pli=1&authuser=1", "https://meet.google.com/ekj-zjkj-tzd"),
    ).toBe(true);
  });

  it("matches Zoom links that differ only in host case or password", () => {
    expect(isSameMeetingLink("https://US02WEB.zoom.us/j/123456?pwd=abc", "https://us02web.zoom.us/j/123456")).toBe(true);
  });

  it("does not match different meetings", () => {
    expect(isSameMeetingLink("https://meet.google.com/aaa-bbbb-ccc", "https://meet.google.com/ddd-eeee-fff")).toBe(false);
    expect(isSameMeetingLink(null, "https://meet.google.com/aaa-bbbb-ccc")).toBe(false);
  });

  it("keeps the path", () => {
    expect(meetingLinkKey("https://www.Zoom.us/j/99/")).toBe("zoom.us/j/99");
  });
});

describe("activeBotRefusalMessage", () => {
  it("tells the solicitor to admit a waiting bot", () => {
    expect(activeBotRefusalMessage({ botStatus: "in_waiting_room" })).toMatch(/waiting to be admitted/);
    expect(activeBotRefusalMessage({ botStatus: "in_call_recording" })).toMatch(/already in this meeting/);
  });
});

import { recallRefusalMessage } from "./botSendGuard";

describe("recallRefusalMessage", () => {
  it("explains a bad link and a busy service plainly", () => {
    expect(recallRefusalMessage("meeting_url: Enter a valid URL.")).toMatch(/can't join that link/);
    expect(recallRefusalMessage("Recall API error: 429")).toMatch(/busy/);
  });
  it("keeps the reason short for anything else", () => {
    const msg = recallRefusalMessage("x".repeat(400));
    expect(msg.length).toBeLessThan(260);
    expect(msg).toMatch(/^LegalNote couldn't be sent to this meeting/);
  });
});

describe("support email for insufficient credit", () => {
  it("recognises the credit message and never names the meeting service", async () => {
    const { recallRefusalMessage, isServiceCreditMessage } = await import("./botSendGuard");
    const msg = recallRefusalMessage("Recall API error: 402 Insufficient credit balance to add a bot");
    expect(isServiceCreditMessage(msg)).toBe(true);
    expect(msg).not.toMatch(/recall|bot/i);
  });
  it("writes a ready email to support with the meeting name", async () => {
    const { supportEmailLink } = await import("./botSendGuard");
    const link = supportEmailLink("Dec 6th Test Meeting 1");
    expect(link.startsWith("mailto:support@legalnote.ai?subject=")).toBe(true);
    expect(decodeURIComponent(link)).toContain('my meeting "Dec 6th Test Meeting 1"');
  });
});
