import { describe, it, expect, vi } from "vitest";
import { reportCalendarTokenFailure } from "./calendarConnectionHealth";

function fakeStorage(shouldEmailSequence: boolean[]) {
  const seq = [...shouldEmailSequence];
  return {
    markCalendarIntegrationNeedsReconnect: vi.fn(async () => ({ shouldEmail: seq.shift() ?? false })),
    getUser: vi.fn(async () => ({ email: "solicitor@example.test", firstName: "Sam" })),
  } as any;
}

describe("reportCalendarTokenFailure", () => {
  it("marks the connection and emails once when Google refuses the saved sign-in", async () => {
    const storage = fakeStorage([true, false]);
    const sendReconnectEmail = vi.fn(async () => ({ success: true }));

    expect(await reportCalendarTokenFailure(storage, "u1", "google", new Error("invalid_grant"), { sendReconnectEmail })).toBe(true);
    expect(await reportCalendarTokenFailure(storage, "u1", "google", new Error("invalid_grant"), { sendReconnectEmail })).toBe(true);

    expect(storage.markCalendarIntegrationNeedsReconnect).toHaveBeenCalledTimes(2);
    expect(sendReconnectEmail).toHaveBeenCalledTimes(1);
    expect(sendReconnectEmail).toHaveBeenCalledWith({
      to: "solicitor@example.test",
      firstName: "Sam",
      providerName: "Google",
      reason: "expired",
    });
    expect(storage.markCalendarIntegrationNeedsReconnect).toHaveBeenCalledWith("u1", "google", "expired");
  });

  it("reads the reason from Google's response body too", async () => {
    const storage = fakeStorage([false]);
    const err = Object.assign(new Error("Request failed"), {
      response: { data: { error: "invalid_grant", error_description: "Token has been expired or revoked." } },
    });
    expect(await reportCalendarTokenFailure(storage, "u1", "google", err, { sendReconnectEmail: vi.fn() })).toBe(true);
  });

  it("ignores failures a reconnect would not fix", async () => {
    const storage = fakeStorage([true]);
    const sendReconnectEmail = vi.fn();
    expect(
      await reportCalendarTokenFailure(storage, "u1", "google", new Error("Google token refresh timed out after 10s"), { sendReconnectEmail }),
    ).toBe(false);
    expect(storage.markCalendarIntegrationNeedsReconnect).not.toHaveBeenCalled();
    expect(sendReconnectEmail).not.toHaveBeenCalled();
  });

  it("never throws if recording the state fails", async () => {
    const storage = {
      markCalendarIntegrationNeedsReconnect: vi.fn(async () => {
        throw new Error("db down");
      }),
      getUser: vi.fn(),
    } as any;
    await expect(
      reportCalendarTokenFailure(storage, "u1", "outlook", new Error("AADSTS700082: expired"), { sendReconnectEmail: vi.fn() }),
    ).resolves.toBe(true);
  });
});

describe("reportCalendarTokenFailure for a disabled Microsoft tenant", () => {
  it("records Outlook as switched off and says so in the email", async () => {
    const storage = fakeStorage([true]);
    const sendReconnectEmail = vi.fn(async () => ({ success: true }));
    const err = new Error(
      "Microsoft token refresh failed: AADSTS500014: The service principal for resource 'https://outlook.office365.com/' is disabled.",
    );
    expect(await reportCalendarTokenFailure(storage, "u1", "outlook", err, { sendReconnectEmail })).toBe(true);
    expect(storage.markCalendarIntegrationNeedsReconnect).toHaveBeenCalledWith("u1", "outlook", "outlook_unavailable");
    expect(sendReconnectEmail).toHaveBeenCalledWith(expect.objectContaining({ providerName: "Outlook", reason: "outlook_unavailable" }));
  });
});

describe("reportCalendarTokenFailure from a Graph call", () => {
  it("flags Outlook as switched off when the refusal arrives as the scheduler's raw text", async () => {
    const storage = fakeStorage([false]);
    const raw =
      "AADSTS500014: The service principal for resource 'https://outlook.office365.com/' is disabled. This indicate that a subscription within the tenant has lapsed \"\"";
    expect(await reportCalendarTokenFailure(storage, "u1", "outlook", raw, { sendReconnectEmail: vi.fn() })).toBe(true);
    expect(storage.markCalendarIntegrationNeedsReconnect).toHaveBeenCalledWith("u1", "outlook", "outlook_unavailable");
  });
});
