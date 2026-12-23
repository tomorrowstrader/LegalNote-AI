import { useEffect, useRef, useSyncExternalStore } from "react";
import { getInkLook } from "@/lib/inkLook";
import { getApiErrorMessage, queryClient } from "@/lib/queryClient";
import { inkApi, renderPagePng, type InkTarget, type PendingStroke } from "@/lib/ink";
import {
  bluetoothAvailable,
  isWritingDot,
  loadPenSdk,
  offlineStroke,
  pageRefOf,
  penApi,
  penErrorMessage,
  penPressure,
  strokeKey,
  type PenSdk,
} from "@/lib/pen";
import { MAX_STROKES_PER_BATCH, ncodeToPage } from "@shared/ink";

/** The pen's Bluetooth services, as the NeoLAB library's own chooser filters on them. */
const PEN_CHOOSER_FILTERS = [{ services: [0x19f1] }, { services: ["4f99f138-9d53-5bfa-9e50-b147491afe68"] }];

/**
 * The smartpen for the whole app, not one page: connected once, it stays connected while the
 * fee earner moves around LegalNote (the header badge, the meeting strip and the write page all
 * show this one connection). Reloading or closing the tab ends it; pages written meanwhile stay
 * on the pen and come in on the next connect.
 *
 * - On connect: the pen is registered to the fee earner and its clock read against server time
 *   BEFORE it is set. A pen with no password is not used until one is set.
 * - Live writing goes to whatever is "claimed" most recently: the meeting strip's meeting, or the
 *   write page's meeting. With nothing claimed it goes to Unfiled pages. When the claim changes,
 *   pages written so far are sealed where they were going, and new writing goes to the new place.
 * - After a long pause while writing into a meeting, LegalNote asks whether it is still the same
 *   meeting, holding the writing until answered. During a call pauses are normal, so it does not
 *   ask until the call is over.
 * - A note ends when the fee earner says so (Start new note), when the meeting changes, or after a
 *   long pause with no meeting. Several notes can share one sheet of paper; each is its own page
 *   here, and only the note on screen is ever sent to a matter.
 * - Pages written away from LegalNote come in from the pen's memory, split by meeting, and wait in
 *   Unfiled pages with the meeting suggested. Nothing reaches a matter until the fee earner confirms.
 */

const FLUSH_MS = 1500;
/** A pen that has never had a password uses this one; the pen library needs it to set the first. */
const FACTORY_PASSWORD = "0000";
/** How long to wait for the pen to answer a password change before saying so. */
const PASSWORD_WAIT_MS = 15_000;
/** A pause this long while writing live into a meeting asks whether it is still the same meeting. */
const SAME_MEETING_CHECK_MS = 5 * 60_000;
/** How often the battery is refreshed while connected. */
const BATTERY_POLL_MS = 60_000;
/** How soon a page that could not be sealed is tried again. */
const SEAL_RETRY_MS = 30_000;

export type PenPhase = "idle" | "loading" | "picking" | "connected" | "locked" | "ready";
export type PenFacts = { name: string; battery: number | null; memory: number | null; passwordSet: boolean; maxTries: number | null };
export type PenClock = { offsetMs: number; afterResetMs: number | null; consistent: boolean | null };
export type PenLine = { text: string; tone?: "ok" | "warn" | "bad" };

export type PenState = {
  /** This account may use the pen (testing only until the NeoLAB permission is signed). */
  access: boolean;
  supported: boolean;
  phase: PenPhase;
  facts: PenFacts | null;
  clock: PenClock | null;
  clockDone: boolean;
  lines: PenLine[];
  livePageCount: number;
  /** Pages in the note being written now (what Send to a matter sends). */
  notePageCount: number;
  /** A meeting has the pen, but the fee earner started a separate note: its name, to go back to. */
  setAside: { label: string | null } | null;
  syncing: null | { done: number; total: number; percent: number; saving: boolean };
  removeAfter: boolean;
  passwordBusy: "set" | "change" | null;
  /** Bumped when a password change succeeds, so forms can clear themselves. */
  passwordVersion: number;
  unlock: { tries: number; max: number } | null;
  /** "Same meeting?": how long the pause was, or null when it is the call having ended that asks. */
  askSame: null | { minutes: number | null };
  /** Where live writing goes now, in words. Null label with unfiled false: "this meeting". */
  into: { label: string | null; unfiled: boolean };
  syncedToFile: number;
};

type LivePage = {
  key: string;
  gen: number;
  claimId: number | null;
  target: InkTarget;
  id: string | null;
  opening: Promise<string> | null;
  strokes: PendingStroke[];
  queue: PendingStroke[];
};
/** When the meeting being written into is over. */
export type PenMeetingEnd = {
  /** Its planned end (ms): after it, a long pause asks "same meeting?" again. */
  endsAt?: number | null;
  /** The call is known to be over: the next writing asks first. */
  over?: boolean;
};
type Claim = { id: number; target: InkTarget; label: string | null; onSession?: (sessionId: string) => void; end?: PenMeetingEnd; confirmedAfterEnd?: boolean };
type HeldDot = { dot: any; receivedAt: number };

export const penHasMeeting = (t: InkTarget) => !!(t.caseId || t.meetingSessionId || t.meetingImportId || t.scheduledMeetingId);

