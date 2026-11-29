import crypto from "crypto";
import { signHqEvent, type HqEvent } from "@shared/hqWebhook";

/**
 * Sends a signed event to LegalNote HQ (bookings and demo sign-ups only; never client or matter data).
 * Off unless HQ_WEBHOOK_URL and HQ_WEBHOOK_SECRET are set. Never throws: a failure is logged and
 * retried twice, and never blocks the visitor's booking.
 */
type Payload = HqEvent extends infer E ? (E extends { data: infer D; type: infer T } ? { type: T; data: D } : never) : never;

export function notifyHq(event: Payload): void {
  const url = process.env.HQ_WEBHOOK_URL;
  const secret = process.env.HQ_WEBHOOK_SECRET;
  if (!url || !secret || secret.length < 32) return;
  const full = { id: `evt_${crypto.randomUUID()}`, occurredAt: new Date().toISOString(), ...event } as HqEvent;
  const raw = JSON.stringify(full);
  void send(url, secret, raw, full.type);
}

async function send(url: string, secret: string, raw: string, type: string) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", "x-legalnote-signature": signHqEvent(secret, raw, Math.floor(Date.now() / 1000)) },
        body: raw,
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) return;
      if (res.status >= 400 && res.status < 500) {
        console.warn(`[HQ_WEBHOOK] ${type} refused by HQ (${res.status})`);
        return;
      }
      console.warn(`[HQ_WEBHOOK] ${type} attempt ${attempt} failed (${res.status})`);
    } catch (err) {
      console.warn(`[HQ_WEBHOOK] ${type} attempt ${attempt} error:`, err instanceof Error ? err.message : err);
    }
    await new Promise((r) => setTimeout(r, attempt * 2000));
  }
}
