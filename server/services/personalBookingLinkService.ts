import crypto from "crypto";
import { and, asc, desc, eq, inArray, lt, lte, or } from "drizzle-orm";
import { meetingBookingProposals, meetingBookingSlots } from "@shared/schema";
import {
  DISCOVERY_BOOKING,
  computeAvailableSlots,
  isOfferedSlot,
  type DiscoveryBookingConfig,
} from "@shared/discoveryBooking";
import {
  PERSONAL_LINK_DURATIONS,
  PERSONAL_LINK_EXPIRY_DAYS,
  PERSONAL_LINK_MAX_EXTRA_GUESTS,
  PERSONAL_LINK_MAX_SCHEDULE_DAYS,
  PERSONAL_LINK_MAX_TIMES,
  expandOfferedTimes,
  earliestBookableStart,
  freeOfBusy,
  normaliseExtraGuests,
  type ExtraGuest,
  type PersonalLinkMode,
} from "@shared/personalBookingLinks";
import { db } from "../db";
import { storage } from "../storage";
import { getCalendarBusyIntervals } from "../calendar";
import {
  sendPersonalBookingConfirmationEmail,
  sendPersonalBookingInviteEmail,
  sendPersonalBookingOwnerNotification,
} from "../email";
import {
  createBookedCall,
  httpError,
  platformLabel,
  resolveOwner,
  type Owner,
} from "./discoveryBookingService";

/**
 * Personal booking links: LegalNote's own team sends one person a link that books a
 * call in the same /talk style. Three modes:
 *   personal_open   – the guest picks any free time in the owner's diary
 *   personal_choose – the guest picks one of the times or windows the owner offered
 *   personal_fixed  – a time already agreed; no page, the invite goes straight out
 *
 * Only the /talk owner (DISCOVERY_BOOKING_OWNER_EMAIL) can create them, because the
 * calls go in that person's calendars. Rows live in meeting_booking_proposals and
 * follow the same 24-month retention as /talk bookings.
 */

const KIND: Record<PersonalLinkMode, string> = {
  open: "personal_open",
  choose: "personal_choose",
  fixed: "personal_fixed",
};
const PERSONAL_KINDS = Object.values(KIND);

function linkUrl(baseUrl: string, token: string): string {
  return `${baseUrl.replace(/\/$/, "")}/call/${token}`;
}

/** The signed-in user must be the /talk owner. */
export async function requireLinkOwner(userId: string): Promise<Owner> {
  const owner = await resolveOwner();
  if (!owner || owner.id !== userId) {
    throw httpError(403, "Booking links are only available to the account that runs legalnote.ai/talk.");
  }
  return owner;
}

export async function isLinkOwner(userId: string): Promise<boolean> {
  const owner = await resolveOwner();
  return !!owner && owner.id === userId;
}

function configFor(durationMinutes: number): DiscoveryBookingConfig {
  // Same working hours, notice and buffer as /talk; no daily cap for personal calls.
  return { ...DISCOVERY_BOOKING, durationMinutes, maxPerDay: 99, horizonDays: PERSONAL_LINK_EXPIRY_DAYS };
}

async function busyFor(owner: Owner, baseUrl: string, from: Date, to: Date) {
  const { busy, providers, failed } = await getCalendarBusyIntervals(owner.id, storage, baseUrl, from, to);
  for (const f of failed) {
    console.warn(`[PERSONAL_LINK] %s calendar couldn't be read, using the others: %s`, f.provider, f.error.slice(0, 160));
  }
  if (providers.length === 0) throw httpError(503, "No calendar is connected, so times can't be checked.");
  return busy;
}

async function openSlots(owner: Owner, durationMinutes: number, baseUrl: string, now = new Date()): Promise<Date[]> {
  if (process.env.NODE_ENV === "development" && process.env.DISCOVERY_BOOKING_PREVIEW === "1") {
    return computeAvailableSlots({ now, busy: [], bookedStarts: [], config: configFor(durationMinutes) });
  }
  const to = new Date(now.getTime() + (PERSONAL_LINK_EXPIRY_DAYS + 2) * 24 * 3600_000);
  const busy = await busyFor(owner, baseUrl, now, to);
  return computeAvailableSlots({ now, busy, bookedStarts: [], config: configFor(durationMinutes) });
}