export function fmtPenOffset(ms: number): string {
  const a = Math.abs(ms);
  const sign = ms > 0 ? "fast" : "slow";
  if (a < 1000) return `within ${Math.max(0.1, Math.round(a / 100) / 10)} s`;
  if (a < 60_000) return `${(a / 1000).toFixed(1)} s ${sign}`;
  return `${Math.floor(a / 60_000)} min ${Math.round((a % 60_000) / 1000)} s ${sign}`;
}

const invalidateInk = () => queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0] ?? "").includes("/ink") });

class PenSession {
  private state: PenState = {
    access: false,
    supported: bluetoothAvailable(),
    phase: "idle",
    facts: null,
    clock: null,
    clockDone: false,
    lines: [],
    livePageCount: 0,
    notePageCount: 0,
    setAside: null,
    syncing: null,
    removeAfter: true,
    passwordBusy: null,
    passwordVersion: 0,
    unlock: null,
    askSame: null,
    into: { label: null, unfiled: true },
    syncedToFile: 0,
  };
  private listeners = new Set<() => void>();
  private inkListeners = new Set<() => void>();

  private sdk: PenSdk | null = null;
  private controller: any = null;
  private mac: string | null = null;
  private info: any = null;
  private clockPhase: "first" | "awaiting_auth" | "resetting" | "after" | "done" = "first";
  private connectionId: string | null = null;
  private changing = false;
  private pwdTimer: number | null = null;
  private readingId: string | null = null;
  private passwordSet = false;
  /** The pen asked for its password on this connection: proof it has one, whatever settings say. */
  private askedForPassword = false;
  /** Registered as unprotected before the pen asked for its password: register again once unlocked. */
  private reRegisterAfterUnlock = false;

  private claims: Claim[] = [];
  private nextClaimId = 1;
  private activeClaimId: number | null = null;
  private unfiledOverride = false;
  private gen = 0;
  private pages = new Map<string, LivePage>();
  private current: { key: string; stroke: PendingStroke; t0: number } | null = null;
  private activeKey: string | null = null;
  private lastLiveAt: number | null = null;
  private hold: null | "password" | "same_meeting" = null;
  private held: HeldDot[] = [];
  private offline: { notes: any[]; index: number; strokes: Map<string, PendingStroke[]>; saved: number; failed: boolean } | null = null;
  private flushTimer: number | null = null;
  private statusTimer: number | null = null;
  private flushing = false;

  constructor() {
    if (typeof window !== "undefined") {
      window.addEventListener("beforeunload", (e) => {
        if (this.held.length) e.preventDefault();
        for (const p of Array.from(this.pages.values())) if (p.queue.length || p.strokes.length) e.preventDefault();
      });
    }
  }

  // ---- store plumbing ----
  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  getState = () => this.state;
  private set(patch: Partial<PenState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }
  subscribeInk = (l: () => void) => {
    this.inkListeners.add(l);
    return () => this.inkListeners.delete(l);
  };
  private inkChanged() {
    this.inkListeners.forEach((l) => l());
  }
  /**
   * Show writing held for a password once the pen has one. Returns false when it is held for a
   * reason only the fee earner can answer (a password still to set, or "same meeting?").
   */
  showHeldIfSafe(): boolean {
    if (this.hold === "password" && this.passwordSet) {
      this.releaseHeld();
      return true;
    }
    return this.hold === null;
  }

  /** Writing that arrived while LegalNote waits for the fee earner (a password, or "same meeting?"). */
  heldWriting(): number {
    return this.held.length;
  }
  /** The page being written now, with the stroke in progress. */
  activeStrokes(): PendingStroke[] {
    const page = this.activeKey ? this.pages.get(this.activeKey) : null;
    const strokes = page ? [...page.strokes] : [];
    if (this.current && this.current.key === this.activeKey) strokes.push(this.current.stroke);
    return strokes;
  }

  setAccess(access: boolean) {
    if (access !== this.state.access) this.set({ access });
  }
  setRemoveAfter(removeAfter: boolean) {
    this.set({ removeAfter });
  }

  /** Messages to the fee earner, newest first, without repeating the same one while it retries. */
  say(text: string, tone?: PenLine["tone"]) {
    const l = this.state.lines;
    if (l[0]?.text === text) return;
    this.set({ lines: [{ text, tone }, ...l].slice(0, 6) });
  }
  private sayError(error: unknown, fallback: string) {
    this.say(getApiErrorMessage(error, fallback), "bad");
  }

