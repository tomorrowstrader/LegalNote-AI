import type { NextFunction, Request, Response } from "express";

/**
 * Cloudflare, in front of legalnote.ai, replaces any 502 or 504 the app sends with
 * its own "Bad gateway" page, so the app's JSON message never reaches the solicitor.
 * API answers that would be 502 (an outside service such as a calendar or Recall
 * failed) are sent as 424 instead, which passes through with the message intact.
 */
export function proxySafeStatus(_req: Request, res: Response, next: NextFunction): void {
  const original = res.status.bind(res);
  res.status = ((code: number) => original(code === 502 || code === 504 ? 424 : code)) as Response["status"];
  next();
}
