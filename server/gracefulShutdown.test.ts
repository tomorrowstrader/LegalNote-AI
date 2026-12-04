import { describe, it, expect, vi } from "vitest";
import { installShutdownHandlers } from "./gracefulShutdown";

function setup(closeBehaviour: (cb: (err?: Error) => void) => void) {
  const handlers: Record<string, (...args: any[]) => void> = {};
  const exit = vi.fn();
  const log = vi.fn();
  const server = { close: vi.fn(closeBehaviour), closeIdleConnections: vi.fn() };
  installShutdownHandlers(server, {
    graceMs: 1000,
    exit,
    log,
    onProcess: (event, handler) => {
      handlers[event] = handler;
    },
  });
  return { handlers, exit, log, server };
}

describe("installShutdownHandlers", () => {
  it("waits for in-flight requests on SIGTERM before exiting", () => {
    let finish: (() => void) | undefined;
    const { handlers, exit, server } = setup((cb) => {
      finish = () => cb();
    });
    handlers.SIGTERM();
    expect(server.close).toHaveBeenCalledTimes(1);
    expect(exit).not.toHaveBeenCalled();
    finish!();
    expect(exit).toHaveBeenCalledWith(0);
  });

  it("exits after the grace period if a request never finishes", () => {
    vi.useFakeTimers();
    const { handlers, exit } = setup(() => {});
    handlers.SIGTERM();
    vi.advanceTimersByTime(999);
    expect(exit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(exit).toHaveBeenCalledWith(0);
    vi.useRealTimers();
  });

  it("only shuts down once when signals repeat", () => {
    const { handlers, server } = setup(() => {});
    handlers.SIGTERM();
    handlers.SIGINT();
    expect(server.close).toHaveBeenCalledTimes(1);
  });

  it("logs an unhandled rejection and keeps running", () => {
    const { handlers, exit, log } = setup(() => {});
    handlers.unhandledRejection(new Error("boom"));
    expect(exit).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(expect.stringContaining("Unhandled promise rejection"), expect.stringContaining("boom"));
  });
});
