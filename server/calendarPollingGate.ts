/** How often the scheduler retries a connection Google/Microsoft has refused. */
export const RECONNECT_PROBE_INTERVAL_MS = 24 * 60 * 60 * 1000;

/**
 * Whether the 5-minute meeting scheduler should read this calendar connection now.
 *
 * A working connection is always read. A connection marked as needing a reconnect is
 * not read every run (it would fail and log the same error all day); instead it is
 * tried once a day, so a connection that recovers on its own (an Outlook licence
 * restored by IT, say) starts working again without the solicitor doing anything.
 * Reconnecting saves fresh tokens, which clears the mark straight away.
 */
export function shouldSchedulerPollConnection(params: {
  needsReconnectSince: Date | string | null | undefined;
  lastProbeAt: number | undefined;
  now: number;
}): boolean {
  const { needsReconnectSince, lastProbeAt, now } = params;
  if (!needsReconnectSince) return true;
  const since = new Date(needsReconnectSince).getTime();
  const lastTry = Math.max(Number.isFinite(since) ? since : 0, lastProbeAt ?? 0);
  return now - lastTry >= RECONNECT_PROBE_INTERVAL_MS;
}