  // ---- where live writing goes ----
  private top(): Claim | null {
    return this.claims[this.claims.length - 1] ?? null;
  }
  private currentTarget(): { target: InkTarget; claimId: number | null } {
    const top = this.top();
    if (this.unfiledOverride || !top) return { target: {}, claimId: null };
    return { target: top.target, claimId: top.id };
  }
  private refreshInto() {
    const top = this.top();
    const unfiled = this.unfiledOverride || !top || !penHasMeeting(top.target);
    this.set({
      into: { label: unfiled ? null : top!.label, unfiled },
      setAside: this.unfiledOverride && top && penHasMeeting(top.target) ? { label: top.label } : null,
    });
  }
  /** Pages of the note being written now, never an earlier note still waiting to be saved. */
  private notePages(): LivePage[] {
    return Array.from(this.pages.values()).filter((p) => p.gen === this.gen);
  }
  private countPages() {
    this.set({ livePageCount: this.pages.size, notePageCount: this.notePages().length });
  }
  private finishStroke() {
    if (!this.current) return;
    const { key, stroke } = this.current;
    this.current = null;
    const page = this.pages.get(key);
    if (page && stroke.p.length) {
      page.strokes.push(stroke);
      page.queue.push(stroke);
    }
  }
  /** End the note being written: it is saved where it was going, and new writing starts a new one. */
  private nextNote() {
    this.finishStroke();
    this.gen++;
    this.activeKey = null;
    this.countPages();
    if (this.pages.size) this.sealEarlier(this.gen);
  }
  /**
   * "Start new note", on the same sheet of paper or a new one. In a meeting, the new note is not
   * the meeting's: it goes to Unfiled pages until the fee earner goes back or the meeting changes.
   */
  startNewNote() {
    this.nextNote();
    this.lastLiveAt = null;
    if (penHasMeeting(this.currentTarget().target)) this.unfiledOverride = true;
    this.refreshInto();
    if (this.hold === "same_meeting") {
      // Asked "same meeting?" and answered by starting a new note.
      this.set({ askSame: null });
      this.releaseHeld();
    }
    this.inkChanged();
  }
  /** Back to the meeting after a separate note. */
  returnToMeeting() {
    if (!this.unfiledOverride) return;
    this.nextNote();
    this.lastLiveAt = null;
    this.unfiledOverride = false;
    this.refreshInto();
    this.inkChanged();
  }

  /** The newest claim decides where live writing goes; a change seals what was written so far. */
  private claimsChanged() {
    const topId = this.top()?.id ?? null;
    if (topId !== this.activeClaimId) {
      this.activeClaimId = topId;
      this.unfiledOverride = false;
      this.nextNote();
      this.lastLiveAt = null;
      if (this.hold === "same_meeting") {
        // The meeting changed while LegalNote was asking: the answer no longer matters.
        this.set({ askSame: null });
        this.releaseHeld();
      }
    }
    this.refreshInto();
  }
  claim(target: InkTarget, label: string | null, onSession?: (sessionId: string) => void, end?: PenMeetingEnd): number {
    const id = this.nextClaimId++;
    this.claims.push({ id, target, label, onSession, end });
    this.claimsChanged();
    return id;
  }
  /** Same place, new details (a session made for the first page, a matter name loaded). */
  updateClaim(id: number, target: InkTarget, label: string | null, onSession?: (sessionId: string) => void, end?: PenMeetingEnd) {
    const c = this.claims.find((x) => x.id === id);
    if (!c) return;
    // Keep a session LegalNote already made for this place unless the place itself changed.
    const samePlace =
      (c.target.caseId ?? null) === (target.caseId ?? null) &&
      (c.target.meetingImportId ?? null) === (target.meetingImportId ?? null) &&
      (c.target.scheduledMeetingId ?? null) === (target.scheduledMeetingId ?? null);
    c.target = samePlace && c.target.meetingSessionId && !target.meetingSessionId ? c.target : target;
    c.label = label;
    c.onSession = onSession;
    c.end = end;
    this.refreshInto();
  }
  release(id: number) {
    const before = this.claims.length;
    this.claims = this.claims.filter((c) => c.id !== id);
    if (this.claims.length !== before) this.claimsChanged();
  }

  private adoptSession(page: LivePage, p: { meetingSessionId: string | null; caseId: string | null; meetingImportId?: string | null }) {
    if (!p.meetingSessionId || p.meetingImportId) return;
    // Later pages for the same place go to the session LegalNote made for the first one.
    const c = page.claimId !== null ? this.claims.find((x) => x.id === page.claimId) : null;
    if (c && c.target.meetingSessionId !== p.meetingSessionId) {
      c.target = { caseId: p.caseId, meetingSessionId: p.meetingSessionId };
      c.onSession?.(p.meetingSessionId);
    }
    for (const other of Array.from(this.pages.values())) {
      if (other !== page && other.claimId === page.claimId && !other.id && !other.opening) {
        other.target = { caseId: p.caseId, meetingSessionId: p.meetingSessionId };
      }
    }
  }

  // ---- live pages ----
  private ensureLivePage(page: LivePage): Promise<string> {
    if (page.id) return Promise.resolve(page.id);
    page.opening ??= inkApi
      .open(page.target, "neolab_live", { macAddress: this.mac ?? undefined, connectionId: this.connectionId ?? undefined })
      .then((p) => {
        page.id = p.id;
        this.adoptSession(page, p);
        return p.id;
      });
    page.opening.catch(() => (page.opening = null));
    return page.opening;
  }

  private async flushLive() {
    if (this.flushing) return;
    this.flushing = true;
    try {
      for (const page of Array.from(this.pages.values())) {
        if (page.queue.length === 0) continue;
        const batch = page.queue.splice(0, MAX_STROKES_PER_BATCH);
        try {
          const id = await this.ensureLivePage(page);
          await inkApi.sendStrokes(id, batch);
        } catch (error) {
          page.queue.unshift(...batch); // kept, and tried again
          this.sayError(error, "Pen writing is not saved yet. LegalNote keeps trying.");
        }
      }
    } finally {
      this.flushing = false;
    }
  }

