import { describe, it, expect } from "vitest";
import { createHmac } from "crypto";
import { signHqEvent } from "./hqWebhook";

describe("HQ webhook signature", () => {
  it("signs timestamp.body with HMAC-SHA256 in the format HQ expects", () => {
    const sig = signHqEvent("k".repeat(40), '{"a":1}', 1800000000);
    const mac = createHmac("sha256", "k".repeat(40)).update('1800000000.{"a":1}').digest("hex");
    expect(sig).toBe(`t=1800000000,v1=${mac}`);
  });
});
