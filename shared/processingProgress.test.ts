import { describe, expect, it } from "vitest";
import { creepingPercent } from "./processingProgress";

describe("creepingPercent", () => {
  it("starts each step at the start of its band", () => {
    expect(creepingPercent(0, 3, 0)).toBe(0);
    expect(creepingPercent(1, 3, 0)).toBe(33);
  });

  it("keeps rising during a long step but stays inside its band", () => {
    const a = creepingPercent(1, 3, 10_000);
    const b = creepingPercent(1, 3, 60_000);
    const c = creepingPercent(1, 3, 600_000);
    expect(a).toBeGreaterThan(33);
    expect(b).toBeGreaterThan(a);
    expect(c).toBeLessThan(67);
  });

  it("never goes backwards when the next step starts", () => {
    expect(creepingPercent(2, 3, 0)).toBeGreaterThanOrEqual(creepingPercent(1, 3, 10_000_000));
  });

  it("is 100 once every step is done and never 100 before", () => {
    expect(creepingPercent(3, 3, 0)).toBe(100);
    expect(creepingPercent(2, 3, 10_000_000)).toBeLessThan(100);
  });
});