  /** Seal live pages. Returns how many, or false if something could not be saved yet. */
  private async sealPages(which: (p: LivePage) => boolean, quiet = false): Promise<number | false> {
    // Let a flush already running finish, then send what is left.
    for (let i = 0; i < 20 && this.flushing; i++) await new Promise((r) => setTimeout(r, 100));
    await this.flushLive();
    let saved = 0;
    let ok = true;
    for (const page of Array.from(this.pages.values())) {
      if (!which(page)) continue;
      if (page.strokes.length === 0) {
        this.pages.delete(page.key);
        continue;
      }
      if (this.current?.key === page.key) continue; // still being written
      if (page.queue.length || !page.id) {
        this.say("Some writing has not reached LegalNote yet. Retrying.", "bad");
        ok = false;
        continue;
      }
      try {
        await inkApi.close(page.id, renderPagePng(page.strokes));
        this.pages.delete(page.key);
        if (this.activeKey === page.key) this.activeKey = null;
        saved++;
      } catch (error) {
        this.sayError(error, "A page couldn't be saved yet. Your writing is kept and LegalNote keeps trying.");
        ok = false;
      }
    }
    this.countPages();
    this.inkChanged();
    if (saved) {
      invalidateInk();
      if (!quiet) this.say(`${saved} page${saved === 1 ? "" : "s"} saved.`, "ok");
    }
    return ok ? saved : false;
  }

  /**
   * Seal pen pages left open elsewhere (the tab closed before the meeting strip), so every page
   * is in the note. Pages this tab is still writing are never touched.
   */
  private sealingLeftOpen = false;
  async sealLeftOpen() {
    if (this.sealingLeftOpen) return;
    this.sealingLeftOpen = true;
    try {
      const mine = new Set(Array.from(this.pages.values()).map((p) => p.id));
      const pages = await inkApi.leftOpen();
      let sealed = 0;
      for (const page of pages) {
        if (mine.has(page.id)) continue;
        try {
          await inkApi.close(page.id, renderPagePng(page.strokes ?? []));
          sealed++;
        } catch {
          // tried again next time
        }
      }
      if (sealed) invalidateInk();
    } catch {
      // offline or not allowed: tried again next time
    } finally {
      this.sealingLeftOpen = false;
    }
  }

  /** Seal pages written before generation gen; if any could not be sealed yet, keep trying. */
  private sealEarlier(gen: number) {
    void this.sealPages((p) => p.gen < gen, true).then((result) => {
      if (result === false) window.setTimeout(() => this.sealEarlier(gen), SEAL_RETRY_MS);
    });
  }

  /**
   * Seal the note on screen so it can be filed to a matter. Returns its page ids, or false when
   * some of it has not reached LegalNote yet (it keeps trying). An earlier note, perhaps another
   * client's, is never included: it waits in Unfiled pages.
   */
  async sealForFiling(): Promise<string[] | false> {
    const gen = this.gen;
    const note = this.notePages().filter((p) => p.strokes.length > 0);
    const result = await this.sealPages((p) => p.gen === gen, true);
    if (result === false) return false;
    const still = new Set(this.pages.values());
    return note.filter((p) => p.id && !still.has(p)).map((p) => p.id as string);
  }

  async saveLive() {
    await this.sealPages(() => true);
  }

  private handleDot(dot: any, receivedAt: number) {
    const ref = pageRefOf(dot?.pageInfo);
    if (dot?.dotType === 2 || !isWritingDot(dot) || !ref) {
      // Pen up (or a dot that is not writing): finish the stroke in progress.
      if (dot?.dotType === 2 && this.current) {
        this.finishStroke();
        this.inkChanged();
      }
      return;
    }
    const key = `${this.gen}:${ref}`;
    let page = this.pages.get(key);
    if (!page) {
      const { target, claimId } = this.currentTarget();
      page = { key, gen: this.gen, claimId, target: { ...target }, id: null, opening: null, strokes: [], queue: [] };
      this.pages.set(key, page);
      this.countPages();
      void this.ensureLivePage(page).catch((error) => this.sayError(error, "The page could not be started. Your writing is kept and LegalNote keeps trying."));
    }
    this.activeKey = key;
    const [x, y] = ncodeToPage(dot.x, dot.y);
    const penTs = Number(dot.timeStamp) || receivedAt;
    if (!this.current || this.current.key !== key) {
      // Live pen writing is timed by when LegalNote receives it, like writing on the screen.
      // The stroke is written in the colour and thickness chosen now, and keeps them.
      const look = getInkLook();
      const stroke: PendingStroke = { d: receivedAt, p: [] };
      if (look.colour !== "ink") stroke.c = look.colour;
      if (look.width !== "medium") stroke.w = look.width;
      this.current = { key, t0: penTs, stroke };
    }
    this.current.stroke.p.push([x, y, penPressure(dot.f), Math.max(0, penTs - this.current.t0)]);
    this.lastLiveAt = receivedAt;
    this.inkChanged();
  }

