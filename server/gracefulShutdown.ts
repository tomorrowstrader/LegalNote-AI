/**
 * Keep in-flight requests alive through a deploy, and keep one stray promise
 * from taking the whole app down.
 *
 * Without this, Railway's SIGTERM ended the process at once. A request that was
 * still running (for example, scheduling a Google Meet, which makes several
 * Google calls) was cut off and the browser got a proxy 502 instead of an answer,
 * even though the meeting could already be on the calendar.
 */

interface ClosableServer {
  close(callback?: (err?: Error) => void): unknown;
  closeIdleConnections?: () => void;
}

interface ShutdownOptions {
  /** Longest wait for in-flight requests before exiting anyway. */
  graceMs?: number;
  exit?: (code: number) => void;
  log?: (message: string, detail?: unknown) => void;
  onProcess?: (event: string, handler: (...args: any[]) => void) => void;
}

export function installShutdownHandlers(server: ClosableServer, options: ShutdownOptions = {}) {
  const graceMs = options.graceMs ?? 25_000;
  const exit = options.exit ?? ((code: number) => process.exit(code));
  const log = options.log ?? ((message: string, detail?: unknown) => console.error(message, detail ?? ""));
  const on = options.onProcess ?? ((event: string, handler: (...args: any[]) => void) => {
    process.on(event as NodeJS.Signals, handler);
  });

  let shuttingDown = false;

  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    log(`[SHUTDOWN] ${signal} received. Finishing in-flight requests before exit.`);

    const timer = setTimeout(() => {
      log(`[SHUTDOWN] In-flight requests still open after ${Math.round(graceMs / 1000)}s. Exiting.`);
      exit(0);
    }, graceMs);
    timer.unref?.();

    // Stop accepting new connections; the callback runs once open requests finish.
    server.close((err) => {
      clearTimeout(timer);
      if (err) log("[SHUTDOWN] Error while closing the server:", err.message);
      exit(0);
    });
    server.closeIdleConnections?.();
  };

  on("SIGTERM", () => shutdown("SIGTERM"));
  on("SIGINT", () => shutdown("SIGINT"));

  // Node's default is to crash on an unhandled rejection, which drops every
  // open request with a 502. Log it and keep serving instead.
  on("unhandledRejection", (reason: unknown) => {
    log(
      "[PROCESS] Unhandled promise rejection (kept running):",
      reason instanceof Error ? reason.stack || reason.message : reason,
    );
  });

  return { shutdown };
}