type SlotRow = { id: string; startsAt: Date; endsAt: Date; status: string };

/** Offered times at least an hour away and still free in the diary. */
async function stillFreeSlots(owner: Owner, slots: SlotRow[], baseUrl: string, now = new Date()): Promise<SlotRow[]> {
  const earliest = earliestBookableStart(now).getTime();
  const future = slots.filter((s) => s.status === "available" && s.startsAt.getTime() >= earliest);
  if (future.length === 0) return [];
  if (process.env.NODE_ENV === "development" && process.env.DISCOVERY_BOOKING_PREVIEW === "1") return future;
  const from = future[0].startsAt;
  const to = future[future.length - 1].endsAt;
  const busy = await busyFor(owner, baseUrl, from, to);
  return freeOfBusy(future, busy);
}

export type CreatePersonalLinkInput = {
  mode: PersonalLinkMode;
  guestName: string;
  guestEmail?: string | null;
  title: string;
  note?: string | null;
  durationMinutes: number;
  recordCall: boolean;
  /** "choose" mode: single start times (older clients). */
  slots?: Date[];
  /** "choose" mode: single times (no end) or windows (start and end). */
  windows?: Array<{ start: Date; end?: Date | null }>;
  /** Other people invited to the call besides the main guest. */
  extraGuests?: Array<{ name?: string | null; email: string }>;
  /** "fixed" mode: the agreed start. */
  startsAt?: Date;
  /** Email the link (open/choose) to guestEmail. */
  sendEmail?: boolean;
  /** With sendEmail: send it at this time instead of now. */
  emailSendAt?: Date | null;
  baseUrl: string;
};

export type CreatePersonalLinkResult =
  | { mode: "open" | "choose"; url: string; token: string; emailed: boolean; emailScheduledFor: string | null; expiresAt: string }
  | { mode: "fixed"; startsAt: string; endsAt: string; platform: "teams" | "meet" };

function checkDuration(durationMinutes: number) {
  if (!PERSONAL_LINK_DURATIONS.includes(durationMinutes as (typeof PERSONAL_LINK_DURATIONS)[number])) {
    throw httpError(400, "Choose a call length of 15, 20, 30, 45 or 60 minutes.");
  }
}

function extrasFor(owner: Owner, guestEmail: string | null, extra: CreatePersonalLinkInput["extraGuests"]): ExtraGuest[] {
  const list = normaliseExtraGuests(extra, [guestEmail, owner.email]);
  if (list.length > PERSONAL_LINK_MAX_EXTRA_GUESTS) {
    throw httpError(400, `Invite up to ${PERSONAL_LINK_MAX_EXTRA_GUESTS} other people on one call.`);
  }
  return list;
}

/** "choose" mode: what was offered, as entered and as bookable start times. */
function offeredFor(input: Pick<CreatePersonalLinkInput, "windows" | "slots" | "durationMinutes">, now: Date) {
  const offered: Array<{ start: Date; end?: Date | null }> = [
    ...(input.windows ?? []),
    ...(input.slots ?? []).map((start) => ({ start })),
  ];
  const times = expandOfferedTimes(offered, input.durationMinutes, now);
  if (times.length < 2) throw httpError(400, "Offer at least 2 future times, or a window long enough for 2 starts.");
  if (times.length > PERSONAL_LINK_MAX_TIMES) throw httpError(400, "That's too many times for one link. Offer shorter windows.");
  const windows = offered
    .filter((w) => !Number.isNaN(w.start.getTime()))
    .map((w) => ({ start: w.start.toISOString(), end: w.end ? w.end.toISOString() : null }));
  return { times, windows };
}