  private onDot = (_mac: string, dot: any) => {
    const receivedAt = Date.now();
    // Held while a password is being set or while LegalNote asks if it is the same meeting:
    // nothing is lost, and nothing goes anywhere until the fee earner answers.
    if (this.hold) {
      this.held.push({ dot, receivedAt });
      // Nothing is drawn yet, but the fee earner is writing: let the handwriting panel open and ask.
      this.inkChanged();
      return;
    }
    const startingStroke = !this.current && isWritingDot(dot);
    const last = this.lastLiveAt;
    const claim = this.unfiledOverride ? null : this.top();
    if (startingStroke && claim?.end?.over && !claim.confirmedAfterEnd && penHasMeeting(claim.target)) {
      // The call is over: writing up, or the next client? Only the fee earner knows.
      this.hold = "same_meeting";
      this.held.push({ dot, receivedAt });
      this.set({ askSame: { minutes: null } });
      this.inkChanged();
      return;
    }
    if (startingStroke && last !== null && receivedAt - last >= SAME_MEETING_CHECK_MS && this.pages.size > 0) {
      const target = this.currentTarget().target as { meetingImportId?: string | null; scheduledMeetingId?: string | null } | null;
      // During a call (the meeting's notes window has the pen) pauses are normal, sometimes for
      // hours: writing carries on into the same meeting without asking.
      const pastEnd = !!claim?.end?.over || (typeof claim?.end?.endsAt === "number" && receivedAt > claim.end.endsAt);
      const inCall = !!(target?.meetingImportId || target?.scheduledMeetingId) && !pastEnd;
      if (inCall) {
        // fall through: same meeting, same pages
      } else if (penHasMeeting(this.currentTarget().target)) {
        this.hold = "same_meeting";
        this.held.push({ dot, receivedAt });
        this.set({ askSame: { minutes: Math.round((receivedAt - last) / 60_000) } });
        this.inkChanged();
        return;
      } else {
        // Writing into Unfiled pages: a long pause simply starts a separate note, and the earlier
        // one is saved to Unfiled pages.
        this.nextNote();
      }
    }
    this.handleDot(dot, receivedAt);
  };

  private releaseHeld() {
    this.hold = null;
    const held = this.held.splice(0);
    for (const h of held) this.handleDot(h.dot, h.receivedAt);
  }

  async answerSame(same: boolean) {
    if (same) {
      const top = this.top();
      if (top?.end?.over) top.confirmedAfterEnd = true;
      this.set({ askSame: null });
      this.releaseHeld();
      return;
    }
    // A different meeting: seal what was written for the first one, then send the rest to
    // Unfiled pages, where the fee earner files it to the right meeting.
    const sealed = await this.sealPages(() => true);
    if (sealed === false) return; // still holding; the fee earner can answer again
    this.nextNote();
    this.unfiledOverride = true;
    this.refreshInto();
    this.set({ askSame: null });
    this.releaseHeld();
    this.say("Writing now goes to Unfiled pages.", "ok");
  }

  // ---- pages from the pen's memory ----
  private async saveOfflineNote() {
    const run = this.offline;
    const mac = this.mac;
    const connectionId = this.connectionId;
    if (!run || !mac || !connectionId) return;
    const conn = { macAddress: mac, connectionId };
    this.set({ syncing: this.state.syncing ? { ...this.state.syncing, saving: true } : null });
    const note = run.notes[run.index];
    let allSaved = true;
    for (const [ref, strokes] of Array.from(run.strokes.entries())) {
      try {
        const keys = strokes.map(strokeKey);
        const byKey = new Map(keys.map((k, i) => [k, strokes[i]] as const));
        const { blocks } = await penApi.plan(conn, ref, this.readingId, keys.map((key, i) => ({ key, d: strokes[i].d })));
        for (const block of blocks) {
          const part = block.keys.map((k) => byKey.get(k)).filter((s): s is PendingStroke => !!s);
          if (part.length === 0) continue;
          const page = await penApi.openOfflinePage(conn, ref, this.readingId, block.suggestion);
          for (let i = 0; i < part.length; i += MAX_STROKES_PER_BATCH) {
            await inkApi.sendStrokes(page.id, part.slice(i, i + MAX_STROKES_PER_BATCH));
          }
          // The picture LegalNote reads holds only this block, never writing from another meeting.
          await inkApi.close(page.id, renderPagePng(part));
          run.saved++;
        }
      } catch (error) {
        allSaved = false;
        run.failed = true;
        this.sayError(error, "A page from the pen could not be saved. It stays on the pen; bring pages in again to retry.");
      }
    }
    if (allSaved && this.state.removeAfter && note) {
      this.controller?.RequestOfflineDelete(note.Section, note.Owner, [note.Note]);
    }
    run.strokes = new Map();
    run.index++;
    const next = run.notes[run.index];
    if (next) {
      this.set({ syncing: this.state.syncing ? { ...this.state.syncing, done: run.index, percent: 0, saving: false } : null });
      this.controller?.RequestOfflineData(next.Section, next.Owner, next.Note, false, []);
      return;
    }
    this.offline = null;
    this.set({ syncing: null, syncedToFile: this.state.syncedToFile + run.saved });
    invalidateInk();
    if (run.saved) {
      this.say(
        `${run.saved} page${run.saved === 1 ? "" : "s"} brought in. Confirm the meeting in Unfiled pages.`,
        "ok",
      );
    } else if (!run.failed) {
      this.say("Nothing new on the pen.", "ok");
    }
  }

