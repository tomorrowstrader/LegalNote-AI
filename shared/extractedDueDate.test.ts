import { describe, expect, it } from "vitest";
import { believableDeadline, deadlinePromptLine } from "./extractedDueDate";

describe("believableDeadline", () => {
  const meeting = "2026-12-09";

  it("keeps a deadline on or after the meeting", () => {
    expect(believableDeadline("2026-12-09", meeting)).toBe("2026-12-09");
    expect(believableDeadline("2026-12-18", meeting)).toBe("2026-12-18");
    expect(believableDeadline("2027-03-01", meeting)).toBe("2027-03-01");
  });

  it("drops a deadline before the meeting, such as a year the model guessed wrongly", () => {
    expect(believableDeadline("2025-07-10", meeting)).toBeNull();
    expect(believableDeadline("2026-12-08", meeting)).toBeNull();
  });

  it("drops a deadline more than three years out", () => {
    expect(believableDeadline("2029-12-09", meeting)).toBe("2029-12-09");
    expect(believableDeadline("2029-12-10", meeting)).toBeNull();
  });

  it("drops anything that is not a real calendar date", () => {
    expect(believableDeadline(null, meeting)).toBeNull();
    expect(believableDeadline("", meeting)).toBeNull();
    expect(believableDeadline("next Friday", meeting)).toBeNull();
    expect(believableDeadline("2026-02-30", meeting)).toBeNull();
    expect(believableDeadline("2026-12-18T10:00:00Z", meeting)).toBeNull();
  });

  it("drops everything when the meeting date itself is unusable", () => {
    expect(believableDeadline("2026-12-18", "9 December 2026")).toBeNull();
  });
});

describe("deadlinePromptLine", () => {
  it("names the meeting date", () => {
    expect(deadlinePromptLine("2026-12-09")).toContain("MEETING DATE: 2026-12-09");
  });
});
