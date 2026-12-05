import { describe, expect, it } from "vitest";
import { proxySafeStatus } from "./proxySafeStatus";

function run(code: number): number {
  let sent = 0;
  const res: any = { status: (c: number) => { sent = c; return res; } };
  proxySafeStatus({} as any, res, () => {});
  res.status(code);
  return sent;
}

describe("API errors survive the proxy", () => {
  it("sends 424 instead of 502 or 504, so the message isn't replaced", () => {
    expect(run(502)).toBe(424);
    expect(run(504)).toBe(424);
  });
  it("leaves other statuses alone", () => {
    expect(run(200)).toBe(200);
    expect(run(409)).toBe(409);
    expect(run(500)).toBe(500);
  });
});
