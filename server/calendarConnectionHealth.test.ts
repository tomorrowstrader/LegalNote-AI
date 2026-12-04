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
    });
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