/** A send time worth queuing (more than a minute away), checked against the limits. */
function scheduledSendAt(sendAt: Date | null | undefined, now: Date): Date | null {
  if (!sendAt || Number.isNaN(sendAt.getTime()) || sendAt.getTime() <= now.getTime() + 60_000) return null;
  if (sendAt.getTime() > now.getTime() + PERSONAL_LINK_MAX_SCHEDULE_DAYS * 24 * 3600_000) {
    throw httpError(400, `Schedule the email within the next ${PERSONAL_LINK_MAX_SCHEDULE_DAYS} days.`);
  }
  return sendAt;
}

/** The link stays open this long after it reaches them. */
function expiryFrom(from: Date): Date {
  return new Date(from.getTime() + PERSONAL_LINK_EXPIRY_DAYS * 24 * 3600_000);
}

function slotRows(proposalId: string, times: Date[], durationMinutes: number) {
  return times.map((startsAt) => ({
    proposalId,
    startsAt,
    endsAt: new Date(startsAt.getTime() + durationMinutes * 60_000),
    status: "available",
  }));
}

export async function createPersonalLink(owner: Owner, input: CreatePersonalLinkInput): Promise<CreatePersonalLinkResult> {
  checkDuration(input.durationMinutes);
  const guestEmail = input.guestEmail?.trim().toLowerCase() || null;
  const extraGuests = extrasFor(owner, guestEmail, input.extraGuests);
  const note = input.note?.trim() || null;
  const title = input.title.trim();
  const now = new Date();

  if (input.mode === "fixed") {
    if (!guestEmail) throw httpError(400, "An agreed time needs the guest's email, so the invitation can be sent.");
    if (!input.startsAt || input.startsAt.getTime() <= now.getTime()) {
      throw httpError(400, "Choose an agreed time in the future.");
    }
    const startsAt = input.startsAt;
    const [row] = await db
      .insert(meetingBookingProposals)
      .values({
        userId: owner.id,
        token: crypto.randomBytes(24).toString("base64url"),
        title,
        description: note,
        clientEmail: guestEmail,
        clientName: input.guestName,
        durationMinutes: input.durationMinutes,
        calendarProvider: "google",
        status: "booked",
        bookingKind: KIND.fixed,
        bookedStartsAt: startsAt,
        recordCall: input.recordCall,
        extraGuests: extraGuests.length ? extraGuests : null,
        respondedAt: now,
        expiresAt: startsAt,
      })
      .returning({ id: meetingBookingProposals.id });
    let call;
    try {
      call = await bookCall(owner, {
        proposalId: row.id,
        startsAt,
        durationMinutes: input.durationMinutes,
        guestName: input.guestName,
        guestEmail,
        extraGuests,
        title,
        note,
        recordCall: input.recordCall,
        baseUrl: input.baseUrl,
        notifyOwner: false,
      });
    } catch (error) {
      await db.delete(meetingBookingProposals).where(eq(meetingBookingProposals.id, row.id));
      throw httpError(502, "The invitation couldn't be created. Check your calendar connection and try again.");
    }
    return { mode: "fixed", startsAt: startsAt.toISOString(), endsAt: call.endsAt.toISOString(), platform: call.platform };
  }

  const offered = input.mode === "choose" ? offeredFor(input, now) : null;
  const slotTimes = offered?.times ?? [];
  if (input.sendEmail && !guestEmail) throw httpError(400, "Add the guest's email to send the link, or copy it instead.");
  const sendAt = input.sendEmail ? scheduledSendAt(input.emailSendAt, now) : null;

  const token = crypto.randomBytes(18).toString("base64url");
  const expiresAt = expiryFrom(sendAt ?? now);
  const [row] = await db
    .insert(meetingBookingProposals)
    .values({
      userId: owner.id,
      token,
      title,
      description: note,
      clientEmail: guestEmail,
      clientName: input.guestName,
      durationMinutes: input.durationMinutes,
      calendarProvider: "google",
      status: "pending",
      bookingKind: KIND[input.mode],
      recordCall: input.recordCall,
      extraGuests: extraGuests.length ? extraGuests : null,
      offeredWindows: offered?.windows ?? null,
      emailStatus: sendAt ? "scheduled" : "pending",
      emailSendAt: sendAt,
      expiresAt,
    })
    .returning({ id: meetingBookingProposals.id });
  if (slotTimes.length) {
    await db.insert(meetingBookingSlots).values(slotRows(row.id, slotTimes, input.durationMinutes));
  }

  const url = linkUrl(input.baseUrl, token);
  let emailed = false;
  if (input.sendEmail && guestEmail && !sendAt) {
    emailed = await sendInvite({
      to: guestEmail,
      name: input.guestName,
      title,
      note,
      durationMinutes: input.durationMinutes,
      url,
      expiresAt,
    });
    await db
      .update(meetingBookingProposals)
      .set(emailed ? { emailStatus: "sent", emailSentAt: new Date() } : { emailStatus: "failed" })
      .where(eq(meetingBookingProposals.id, row.id));
  }
  return {
    mode: input.mode,
    url,
    token,
    emailed,
    emailScheduledFor: sendAt ? sendAt.toISOString() : null,
    expiresAt: expiresAt.toISOString(),
  };
}

