import { describe, it, expect } from "vitest";
import { RECONNECT_PROBE_INTERVAL_MS, shouldSchedulerPollConnection } from "./calendarPollingGate";

const HOUR = 60 * 60 * 1000;
const now = Date.parse("2026-12-05T12:00:00Z");

describe("shouldSchedulerPollConnection", () => {
  it("always polls a working connection", () => {
    expect(shouldSchedulerPollConnection({ needsReconnectSince: null, lastProbeAt: now, now })).toBe(true);
    expect(shouldSchedulerPollConnection({ needsReconnectSince: undefined, lastProbeAt: undefined, now })).toBe(true);
  });

  it("stops polling a refused connection on every 5-minute run", () => {
    const since = new Date(now - 5 * 60 * 1000);
    expect(shouldSchedulerPollConnection({ needsReconnectSince: since, lastProbeAt: undefined, now })).toBe(false);
    expect(shouldSchedulerPollConnection({ needsReconnectSince: new Date(now - 23 * HOUR), lastProbeAt: undefined, now })).toBe(false);
  });

  it("retries a refused connection once a day", () => {
    const since = new Date(now - RECONNECT_PROBE_INTERVAL_MS);
    expect(shouldSchedulerPollConnection({ needsReconnectSince: since, lastProbeAt: undefined, now })).toBe(true);
    // Just retried: wait another day.
    expect(shouldSchedulerPollConnection({ needsReconnectSince: since, lastProbeAt: now - HOUR, now })).toBe(false);
    expect(shouldSchedulerPollConnection({ needsReconnectSince: since, lastProbeAt: now - 25 * HOUR, now })).toBe(true);
  });

  it("accepts the timestamp as a string from JSON", () => {
    expect(shouldSchedulerPollConnection({ needsReconnectSince: new Date(now - HOUR).toISOString(), lastProbeAt: undefined, now })).toBe(false);
  });
});