  startSync() {
    if (!this.controller || this.offline) return;
    this.offline = { notes: [], index: 0, strokes: new Map(), saved: 0, failed: false };
    this.set({ syncing: { done: 0, total: 0, percent: 0, saving: false } });
    this.controller.RequestOfflineNoteList(0, 0);
  }

  // ---- the pen's messages ----
  private onMessage = async (mac: string, type: number, args: any) => {
    const T = this.sdk?.PenMessageType;
    const PenHelper = this.sdk?.PenHelper;
    if (!T || !PenHelper) return;
    const controller = PenHelper.getPenByMacAddress?.(mac) || this.controller;
    this.controller = controller;
    const readAt = Date.now();

    try {
      switch (type) {
        case T.PEN_CONNECTION_SUCCESS:
          this.info = controller?.info ?? null;
          this.mac = String(controller?.info?.MacAddress || mac || "").toLowerCase();
          this.clockPhase = "first";
          this.askedForPassword = false;
          this.reRegisterAfterUnlock = false;
          this.set({ phase: "connected", clockDone: false });
          break;

        case T.EVENT_LOW_BATTERY:
          if (this.state.facts && typeof args?.Battery === "number") this.set({ facts: { ...this.state.facts, battery: args.Battery } });
          break;

        case T.PEN_SETTING_INFO: {
          const info = this.info ?? controller?.info;
          // On connecting, "Locked" is the pen itself saying it demands a password.
          // "Locked" can read false when the pen was already unlocked on this connection, so a
          // password request seen earlier counts too.
          if (this.clockPhase === "first") this.passwordSet = !!args?.Locked || this.askedForPassword;
          this.set({
            facts: {
              name: info?.SubName || info?.DeviceName || "Smartpen",
              battery: typeof args?.Battery === "number" ? args.Battery : null,
              memory: typeof args?.UsedMem === "number" ? args.UsedMem : null,
              passwordSet: this.passwordSet,
              maxTries: Number(args?.ResetCount) || this.state.facts?.maxTries || null,
            },
          });
          const macAddress = this.mac;
          const penClock = Number(args?.TimeStamp);
          if (!macAddress || !Number.isFinite(penClock)) break;
          if (this.clockPhase === "first") {
            // Register, then read the clock BEFORE anything sets it: that reading times the pages
            // already on the pen. Only then set the clock.
            try {
              const reg = await penApi.register(info, this.passwordSet ? "pen_asked" : "none");
              this.connectionId = reg.connectionId;
            } catch (error) {
              this.sayError(error, "This pen could not be registered to you.");
              if (controller) PenHelper.disconnect(controller);
              return;
            }
            if (!this.passwordSet) this.hold = "password";
            const { reading, consistentWithHistory } = await penApi.clock(macAddress, penClock, "on_connect", readAt);
            this.readingId = reading.id;
            this.set({ clock: { offsetMs: reading.offsetMs, afterResetMs: null, consistent: consistentWithHistory } });
            if (consistentWithHistory === false) {
              this.say("The pen's clock moved since its last check. Its stored pages are marked unverified.", "warn");
            }
            // A locked pen only takes settings once unlocked: set its clock after the password.
            if (args?.Locked) {
              this.clockPhase = "awaiting_auth";
            } else {
              this.clockPhase = "resetting";
              controller?.SetRtcTime();
            }
          } else if (this.clockPhase === "after") {
            const { reading } = await penApi.clock(macAddress, penClock, "after_reset", readAt);
            this.clockPhase = "done";
            this.set({ clock: this.state.clock ? { ...this.state.clock, afterResetMs: reading.offsetMs } : null, clockDone: true });
          }
          break;
        }

        case T.PEN_SETUP_SUCCESS:
          if (this.clockPhase === "resetting") {
            this.clockPhase = "after";
            controller?.RequestPenStatus();
          }
          break;
        case T.PEN_SETUP_FAILURE:
          if (this.clockPhase === "resetting") {
            this.clockPhase = "done";
            // The pen's clock error was measured on connect, so pages are still timed correctly.
            this.set({ clockDone: true });
          }
          break;

        case T.PEN_PASSWORD_REQUEST:
          this.askedForPassword = true;
          if (!this.passwordSet) {
            // The pen has a password after all: never offer to set one (that needs the factory code).
            this.passwordSet = true;
            if (this.state.facts) this.set({ facts: { ...this.state.facts, passwordSet: true } });
            if (this.connectionId) this.reRegisterAfterUnlock = true;
          }
          this.set({ phase: "locked", unlock: { tries: Number(args?.RetryCount) || 0, max: Number(args?.ResetCount) || 10 } });
          break;

        case T.PEN_AUTHORIZED:
          this.set({ phase: "ready", unlock: null });
          if (this.reRegisterAfterUnlock) {
            this.reRegisterAfterUnlock = false;
            try {
              const reg = await penApi.register(this.info, "pen_asked");
              this.connectionId = reg.connectionId;
            } catch (error) {
              this.sayError(error, "The pen is unlocked, but LegalNote could not record it. Disconnect and connect again.");
            }
          }
          // Unlocked with its password: anything held waiting for a password can show now.
          if (this.hold === "password" && this.passwordSet) this.releaseHeld();
          if (this.clockPhase === "awaiting_auth") {
            this.clockPhase = "resetting";
            controller?.SetRtcTime();
          }
          break;

        case T.PASSWORD_SETUP_SUCCESS: {
          this.clearPwdTimer();
          const changed = this.changing;
          this.changing = false;
          this.set({ passwordBusy: null, passwordVersion: this.state.passwordVersion + 1 });
          if (args?.UsingPassword === false) {
            // The password was switched off on the pen (not from LegalNote): stop until one is set.
            this.passwordSet = false;
            this.hold = "password";
            this.set({ facts: this.state.facts ? { ...this.state.facts, passwordSet: false } : null });
            try {
              const reg = await penApi.register(this.info, "none");
              this.connectionId = reg.connectionId;
            } catch {
              this.connectionId = null;
            }
            this.say("The pen's password was removed. Set a new one to keep using it.", "warn");
            break;
          }
          this.passwordSet = true;
          this.set({ facts: this.state.facts ? { ...this.state.facts, passwordSet: true } : null });
          // Setting a password re-authorises the pen, and the pen then stops sending live writing.
          // The SDK only asks for it again on PEN_AUTHORIZED, which this path never sends, so ask here.
          try {
            controller?.RequestAvailableNotes();
          } catch {
            // the next disconnect message tidies up
          }
          try {
            const reg = await penApi.register(this.info, changed ? "changed" : "set_now");
            this.connectionId = reg.connectionId;
            if (changed) this.say("Password changed.", "ok");
          } catch (error) {
            this.sayError(error, "The password was set on the pen, but LegalNote could not record it. Disconnect and connect again.");
          }
          // The pen itself now has a password, so its writing is safe to show. Never leave it held
          // just because recording that in LegalNote failed: the fee earner would see nothing.
          if (this.hold === "password") this.releaseHeld();
          break;
        }
        case T.PASSWORD_SETUP_FAILURE:
          this.clearPwdTimer();
          this.set({ passwordBusy: null });
          this.say(
            this.changing
              ? "Current password not accepted. Nothing changed."
              : "This pen already has a password. Disconnect, connect again and enter that password when the pen asks.",
            "bad",
          );
          this.changing = false;
          break;
        case T.PEN_ILLEGAL_PASSWORD_0000:
          this.clearPwdTimer();
          this.set({ passwordBusy: null });
          this.changing = false;
          this.say("0000 cannot be used. Choose different digits.", "bad");
          break;

        case T.PEN_DISCONNECTED: {
          this.connectionId = null;
          const wasSyncing = !!this.offline;
          this.offline = null;
          this.set({ phase: "idle", syncing: null, unlock: null });
          if (wasSyncing) this.say("The pen disconnected mid-transfer. Nothing was removed from it; connect and try again.", "warn");
          break;
        }

        case T.OFFLINE_DATA_NOTE_LIST: {
          const run = this.offline;
          if (!run) break;
          run.notes = Array.isArray(args) ? args : [];
          if (run.notes.length === 0) {
            this.offline = null;
            this.set({ syncing: null });
            this.say("Nothing stored on the pen.", "ok");
            break;
          }
          this.set({ syncing: { done: 0, total: run.notes.length, percent: 0, saving: false } });
          const n = run.notes[0];
          controller?.RequestOfflineData(n.Section, n.Owner, n.Note, false, []);
          break;
        }
        case T.OFFLINE_DATA_SEND_SUCCESS: {
          const run = this.offline;
          if (!run || !Array.isArray(args)) break;
          for (const s of args) {
            const got = offlineStroke(s?.Dots ?? []);
            if (!got) continue;
            const list = run.strokes.get(got.pageRef) ?? [];
            list.push(got.stroke);
            run.strokes.set(got.pageRef, list);
          }
          break;
        }
        case T.OFFLINE_DATA_SEND_STATUS: {
          const percent = Number(args) || 0;
          if (this.state.syncing) this.set({ syncing: { ...this.state.syncing, percent } });
          // 100: the pen has sent the whole notebook; give the last part a moment to be read.
          if (percent >= 100 && this.offline) window.setTimeout(() => void this.saveOfflineNote(), 500);
          break;
        }
        case T.OFFLINE_DATA_SEND_FAILURE:
          this.offline = null;
          this.set({ syncing: null });
          this.say("The pen could not send its pages. They stay on it; try again.", "bad");
          break;
        case T.OFFLINE_DATA_DELETE_RESPONSE:
          if (args?.Result === false) this.say("Pages are saved, but could not be removed from the pen.", "warn");
          break;
        default:
          break;
      }
    } catch (error) {
      this.sayError(error, "Something went wrong talking to the pen. Disconnect and connect again.");
    }
  };

