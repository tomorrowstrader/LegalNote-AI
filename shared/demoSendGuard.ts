/**
 * Guards for the public demo endpoints, which send real email and SMS without sign-in.
 * Pure functions plus a small in-memory daily counter, so they can be unit-tested.
 */

const URL_LIKE = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|co|uk|net|org|io|ai|ly|me|app|xyz|info|biz)\b)/i;

/** Short display name for a demo email or SMS. Drops anything that looks like a link. */
export function cleanDemoName(value: unknown, fallback: string, max = 60): string {
  if (typeof value !== "string") return fallback;
  const oneLine = value.replace(/[\r\n\t<>]/g, " ").replace(/\s+/g, " ").trim();
  if (!oneLine || URL_LIKE.test(oneLine)) return fallback;
  return oneLine.slice(0, max);
}

const EMAIL = /^[^\s@<>"']{1,64}@[^\s@<>"']{1,190}\.[a-z]{2,24}$/i;
export function isPlausibleEmail(value: unknown): value is string {
  return typeof value === "string" && value.length <= 254 && EMAIL.test(value.trim());
}

/** UK mobile numbers only (07..., +447..., 447...). Returns E.164 or null. */
export function normaliseUkMobile(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const digits = value.replace(/[\s()-]/g, "");
  let m = digits.match(/^\+447(\d{9})$/) || digits.match(/^447(\d{9})$/) || digits.match(/^07(\d{9})$/);
  return m ? `+447${m[1]}` : null;
}

/** The link in a demo email always points at our own demo, never a caller-chosen site. */
export function demoLinkFor(baseUrl: string, practiceArea?: unknown): string {
  const base = baseUrl.replace(/\/$/, "");
  const area = typeof practiceArea === "string" && /^[a-z0-9-]{1,40}$/.test(practiceArea) ? practiceArea : "";
  return area ? `${base}/demo/${area}` : `${base}/demo`;
}

/** Counts sends per key per UTC day. Resets when the day changes. */
export class DailyLimiter {
  private day = "";
  private counts = new Map<string, number>();
  constructor(private now: () => Date = () => new Date()) {}
  private roll() {
    const d = this.now().toISOString().slice(0, 10);
    if (d !== this.day) { this.day = d; this.counts.clear(); }
  }
  /** True if allowed (and records it); false if the key has reached its limit today. */
  take(key: string, limit: number): boolean {
    this.roll();
    const n = this.counts.get(key) ?? 0;
    if (n >= limit) return false;
    this.counts.set(key, n + 1);
    return true;
  }
  /** Allowed only if every key is under its limit; records against all of them. */
  takeAll(entries: Array<[string, number]>): boolean {
    this.roll();
    if (entries.some(([k, l]) => (this.counts.get(k) ?? 0) >= l)) return false;
    for (const [k] of entries) this.counts.set(k, (this.counts.get(k) ?? 0) + 1);
    return true;
  }
}

export const DEMO_LIMITS = {
  emailPerRecipient: 2,
  smsPerNumber: 1,
  sendsPerIp: 5,
  leadsPerIp: 10,
};
