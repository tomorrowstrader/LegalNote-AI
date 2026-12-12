import { describe, expect, it } from "vitest";
import { formatNumberedTranscript, resolveObligationSource, sourceStartMs } from "./obligationSource";

const lines = [
  { text: "Thanks for coming in today.", start: 0 },
  { text: "I'll send you the client care letter by Friday.", start: 4_000 },
  { text: "Okay, great.", start: 9_000 },
  { text: "Could you bring your birth reflections next time?", start: 12_500 },
];

describe("formatNumberedTranscript", () => {
  it("numbers each line from zero", () => {
    expect(formatNumberedTranscript([{ speaker: "A", text: "Hi" }, { speaker: "B", text: "Hello" }])).toBe(
      "[#0] [Speaker A]: Hi\n\n[#1] [Speaker B]: Hello",
    );
  });
});

describe("resolveObligationSource", () => {
  it("keeps the named line when the quote is in it", () => {
    expect(resolveObligationSource(lines, 1, "send you the client care letter")).toBe(1);
  });

  it("ignores case, punctuation and curly quotes", () => {
    expect(resolveObligationSource(lines, 1, "I’ll SEND you the client-care letter")).toBe(1);
  });

  it("moves to a nearby line when the model miscounts", () => {
    expect(resolveObligationSource(lines, 1, "bring your birth reflections")).toBe(3);
  });

  it("gives no source when the quote is not near the named line", () => {
    const many = [...lines, ...Array.from({ length: 10 }, (_, i) => ({ text: `filler ${i}`, start: 20_000 + i }))];
    expect(resolveObligationSource(many, 10, "send you the client care letter")).toBeNull();
  });

  it("gives no source for a made-up quote", () => {
    expect(resolveObligationSource(lines, 1, "we will issue proceedings tomorrow")).toBeNull();
  });

  it("gives no source for a quote too short to prove anything", () => {
    expect(resolveObligationSource(lines, 2, "okay great")).toBeNull();
  });

  it("gives no source for a missing or out of range line", () => {
    expect(resolveObligationSource(lines, undefined, "send you the client care letter")).toBeNull();
    expect(resolveObligationSource(lines, 99, "send you the client care letter")).toBeNull();
    expect(resolveObligationSource(lines, 1.5, "send you the client care letter")).toBeNull();
    expect(resolveObligationSource(lines, 1, undefined)).toBeNull();
  });
});

describe("sourceStartMs", () => {
  it("gives the line's start", () => {
    expect(sourceStartMs(lines, 3)).toBe(12_500);
  });
  it("gives null without a usable line", () => {
    expect(sourceStartMs(lines, null)).toBeNull();
    expect(sourceStartMs(lines, 9)).toBeNull();
    expect(sourceStartMs(undefined, 0)).toBeNull();
  });
});
