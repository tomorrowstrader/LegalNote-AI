import { describe, expect, it } from "vitest";
import { processingSuccessRate } from "./processingSuccessRate";

describe("processingSuccessRate", () => {
  it("ignores cases that never finished processing", () => {
    expect(processingSuccessRate(44, 0)).toBe(100);
  });

  it("counts failures against the rate", () => {
    expect(processingSuccessRate(3, 1)).toBe(75);
  });

  it("is 0 when nothing has finished", () => {
    expect(processingSuccessRate(0, 0)).toBe(0);
  });
});
