/**
 * Idempotency key for one "Schedule" click in the New meeting dialog.
 *
 * `attemptNonce` is fresh each time the dialog opens. The payload fingerprint means a
 * retry of the same details reuses the key (so the server hands back the meeting the
 * first attempt made), while changing the time, attendees or title makes a new key
 * (so the change is not swallowed by the earlier attempt).
 */
export function scheduleIdempotencyKey(attemptNonce: string, payload: unknown): string {
  const nonce = attemptNonce.replace(/[^A-Za-z0-9-]/g, "").slice(0, 40);
  return `${nonce}-${fnv1aHex(stableStringify(payload))}`;
}

function stableStringify(value: unknown): string {
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`;
}

/** Two independent 32-bit FNV-1a passes, 16 hex characters. Not for security, just a fingerprint. */
function fnv1aHex(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x01000193) ^ (b >>> 13);
  }
  return (a >>> 0).toString(16).padStart(8, "0") + (b >>> 0).toString(16).padStart(8, "0");
}

const PROXY_FAILURE_STATUSES = new Set([502, 503, 504, 520, 522, 524]);

/**
 * True when the browser got no answer from LegalNote itself: a 502/503/504 page from
 * Cloudflare or Railway (not JSON), or a dropped connection. The request may still
 * have finished on the server, so the dialog must not claim that nothing happened.
 * `message` is apiRequest's error text, "<status>: <body>".
 */
export function isNoReplyFromServer(message: string | undefined | null): boolean {
  if (!message) return false;
  if (/^(Failed to fetch|Load failed|NetworkError when attempting to fetch resource\.?)$/i.test(message.trim())) {
    return true;
  }
  const match = /^(\d{3}):\s*([\s\S]*)$/.exec(message);
  if (!match || !PROXY_FAILURE_STATUSES.has(Number(match[1]))) return false;
  try {
    JSON.parse(match[2]);
    return false; // LegalNote answered with its own error
  } catch {
    return true;
  }
}
