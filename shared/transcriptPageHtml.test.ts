import { describe, expect, it } from "vitest";
import { redactedTurnText, transcriptPageHtml } from "./transcriptPageHtml";

const u = (speaker: string, text: string, start: number, end: number) => ({ speaker, text, start, end });

describe("transcriptPageHtml", () => {
  it("writes each turn as speaker, time, then the words", () => {
    const html = transcriptPageHtml([u("A", "Hello there", 0, 1000), u("B", "Hi", 125000, 126000)], [], { showTimes: true });
    expect(html).toBe("<p><strong>Speaker A</strong>&nbsp;&nbsp;00:00</p><p>Hello there</p><p><strong>Speaker B</strong>&nbsp;&nbsp;02:05</p><p>Hi</p>");
  });
  it("leaves times out when asked", () => {
    expect(transcriptPageHtml([u("A", "Hi", 0, 1)], [], { showTimes: false })).toBe("<p><strong>Speaker A</strong></p><p>Hi</p>");
  });
  it("escapes what was said", () => {
    expect(transcriptPageHtml([u("A", "<b>x</b> & y", 0, 1)], [], { showTimes: false })).toContain("&lt;b&gt;x&lt;/b&gt; &amp; y");
  });
  it("never shows redacted words", () => {
    const turn = u("A", "My account is 12345 today", 0, 1);
    expect(redactedTurnText(turn, [{ start: 0, end: 1 }])).toBe("[REDACTED]");
    expect(redactedTurnText(turn, [{ start: 0, end: 1, textStart: 14, textEnd: 19 }])).toBe("My account is [REDACTED] today");
    expect(transcriptPageHtml([turn], [{ start: 0, end: 1, textStart: 14, textEnd: 19 }], { showTimes: false })).not.toContain("12345");
  });
});