async function sendInvite(p: Parameters<typeof sendPersonalBookingInviteEmail>[0]): Promise<boolean> {
  const r = await sendPersonalBookingInviteEmail(p).catch((e) => ({ success: false as const, error: String(e) }));
  if (!r.success) console.warn("[PERSONAL_LINK] Invite email failed:", "error" in r ? r.error : r);
  return !!r.success;
}

/**
 * Send invite emails whose scheduled time has come. Each row is claimed before
 * sending, so two server instances never send the same email. The email uses
 * the link as it is now, so edits made after scheduling are included.
 */
export async function sendDueScheduledLinkEmails(baseUrl: string, now = new Date(), limit = 20): Promise<number> {
  const stale = new Date(now.getTime() - 10 * 60_000);
  const due = await db
    .select({ id: meetingBookingProposals.id })
    .from(meetingBookingProposals)
    .where(
      and(
        inArray(meetingBookingProposals.bookingKind, [KIND.open, KIND.choose]),
        eq(meetingBookingProposals.status, "pending"),
        lte(meetingBookingProposals.emailSendAt, now),
        or(
          eq(meetingBookingProposals.emailStatus, "scheduled"),
          // Claimed by a server that stopped before it finished: try again.
          and(eq(meetingBookingProposals.emailStatus, "sending"), lt(meetingBookingProposals.updatedAt, stale)),
        ),
      ),
    )
    .limit(limit);
  let sent = 0;
  for (const { id } of due) {
    const [row] = await db
      .update(meetingBookingProposals)
      .set({ emailStatus: "sending", updatedAt: new Date() })
      .where(
        and(
          eq(meetingBookingProposals.id, id),
          eq(meetingBookingProposals.status, "pending"),
          or(
            eq(meetingBookingProposals.emailStatus, "scheduled"),
            and(eq(meetingBookingProposals.emailStatus, "sending"), lt(meetingBookingProposals.updatedAt, stale)),
          ),
        ),
      )
      .returning();
    if (!row) continue;
    const ok =
      !!row.clientEmail &&
      row.expiresAt.getTime() > Date.now() &&
      (await sendInvite({
        to: row.clientEmail,
        name: row.clientName ?? "",
        title: row.title,
        note: row.description,
        durationMinutes: row.durationMinutes,
        url: linkUrl(baseUrl, row.token),
        expiresAt: row.expiresAt,
      }));
    await db
      .update(meetingBookingProposals)
      .set(ok ? { emailStatus: "sent", emailSentAt: new Date(), updatedAt: new Date() } : { emailStatus: "failed", updatedAt: new Date() })
      .where(eq(meetingBookingProposals.id, id));
    if (ok) sent++;
  }
  return sent;
}