  // ---- actions ----
  /** `from` is the window that was clicked: the meeting strip is a window of its own. */
  async connect(from?: Window | null) {
    if (!bluetoothAvailable() || this.state.phase === "loading" || this.state.phase === "picking") return;
    const fromStrip = !!from && from !== window;
    const bluetooth = fromStrip ? ((from as Window & { navigator: Navigator }).navigator as Navigator & { bluetooth?: unknown }).bluetooth : undefined;
    this.set({ phase: "loading" });
    try {
      const s = await loadPenSdk();
      this.sdk = s;
      s.PenHelper.dotCallback = this.onDot;
      s.PenHelper.messageCallback = this.onMessage;
      this.flushTimer ??= window.setInterval(() => void this.flushLive(), FLUSH_MS);
      // Ask the pen for its status now and then so the battery stays current. Only once the
      // clock work is done, so a status reply is never mistaken for a clock reading.
      this.statusTimer ??= window.setInterval(() => {
        if (this.state.phase === "ready" && this.clockPhase === "done" && !this.offline) {
          try {
            this.controller?.RequestPenStatus();
          } catch {
            // the next disconnect message tidies up
          }
        }
      }, BATTERY_POLL_MS);
      this.set({ phase: "picking" });
      // The chooser is opened here rather than by the pen library's scanPen (kept unmodified),
      // so it can use the clicked window's Bluetooth and a refusal is reported, not swallowed.
      type Bt = { getAvailability(): Promise<boolean>; requestDevice(o: unknown): Promise<unknown> };
      const bt = (bluetooth ?? (navigator as Navigator & { bluetooth?: unknown }).bluetooth) as Bt | undefined;
      if (!bt || !(await bt.getAvailability())) {
        throw Object.assign(new Error("Bluetooth is not available"), { name: "NotFoundError" });
      }
      const device = await bt.requestDevice({ filters: PEN_CHOOSER_FILTERS });
      try {
        await s.PenHelper.connectDevice(device);
      } catch {
        // As the library does: the pen's own messages report what went wrong.
      }
      // Returns once connecting has been tried; if no pen connected, go back to the start.
      if ((this.state.phase as PenPhase) === "picking") this.set({ phase: "idle" });
    } catch (error) {
      this.set({ phase: "idle" });
      const name = (error as { name?: string } | null)?.name;
      if (fromStrip && (name === "SecurityError" || name === "NotAllowedError" || name === "TypeError")) {
        this.say("Connect the pen from the LegalNote tab: press Pen at the top. It then shows here.", "bad");
        return;
      }
      const message = penErrorMessage(error);
      if (message) this.say(message, "bad");
    }
  }

