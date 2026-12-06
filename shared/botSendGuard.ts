/**
 * One LegalNote bot per meeting. These decide whether a bot already sent to a
 * meeting is still on its way in, waiting, or in the call, so a second one is
 * refused instead of joining alongside it.
 */

/** Statuses of a bot that is joining, waiting to be admitted, or in the call. */
const ACTIVE_BOT_STATUSES = new Set([
  "ready",
  "joining",
  "joining_call",
  "in_waiting_room",
  "in_call_not_recording",
  "in_call_recording",
  "recording_permission_allowed",
]);

/** A bot with no status yet counts as on its way in for this long after it was sent. */
const NO_STATUS_GRACE_MS = 30 * 60 * 1000;

export function isBotStillActive(
  imp: { status: string | null | undefined; botStatus: string | null | undefined; createdAt?: Date | string | null },
  now: number = Date.now(),
): boolean {
  if (imp.status !== "live") return false;
  if (imp.botStatus) return ACTIVE_BOT_STATUSES.has(imp.botStatus);
  if (!imp.createdAt) return true;
  return now - new Date(imp.createdAt).getTime() < NO_STATUS_GRACE_MS;
}

/** Whether the bot is waiting to be admitted, for the message shown when a second send is refused. */
export function isBotWaitingToBeAdmitted(imp: { botStatus: string | null | undefined }): boolean {
  return imp.botStatus === "in_waiting_room";
}

/**
 * The same meeting, whatever extras the link carries. Google adds ?authuser=1,
 * calendar links add tracking, and hosts differ in case.
 */
export function meetingLinkKey(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url.trim());
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    const path = u.pathname.replace(/\/+$/, "").toLowerCase();
    // Teams meeting links carry the meeting in the path; Zoom in /j/<id>; Meet in /<code>.
    return `${host}${path}`;
  } catch {
    return url.trim().toLowerCase();
  }
}

export function isSameMeetingLink(a: string | null | undefined, b: string | null | undefined): boolean {
  const ka = meetingLinkKey(a);
  const kb = meetingLinkKey(b);
  return !!ka && ka === kb;
}

export function activeBotRefusalMessage(imp: { botStatus: string | null | undefined }): string {
  return isBotWaitingToBeAdmitted(imp)
    ? "LegalNote is already waiting to be admitted. Let it in from your meeting."
    : "LegalNote is already in this meeting.";
}

/** Shown to the solicitor when LegalNote's service account is out of credit. */
export const SERVICE_CREDIT_MESSAGE =
  "LegalNote can't join meetings right now because its service account has insufficient credit. The LegalNote team has been alerted. Please record this meeting another way for now.";

export const SUPPORT_EMAIL = "support@legalnote.ai";

/** Whether a message shown to the solicitor is the insufficient-credit one. */
export function isServiceCreditMessage(message: string | null | undefined): boolean {
  return !!message && message.includes("insufficient credit");
}

/** A ready-written email to support about LegalNote not joining, for a one-click link. */
export function supportEmailLink(meetingTitle?: string | null): string {
  const subject = "LegalNote couldn't join my meeting";
  const body = [
    "Hello,",
    "",
    `LegalNote couldn't join ${meetingTitle ? `my meeting "${meetingTitle}"` : "my meeting"} because of insufficient credit.`,
    "Please let me know when it is working again.",
    "",
    "Thank you",
  ].join("\n");
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** Plain English for the solicitor when the meeting service won't send LegalNote. */
export function recallRefusalMessage(raw: string): string {
  const text = (raw || "").replace(/\s+/g, " ").trim();
  if (/insufficient credit|\b402\b/i.test(text)) {
    return SERVICE_CREDIT_MESSAGE;
  }
  if (/meeting_url|invalid url|not a valid|unsupported/i.test(text)) {
    return "LegalNote can't join that link. Copy the meeting link from the invite and try again.";
  }
  if (/\b429\b|rate limit|too many/i.test(text)) {
    return "LegalNote's meeting service is busy. Please try again in a minute.";
  }
  const reason = text.length > 160 ? `${text.slice(0, 157)}...` : text;
  return reason
    ? `LegalNote couldn't be sent to this meeting (${reason}). Please try again in a moment.`
    : "LegalNote couldn't be sent to this meeting. Please try again in a moment.";
}