async function bookCall(
  owner: Owner,
  p: {
    proposalId: string;
    selectedSlotId?: string;
    startsAt: Date;
    durationMinutes: number;
    guestName: string;
    guestEmail: string;
    extraGuests: ExtraGuest[];
    title: string;
    note: string | null;
    recordCall: boolean;
    baseUrl: string;
    notifyOwner: boolean;
  },
) {
  const description = [
    `${p.title}, booked through a LegalNote personal link.`,
    `Name: ${p.guestName}`,
    `Email: ${p.guestEmail}`,
    p.extraGuests.length ? `Also invited: ${p.extraGuests.map((g) => g.name).join(", ")}` : null,
    p.note ? `Note: ${p.note}` : null,
    p.recordCall ? "LegalNote will ask to join and take a note." : null,
  ]
    .filter(Boolean)
    .join("\n");
  const call = await createBookedCall({
    owner,
    proposalId: p.proposalId,
    selectedSlotId: p.selectedSlotId,
    startsAt: p.startsAt,
    durationMinutes: p.durationMinutes,
    guestName: p.guestName,
    guestEmail: p.guestEmail,
    extraAttendees: p.extraGuests,
    eventTitle: `${p.title}: ${p.guestName}`,
    description,
    recordCall: p.recordCall,
    auditEvent: "personal_call_booked",
    baseUrl: p.baseUrl,
  });

  void sendPersonalBookingConfirmationEmail({
    to: p.guestEmail,
    name: p.guestName,
    title: p.title,
    startsAt: p.startsAt,
    endsAt: call.endsAt,
    durationMinutes: p.durationMinutes,
    platform: platformLabel(call.platform),
    recordCall: p.recordCall,
  })
    .then((r) => {
      if (!r.success) console.warn("[PERSONAL_LINK] Confirmation email failed:", r.error);
    })
    .catch((e) => console.warn("[PERSONAL_LINK] Confirmation email failed:", e));

  if (p.notifyOwner && owner.email) {
    void sendPersonalBookingOwnerNotification({
      to: owner.email,
      name: p.guestName,
      email: p.guestEmail,
      title: p.title,
      startsAt: p.startsAt,
      platform: platformLabel(call.platform),
    }).catch((e) => console.warn("[PERSONAL_LINK] Owner notification failed:", e));
  }
  return call;
}

export type PublicPersonalLink =
  | {
      status: "unavailable";
      reason: "not_found" | "expired" | "booked" | "calendar";
      /** Shown on a paused page so the guest still sees what the call is. */
      title?: string;
      note?: string | null;
      durationMinutes?: number;
      guestName?: string | null;
    }
  | {
      status: "open";
      mode: "open" | "choose";
      title: string;
      note: string | null;
      durationMinutes: number;
      timeZone: string;
      guestName: string | null;
      guestEmail: string | null;
      recordCall: boolean;
      slots: string[];
    };

async function loadLink(token: string) {
  const [row] = await db
    .select()
    .from(meetingBookingProposals)
    .where(and(eq(meetingBookingProposals.token, token), inArray(meetingBookingProposals.bookingKind, [KIND.open, KIND.choose])))
    .limit(1);
  return row ?? null;
}

async function loadSlots(proposalId: string): Promise<SlotRow[]> {
  return db
    .select({ id: meetingBookingSlots.id, startsAt: meetingBookingSlots.startsAt, endsAt: meetingBookingSlots.endsAt, status: meetingBookingSlots.status })
    .from(meetingBookingSlots)
    .where(eq(meetingBookingSlots.proposalId, proposalId))
    .orderBy(asc(meetingBookingSlots.startsAt));
}

