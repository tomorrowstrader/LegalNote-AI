import { describe, expect, it } from "vitest";
import { isLiveMeetingRequest } from "./rateLimiting";

describe("live meeting calls have their own limit", () => {
  it("covers status checks, consent, flags and stopping the bot", () => {
    expect(isLiveMeetingRequest("GET", "/recall/import/abc")).toBe(true);
    expect(isLiveMeetingRequest("GET", "/recall/bot/bot-1")).toBe(true);
    expect(isLiveMeetingRequest("POST", "/recall/import/abc/moments")).toBe(true);
    expect(isLiveMeetingRequest("DELETE", "/recall/import/abc/moments/m1")).toBe(true);
    expect(isLiveMeetingRequest("POST", "/recall/import/abc/consent-script-started")).toBe(true);
    expect(isLiveMeetingRequest("PATCH", "/recall/import/abc/consent")).toBe(true);
    expect(isLiveMeetingRequest("POST", "/recall/import/abc/consent-decline")).toBe(true);
    expect(isLiveMeetingRequest("POST", "/recall/bot/bot-1/stop")).toBe(true);
    expect(isLiveMeetingRequest("POST", "/recall/bot/bot-1/cancel")).toBe(true);
  });

  it("leaves everything else on the general limit", () => {
    expect(isLiveMeetingRequest("POST", "/recall/import/abc/process")).toBe(false);
    expect(isLiveMeetingRequest("GET", "/recall/import/abc/audio")).toBe(false);
    expect(isLiveMeetingRequest("DELETE", "/recall/import/abc")).toBe(false);
    expect(isLiveMeetingRequest("GET", "/cases")).toBe(false);
  });
});
