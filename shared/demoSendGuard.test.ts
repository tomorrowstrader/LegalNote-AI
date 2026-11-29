import { describe, it, expect } from "vitest";
import { cleanDemoName, isPlausibleEmail, normaliseUkMobile, demoLinkFor, DailyLimiter } from "./demoSendGuard";

describe("demo send guard", () => {
  it("drops names that carry links or markup", () => {
    expect(cleanDemoName("Sarah Jones", "A colleague")).toBe("Sarah Jones");
    expect(cleanDemoName("Click https://evil.example", "A colleague")).toBe("A colleague");
    expect(cleanDemoName("visit evil.com now", "A colleague")).toBe("A colleague");
    expect(cleanDemoName("x".repeat(200), "A")).toHaveLength(60);
    expect(cleanDemoName("Line1\nLine2", "A")).toBe("Line1 Line2");
    expect(cleanDemoName(undefined, "A colleague")).toBe("A colleague");
  });
  it("accepts plausible emails only", () => {
    expect(isPlausibleEmail("a@firm.co.uk")).toBe(true);
    expect(isPlausibleEmail("not an email")).toBe(false);
    expect(isPlausibleEmail("<a@b.com>")).toBe(false);
  });
  it("accepts UK mobiles only", () => {
    expect(normaliseUkMobile("07700 900123")).toBe("+447700900123");
    expect(normaliseUkMobile("+44 7700 900123")).toBe("+447700900123");
    expect(normaliseUkMobile("+1 415 555 0100")).toBeNull();
    expect(normaliseUkMobile("020 7946 0000")).toBeNull();
  });
  it("always links to our own demo", () => {
    expect(demoLinkFor("https://legalnote.ai/")).toBe("https://legalnote.ai/demo");
    expect(demoLinkFor("https://legalnote.ai", "family-law")).toBe("https://legalnote.ai/demo/family-law");
    expect(demoLinkFor("https://legalnote.ai", "../../evil")).toBe("https://legalnote.ai/demo");
  });
  it("caps sends per key per day and resets the next day", () => {
    let now = new Date("2026-11-29T10:00:00Z");
    const l = new DailyLimiter(() => now);
    expect(l.takeAll([["r:a", 2], ["ip:1", 5]])).toBe(true);
    expect(l.takeAll([["r:a", 2], ["ip:1", 5]])).toBe(true);
    expect(l.takeAll([["r:a", 2], ["ip:1", 5]])).toBe(false);
    expect(l.take("ip:1", 5)).toBe(true);
    now = new Date("2026-11-30T00:01:00Z");
    expect(l.takeAll([["r:a", 2], ["ip:1", 5]])).toBe(true);
  });
});