export async function getPublicPersonalLink(token: string, baseUrl: string): Promise<PublicPersonalLink> {
  const row = await loadLink(token);
  if (!row) return { status: "unavailable", reason: "not_found" };
  if (row.status === "booked") return { status: "unavailable", reason: "booked" };
  if (row.status !== "pending" || row.expiresAt.getTime() < Date.now()) return { status: "unavailable", reason: "expired" };

  const paused = {
    status: "unavailable" as const,
    reason: "calendar" as const,
    title: row.title,
    note: row.description,
    durationMinutes: row.durationMinutes,
    guestName: row.clientName,
  };
  const owner = await resolveOwner();
  if (!owner || owner.id !== row.userId) return paused;

  let slots: Date[];
  try {
    if (row.bookingKind === KIND.open) {
      slots = (await openSlots(owner, row.durationMinutes, baseUrl)).filter((s) => s.getTime() < row.expiresAt.getTime());
    } else {
      slots = (await stillFreeSlots(owner, await loadSlots(row.id), baseUrl)).map((s) => s.startsAt);
    }
  } catch (error) {
    console.warn("[PERSONAL_LINK] Couldn't read the diary:", error instanceof Error ? error.message : error);
    return paused;
  }

  return {
    status: "open",
    mode: row.bookingKind === KIND.open ? "open" : "choose",
    title: row.title,
    note: row.description,
    durationMinutes: row.durationMinutes,
    timeZone: DISCOVERY_BOOKING.timeZone,
    guestName: row.clientName,
    guestEmail: row.clientEmail,
    recordCall: row.recordCall,
    slots: slots.map((s) => s.toISOString()),
  };
}