  disconnect() {
    try {
      if (this.controller) this.sdk?.PenHelper?.disconnect(this.controller);
    } catch {
      this.set({ phase: "idle" }); // already gone
    }
  }

  unlockPen(password: string) {
    this.controller?.InputPassword(password);
  }

  private clearPwdTimer() {
    if (this.pwdTimer) window.clearTimeout(this.pwdTimer);
    this.pwdTimer = null;
  }

  /** Send a password request to the pen; if it does not answer, say so rather than spin. */
  private sendPassword(oldOne: string, newOne: string, changing: boolean) {
    if (!this.controller) return;
    this.changing = changing;
    this.set({ passwordBusy: changing ? "change" : "set" });
    this.clearPwdTimer();
    this.pwdTimer = window.setTimeout(() => {
      this.set({ passwordBusy: null });
      this.changing = false;
      this.say("The pen did not answer. Check it is on, then try again.", "bad");
    }, PASSWORD_WAIT_MS);
    try {
      this.controller.SetPassword(oldOne, newOne);
    } catch (error) {
      this.clearPwdTimer();
      this.set({ passwordBusy: null });
      this.changing = false;
      this.sayError(error, "The password could not be sent to the pen. Try again.");
    }
  }
  setPassword(newOne: string) {
    this.sendPassword(FACTORY_PASSWORD, newOne, false);
  }
  changePassword(oldOne: string, newOne: string) {
    this.sendPassword(oldOne, newOne, true);
  }
}

/** For tests. The app uses the one penSession below. */
export const createPenSession = () => new PenSession();
export const penSession = createPenSession();

export function usePen(): PenState {
  return useSyncExternalStore(penSession.subscribe, penSession.getState, penSession.getState);
}

export const penIsConnected = (s: PenState) => s.phase === "connected" || s.phase === "ready" || s.phase === "locked";
export const penNeedsPassword = (s: PenState) => s.phase === "ready" && s.facts !== null && !s.facts.passwordSet;
export const penIsUsable = (s: PenState) => s.phase === "ready" && !!s.facts?.passwordSet;

/**
 * While mounted (and enabled), live pen writing goes to this target. The newest mounted claim
 * wins; when it unmounts, writing goes back to the one before, or to Unfiled pages.
 */
export function usePenTarget(target: InkTarget | null, label: string | null, onSession?: (sessionId: string) => void, end?: PenMeetingEnd) {
  const idRef = useRef<number | null>(null);
  const enabled = !!target;
  useEffect(() => {
    if (!enabled) return;
    idRef.current = penSession.claim(target!, label, onSession, end);
    return () => {
      if (idRef.current !== null) penSession.release(idRef.current);
      idRef.current = null;
    };
    // Claim once per mount; details are kept current below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);
  const key = JSON.stringify(target ?? null);
  useEffect(() => {
    if (idRef.current !== null && target) penSession.updateClaim(idRef.current, target, label, onSession, end);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, label, onSession, end?.endsAt, end?.over]);
}
