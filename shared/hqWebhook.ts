import { createHmac } from "crypto";

/** Same scheme HQ verifies: HMAC-SHA256 over `${unixSeconds}.${rawBody}`. */
export function signHqEvent(secret: string, rawBody: string, unixSeconds: number): string {
  const mac = createHmac("sha256", secret).update(`${unixSeconds}.${rawBody}`).digest("hex");
  return `t=${unixSeconds},v1=${mac}`;
}

export type HqEvent =
  | {
      id: string;
      type: "booking.created";
      occurredAt: string;
      data: { name: string; email: string; firm?: string | null; startsAt: string; source?: string | null; intakeAnswer?: string | null };
    }
  | {
      id: string;
      type: "demo.lead";
      occurredAt: string;
      data: { name?: string | null; email: string; firm?: string | null; practiceArea?: string | null };
    };