export async function bookPersonalLink(
  token: string,
  input: { startsAt: Date; name: string; email: string; baseUrl: string },
): Promise<{ startsAt: Date; endsAt: Date; platform: "teams" | "meet"; recordCall: boolean }> {
  const row = await loadLink(token);
  if (!row || row.status !== "pending" || row.expiresAt.getTime() < Date.now()) {
    throw httpError(410, "This link has already been used or has expired.");
  }
  const owner = await resolveOwner();
  if (!owner || owner.id !== row.userId) throw httpError(503, "Online booking is paused. Please reply to the email you received.");

  // Check against the diary as it is now.
  let selectedSlotId: string | undefined;
  try {
    if (row.bookingKind === KIND.open) {
      const slots = await openSlots(owner, row.durationMinutes, input.baseUrl);
      if (!isOfferedSlot(input.startsAt, slots)) throw httpError(409, "That time has just gone. Please choose another.");
    } else {
      const free = await stillFreeSlots(owner, await loadSlots(row.id), input.baseUrl);
      const match = free.find((s) => s.startsAt.getTime() === input.startsAt.getTime());
      if (!match) throw httpError(409, "That time is no longer available. Please choose another.");
      selectedSlotId = match.id;
    }
  } catch (error: any) {
    if (error?.status) throw error;
    throw httpError(503, "We couldn't check the diary just now. Please try again in a moment.");
  }

  // Claim the link, so it can only be used once.
  const claimed = await db
    .update(meetingBookingProposals)
    .set({
      status: "booked",
      bookedStartsAt: input.startsAt,
      clientName: input.name,
      clientEmail: input.email,
      respondedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(and(eq(meetingBookingProposals.id, row.id), eq(meetingBookingProposals.status, "pending")))
    .returning({ id: meetingBookingProposals.id });
  if (!claimed.length) throw httpError(410, "This link has already been used.");

  try {
    const call = await bookCall(owner, {
      proposalId: row.id,
      selectedSlotId,
      startsAt: input.startsAt,
      durationMinutes: row.durationMinutes,
      guestName: input.name,
      guestEmail: input.email,
      // The guest may have booked with a different address: keep them off the extra list.
      extraGuests: normaliseExtraGuests(row.extraGuests, [input.email, owner.email]),
      title: row.title,
      note: row.description,
      recordCall: row.recordCall,
      baseUrl: input.baseUrl,
      notifyOwner: true,
    });
    return { startsAt: input.startsAt, endsAt: call.endsAt, platform: call.platform, recordCall: row.recordCall };
  } catch {
    await db
      .update(meetingBookingProposals)
      .set({ status: "pending", bookedStartsAt: null, respondedAt: null, updatedAt: new Date() })
      .where(eq(meetingBookingProposals.id, row.id));
    throw httpError(502, "We couldn't confirm that time. Please try again, or reply to the email you received.");
  }
}

export type PersonalLinkSummary = {
  id: string;
  mode: PersonalLinkMode;
  title: string;
  note: string | null;
  guestName: string | null;
  guestEmail: string | null;
  extraGuests: ExtraGuest[];
  /** "choose" links: what was offered, for editing. */
  windows: Array<{ start: string; end: string | null }>;
  /** The invite email: not sent, waiting for its time, sent, or failed. */
  email: { status: "none" | "scheduled" | "sent" | "failed"; at: string | null };
  durationMinutes: number;
  recordCall: boolean;
  status: "waiting" | "booked" | "expired" | "cancelled";
  bookedStartsAt: string | null;
  expiresAt: string;
  createdAt: string;
  url: string | null;
};

export async function listPersonalLinks(owner: Owner, baseUrl: string): Promise<PersonalLinkSummary[]> {
  const rows = await db
    .select()
    .from(meetingBookingProposals)
    .where(and(eq(meetingBookingProposals.userId, owner.id), inArray(meetingBookingProposals.bookingKind, PERSONAL_KINDS)))
    .orderBy(desc(meetingBookingProposals.createdAt))
    .limit(50);
  const now = Date.now();
  // Older "choose" links kept only their start times: offer those back as single times.
  const legacy = rows.filter((r) => r.bookingKind === KIND.choose && !r.offeredWindows && r.status === "pending");
  const legacySlots = legacy.length
    ? await db
        .select({ proposalId: meetingBookingSlots.proposalId, startsAt: meetingBookingSlots.startsAt })
        .from(meetingBookingSlots)
        .where(inArray(meetingBookingSlots.proposalId, legacy.map((r) => r.id)))
        .orderBy(asc(meetingBookingSlots.startsAt))
    : [];
  return rows.map((r) => {
    const mode = (Object.keys(KIND) as PersonalLinkMode[]).find((k) => KIND[k] === r.bookingKind) ?? "open";
    const status: PersonalLinkSummary["status"] =
      r.status === "booked" ? "booked" : r.status === "cancelled" ? "cancelled" : r.expiresAt.getTime() < now ? "expired" : "waiting";
    return {
      id: r.id,
      mode,
      title: r.title,
      note: r.description,
      guestName: r.clientName,
      guestEmail: r.clientEmail,
      extraGuests: r.extraGuests ?? [],
      windows:
        r.offeredWindows ??
        legacySlots.filter((s) => s.proposalId === r.id).map((s) => ({ start: s.startsAt.toISOString(), end: null })),
      email:
        r.emailStatus === "scheduled" || r.emailStatus === "sending"
          ? { status: "scheduled" as const, at: r.emailSendAt ? r.emailSendAt.toISOString() : null }
          : r.emailStatus === "sent"
            ? { status: "sent" as const, at: r.emailSentAt ? r.emailSentAt.toISOString() : null }
            : r.emailStatus === "failed"
              ? { status: "failed" as const, at: null }
              : { status: "none" as const, at: null },
      durationMinutes: r.durationMinutes,
      recordCall: r.recordCall,
      status,
      bookedStartsAt: r.bookedStartsAt ? r.bookedStartsAt.toISOString() : null,
      expiresAt: r.expiresAt.toISOString(),
      createdAt: r.createdAt.toISOString(),
      url: mode !== "fixed" && status === "waiting" ? linkUrl(baseUrl, r.token) : null,
    };
  });
}

/** Withdraw a link that hasn't been used. Booked calls are changed in the calendar instead. */
export async function cancelPersonalLink(owner: Owner, id: string): Promise<void> {
  const updated = await db
    .update(meetingBookingProposals)
    .set({ status: "cancelled", updatedAt: new Date() })
    .where(
      and(
        eq(meetingBookingProposals.id, id),
        eq(meetingBookingProposals.userId, owner.id),
        eq(meetingBookingProposals.status, "pending"),
        inArray(meetingBookingProposals.bookingKind, [KIND.open, KIND.choose]),
      ),
    )
    .returning({ id: meetingBookingProposals.id });
  if (!updated.length) throw httpError(404, "That link can't be withdrawn. It may already be booked.");
}


export type UpdatePersonalLinkInput = Omit<CreatePersonalLinkInput, "mode" | "startsAt" | "sendEmail" | "emailSendAt" | "baseUrl"> & {
  /**
   * Only for a link whose email hasn't gone yet: a new send time, or null to
   * cancel the scheduled email. Left out, the schedule stays as it is.
   */
  emailSendAt?: Date | null;
};

/**
 * Change a link that hasn't been booked: who it's for, what it's about, the
 * length, the times offered and who else is invited. The URL stays the same, and
 * the link is open for another PERSONAL_LINK_EXPIRY_DAYS from now.
 */
export async function updatePersonalLink(owner: Owner, id: string, input: UpdatePersonalLinkInput): Promise<{ expiresAt: string }> {
  checkDuration(input.durationMinutes);
  const [row] = await db
    .select()
    .from(meetingBookingProposals)
    .where(
      and(
        eq(meetingBookingProposals.id, id),
        eq(meetingBookingProposals.userId, owner.id),
        inArray(meetingBookingProposals.bookingKind, [KIND.open, KIND.choose]),
      ),
    )
    .limit(1);
  if (!row) throw httpError(404, "That link wasn't found.");
  if (row.status !== "pending") throw httpError(409, "That link has been booked or withdrawn, so it can't be changed here.");

  const now = new Date();
  const guestEmail = input.guestEmail?.trim().toLowerCase() || null;
  const extraGuests = extrasFor(owner, guestEmail, input.extraGuests);
  const offered = row.bookingKind === KIND.choose ? offeredFor(input, now) : null;
  const scheduled = row.emailStatus === "scheduled";
  let emailChange: { emailStatus: string; emailSendAt: Date | null } | null = null;
  if (scheduled && input.emailSendAt !== undefined) {
    const sendAt = scheduledSendAt(input.emailSendAt, now);
    // A time already past (or under a minute away) goes out on the next run.
    emailChange = input.emailSendAt === null ? { emailStatus: "pending", emailSendAt: null } : { emailStatus: "scheduled", emailSendAt: sendAt ?? now };
  }
  const stillScheduled = emailChange ? emailChange.emailStatus === "scheduled" : scheduled;
  if (stillScheduled && !guestEmail) throw httpError(400, "The scheduled email needs their email address.");
  const sendAt = emailChange ? emailChange.emailSendAt : row.emailSendAt;
  const expiresAt = expiryFrom(stillScheduled && sendAt && sendAt > now ? sendAt : now);

  await db.transaction(async (tx) => {
    const updated = await tx
      .update(meetingBookingProposals)
      .set({
        title: input.title.trim(),
        description: input.note?.trim() || null,
        clientName: input.guestName,
        clientEmail: guestEmail,
        durationMinutes: input.durationMinutes,
        recordCall: input.recordCall,
        extraGuests: extraGuests.length ? extraGuests : null,
        offeredWindows: offered?.windows ?? null,
        ...(emailChange ?? {}),
        expiresAt,
        updatedAt: now,
      })
      .where(
        and(
          eq(meetingBookingProposals.id, row.id),
          eq(meetingBookingProposals.status, "pending"),
          // Don't change the schedule under an email that is being sent right now.
          eq(meetingBookingProposals.emailStatus, row.emailStatus),
        ),
      )
      .returning({ id: meetingBookingProposals.id });
    if (!updated.length) throw httpError(409, "That link changed just now (booked, or its email went out). Refresh and try again.");
    if (offered) {
      await tx.delete(meetingBookingSlots).where(eq(meetingBookingSlots.proposalId, row.id));
      await tx.insert(meetingBookingSlots).values(slotRows(row.id, offered.times, input.durationMinutes));
    }
  });
  return { expiresAt: expiresAt.toISOString() };
}
