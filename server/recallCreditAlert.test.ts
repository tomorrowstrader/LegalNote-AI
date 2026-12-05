import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./email", () => ({ sendRecallOutOfCreditAlertEmail: vi.fn(async () => ({ success: true })) }));

import { alertRecallOutOfCredit, isRecallOutOfCredit, resetRecallCreditAlert } from "./recallCreditAlert";
import { recallRefusalMessage } from "@shared/botSendGuard";

describe("Recall out of credit", () => {
  beforeEach(() => resetRecallCreditAlert());

  it("is recognised from the 402 refusal", () => {
    const err = Object.assign(new Error("Insufficient credit balance to add a bot."), { status: 402 });
    expect(isRecallOutOfCredit(err)).toBe(true);
    expect(isRecallOutOfCredit(new Error("meeting_url: invalid"))).toBe(false);
  });

  it("alerts support at most once an hour", async () => {
    expect(await alertRecallOutOfCredit(1_000)).toBe(true);
    expect(await alertRecallOutOfCredit(1_000 + 30 * 60_000)).toBe(false);
    expect(await alertRecallOutOfCredit(1_000 + 61 * 60_000)).toBe(true);
  });

  it("tells the solicitor plainly, without blaming the link", () => {
    const msg = recallRefusalMessage("Insufficient credit balance to add a bot.");
    expect(msg).toMatch(/meeting service account/);
    expect(msg).not.toMatch(/link|URL/);
  });
});
