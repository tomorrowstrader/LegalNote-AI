import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { getApiErrorMessage, queryClient } from "@/lib/queryClient";
import { drawStrokes, inkApi, renderPagePng, PAGE_UNITS_H, PAGE_UNITS_W, type InkTarget, type PendingStroke } from "@/lib/ink";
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

const FLUSH_MS = 1500;
/** A pen that has never had a password uses this one; the pen library needs it to set the first. */
const FACTORY_PASSWORD = "0000";
/** How long to wait for the pen to answer a password change before saying so. */
const PASSWORD_WAIT_MS = 15_000;
/** A pause this long while writing live into a meeting asks whether it is still the same meeting. */
const SAME_MEETING_CHECK_MS = 5 * 60_000;

type Phase = "idle" | "loading" | "picking" | "connected" | "locked" | "ready";
type LivePage = { key: string; id: string | null; opening: Promise<string> | null; strokes: PendingStroke[]; queue: PendingStroke[] };
type PenFacts = { name: string; battery: number | null; memory: number | null; passwordSet: boolean };
type Clock = { offsetMs: number; afterResetMs: number | null; consistent: boolean | null };
type Line = { text: string; tone?: "ok" | "warn" | "bad" };
type HeldDot = { dot: any; receivedAt: number };

function fmtOffset(ms: number): string {
  const a = Math.abs(ms);
  const sign = ms > 0 ? "fast" : "slow";
  if (a < 1000) return `within ${Math.max(0.1, Math.round(a / 100) / 10)} s`;
  if (a < 60_000) return `${(a / 1000).toFixed(1)} s ${sign}`;
  return `${Math.floor(a / 60_000)} min ${Math.round((a % 60_000) / 1000)} s ${sign}`;
}

const hasMeeting = (t: InkTarget) => !!(t.caseId || t.meetingSessionId || t.meetingImportId);

/**
 * The NeoLAB smartpen, for accounts allowed to test it.
 * - On connect: the pen is registered to the fee earner, its clock is read against server time
 *   BEFORE it is set, then set. A pen with no password cannot be used until one is set.
 * - Writing while connected goes to the meeting this page was opened for. After a long pause,
 *   LegalNote asks whether it is still the same meeting before sending more to it.
 * - Pages written away from LegalNote come in from the pen's memory, timed by that first clock
 *   reading, split so no page spans two meetings, and wait in Unfiled pages with the meeting they
 *   were written in suggested. Nothing reaches a matter until the fee earner confirms.
 */
export function PenPanel({
  target,
  targetLabel,
  onSession,
}: {
  target: InkTarget;
  /** What live writing goes into, in words (the meeting or matter name). */
  targetLabel?: string | null;
  onSession?: (sessionId: string) => void;
}) {
  const { data: access } = useQuery<{ enabled: boolean }>({ queryKey: ["/api/pen/access"], retry: false });
  const [phase, setPhase] = useState<Phase>("idle");
  const [facts, setFacts] = useState<PenFacts | null>(null);
  const [clock, setClock] = useState<Clock | null>(null);
  const [clockDone, setClockDone] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [livePageCount, setLivePageCount] = useState(0);
  const [syncing, setSyncing] = useState<null | { done: number; total: number; percent: number; saving: boolean }>(null);
  const [removeAfter, setRemoveAfter] = useState(true);
  const [pwd, setPwd] = useState({ a: "", b: "", busy: false });
  const [change, setChange] = useState<null | { old: string; a: string; b: string; busy: boolean }>(null);
  const [unlock, setUnlock] = useState<{ tries: number; max: number } | null>(null);
  const [unlockValue, setUnlockValue] = useState("");
  const [askSame, setAskSame] = useState<null | { minutes: number }>(null);
  const [liveInto, setLiveInto] = useState<"meeting" | "unfiled">(hasMeeting(target) ? "meeting" : "unfiled");
  const [syncedToFile, setSyncedToFile] = useState(0);

  const sdkRef = useRef<PenSdk | null>(null);
  const controllerRef = useRef<any>(null);
  const macRef = useRef<string | null>(null);
  const infoRef = useRef<any>(null);
  const clockPhaseRef = useRef<"first" | "awaiting_auth" | "resetting" | "after" | "done">("first");
  const connectionIdRef = useRef<string | null>(null);
  const changingRef = useRef(false);
  const pwdTimerRef = useRef<number | null>(null);
  const readingIdRef = useRef<string | null>(null);
  const passwordSetRef = useRef(false);
  const targetRef = useRef<InkTarget>(target);
  const genRef = useRef(0);
  const pagesRef = useRef(new Map<string, LivePage>());
  const currentRef = useRef<{ key: string; stroke: PendingStroke; t0: number } | null>(null);
  const activeKeyRef = useRef<string | null>(null);
  const lastLiveAtRef = useRef<number | null>(null);
  const holdRef = useRef<null | "password" | "same_meeting">(null);
  const heldRef = useRef<HeldDot[]>([]);
  const offlineRef = useRef<{ notes: any[]; index: number; strokes: Map<string, PendingStroke[]>; saved: number; failed: boolean } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (target.meetingSessionId && !targetRef.current.meetingSessionId && liveInto === "meeting") {
      targetRef.current = { ...targetRef.current, meetingSessionId: target.meetingSessionId };
    }
  }, [target.meetingSessionId, liveInto]);

  // Messages to the fee earner, newest first, without repeating the same one while it retries.
  const say = useCallback((text: string, tone?: Line["tone"]) => {
    setLines((l) => (l[0]?.text === text ? l : [{ text, tone }, ...l].slice(0, 6)));
  }, []);
  const sayError = useCallback((error: unknown, fallback: string) => say(getApiErrorMessage(error, fallback), "bad"), [say]);

  const adoptSession = useCallback(
    (p: { meetingSessionId: string | null; caseId: string | null; meetingImportId?: string | null }) => {
      if (p.meetingSessionId && !p.meetingImportId && p.meetingSessionId !== targetRef.current.meetingSessionId) {
        targetRef.current = { caseId: p.caseId, meetingSessionId: p.meetingSessionId };
        onSession?.(p.meetingSessionId);
      }
    },
    [onSession],
  );

  // ---- drawing the page being written ----
  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const w = canvas.clientWidth || 480;
    const h = Math.round((w * PAGE_UNITS_H) / PAGE_UNITS_W);
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.height = `${h}px`;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#FFFDF8";
    ctx.fillRect(0, 0, w, h);
    const page = activeKeyRef.current ? pagesRef.current.get(activeKeyRef.current) : null;
    const strokes = page ? [...page.strokes] : [];
    if (currentRef.current && currentRef.current.key === activeKeyRef.current) strokes.push(currentRef.current.stroke);
    drawStrokes(ctx, strokes, w, "#2E221B");
  }, []);

  // ---- live pages ----
  const ensureLivePage = useCallback(
    (page: LivePage) => {
      if (page.id) return Promise.resolve(page.id);
      page.opening ??= inkApi
        .open(targetRef.current, "neolab_live", { macAddress: macRef.current ?? undefined, connectionId: connectionIdRef.current ?? undefined })
        .then((p) => {
        page.id = p.id;
        adoptSession(p);
        return p.id;
      });
      page.opening.catch(() => (page.opening = null));
      return page.opening;
    },
    [adoptSession],
  );

  const flushLive = useCallback(async () => {
    for (const page of Array.from(pagesRef.current.values())) {
      if (page.queue.length === 0) continue;
      const batch = page.queue.splice(0, MAX_STROKES_PER_BATCH);
      try {
        const id = await ensureLivePage(page);
        await inkApi.sendStrokes(id, batch);
      } catch (error) {
        page.queue.unshift(...batch); // kept, and tried again
        sayError(error, "Pen writing is not saved yet. LegalNote keeps trying.");
      }
    }
  }, [ensureLivePage, sayError]);

  useEffect(() => {
    const id = window.setInterval(() => void flushLive(), FLUSH_MS);
    return () => window.clearInterval(id);
  }, [flushLive]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (heldRef.current.length) e.preventDefault();
      for (const p of Array.from(pagesRef.current.values())) if (p.queue.length || p.strokes.length) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  /** Seal every live page written so far. Returns false if something could not be saved yet. */
  const sealLive = useCallback(async (): Promise<number | false> => {
    await flushLive();
    let saved = 0;
    for (const page of Array.from(pagesRef.current.values())) {
      if (page.strokes.length === 0) continue;
      if (page.queue.length || !page.id) {
        say("Some pen writing has not reached LegalNote yet. Check your connection; LegalNote keeps trying.", "bad");
        return false;
      }
      try {
        await inkApi.close(page.id, renderPagePng(page.strokes));
        saved++;
      } catch (error) {
        sayError(error, "A pen page could not be sealed. Your writing is kept; try Save pen pages again.");
        return false;
      }
    }
    pagesRef.current.clear();
    activeKeyRef.current = null;
    setLivePageCount(0);
    redraw();
    queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0] ?? "").includes("/ink") });
    return saved;
  }, [flushLive, redraw, say, sayError]);

  const handleDot = useCallback(
    (dot: any, receivedAt: number) => {
      const ref = pageRefOf(dot?.pageInfo);
      if (dot?.dotType === 2 || !isWritingDot(dot) || !ref) {
        // Pen up (or a dot that is not writing): finish the stroke in progress.
        if (dot?.dotType === 2 && currentRef.current) {
          const { key, stroke } = currentRef.current;
          currentRef.current = null;
          const page = pagesRef.current.get(key);
          if (page && stroke.p.length) {
            page.strokes.push(stroke);
            page.queue.push(stroke);
          }
          redraw();
        }
        return;
      }
      const key = `${genRef.current}:${ref}`;
      let page = pagesRef.current.get(key);
      if (!page) {
        page = { key, id: null, opening: null, strokes: [], queue: [] };
        pagesRef.current.set(key, page);
        setLivePageCount(pagesRef.current.size);
        void ensureLivePage(page).catch((error) => sayError(error, "The page could not be started. Your writing is kept and LegalNote keeps trying."));
      }
      activeKeyRef.current = key;
      const [x, y] = ncodeToPage(dot.x, dot.y);
      const penTs = Number(dot.timeStamp) || receivedAt;
      if (!currentRef.current || currentRef.current.key !== key) {
        // Live pen writing is timed by when LegalNote receives it, like writing on the screen.
        currentRef.current = { key, t0: penTs, stroke: { d: receivedAt, p: [] } };
      }
      const cur = currentRef.current;
      cur.stroke.p.push([x, y, penPressure(dot.f), Math.max(0, penTs - cur.t0)]);
      lastLiveAtRef.current = receivedAt;
      redraw();
    },
    [ensureLivePage, redraw, sayError],
  );

  const onDot = useCallback(
    (_mac: string, dot: any) => {
      const receivedAt = Date.now();
      // Held while a password is being set or while LegalNote asks if it is the same meeting:
      // nothing is lost, and nothing goes anywhere until the fee earner answers.
      if (holdRef.current) {
        heldRef.current.push({ dot, receivedAt });
        return;
      }
      const startingStroke = !currentRef.current && isWritingDot(dot);
      const last = lastLiveAtRef.current;
      if (startingStroke && last !== null && receivedAt - last >= SAME_MEETING_CHECK_MS && pagesRef.current.size > 0) {
        if (hasMeeting(targetRef.current)) {
          holdRef.current = "same_meeting";
          heldRef.current.push({ dot, receivedAt });
          setAskSame({ minutes: Math.round((receivedAt - last) / 60_000) });
          return;
        }
        // Writing into Unfiled pages: a long pause simply starts separate pages.
        genRef.current++;
      }
      handleDot(dot, receivedAt);
    },
    [handleDot],
  );

  const releaseHeld = useCallback(() => {
    holdRef.current = null;
    const held = heldRef.current.splice(0);
    for (const h of held) handleDot(h.dot, h.receivedAt);
  }, [handleDot]);

  const answerSame = async (same: boolean) => {
    if (same) {
      setAskSame(null);
      releaseHeld();
      return;
    }
    // A different meeting: seal what was written for the first one, then send the rest to
    // Unfiled pages, where the fee earner files it to the right meeting.
    const sealed = await sealLive();
    if (sealed === false) return; // still holding; the fee earner can answer again
    genRef.current++;
    targetRef.current = {};
    setLiveInto("unfiled");
    setAskSame(null);
    releaseHeld();
    say("Writing from now on goes to Unfiled pages, for you to file to the right meeting.", "ok");
  };

  const finishLive = async () => {
    const saved = await sealLive();
    if (saved) say(`${saved} pen page${saved === 1 ? "" : "s"} sealed. LegalNote is reading ${saved === 1 ? "it" : "them"} now.`, "ok");
  };

  // ---- pages from the pen's memory ----
  const saveOfflineNote = useCallback(async () => {
    const run = offlineRef.current;
    const mac = macRef.current;
    const connectionId = connectionIdRef.current;
    if (!run || !mac || !connectionId) return;
    const conn = { macAddress: mac, connectionId };
    setSyncing((s) => (s ? { ...s, saving: true } : s));
    const note = run.notes[run.index];
    let allSaved = true;
    for (const [ref, strokes] of Array.from(run.strokes.entries())) {
      try {
        const keys = strokes.map(strokeKey);
        const byKey = new Map(keys.map((k, i) => [k, strokes[i]] as const));
        const { blocks } = await penApi.plan(conn, ref, readingIdRef.current, keys.map((key, i) => ({ key, d: strokes[i].d })));
        for (const block of blocks) {
          const part = block.keys.map((k) => byKey.get(k)).filter((s): s is PendingStroke => !!s);
          if (part.length === 0) continue;
          const page = await penApi.openOfflinePage(conn, ref, readingIdRef.current, block.suggestion);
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
        sayError(error, "A page from the pen could not be saved. It stays on the pen; bring pages in again to retry.");
      }
    }
    if (allSaved && removeAfter && note) {
      controllerRef.current?.RequestOfflineDelete(note.Section, note.Owner, [note.Note]);
    }
    run.strokes = new Map();
    run.index++;
    const next = run.notes[run.index];
    if (next) {
      setSyncing((s) => (s ? { ...s, done: run.index, percent: 0, saving: false } : s));
      controllerRef.current?.RequestOfflineData(next.Section, next.Owner, next.Note, false, []);
      return;
    }
    setSyncing(null);
    offlineRef.current = null;
    queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0] ?? "").includes("/ink") });
    setSyncedToFile((n) => n + run.saved);
    if (run.saved) {
      say(
        `${run.saved} page${run.saved === 1 ? "" : "s"} brought in and sealed. ${run.saved === 1 ? "It waits" : "They wait"} in Unfiled pages for you to confirm the meeting.`,
        "ok",
      );
    } else if (!run.failed) {
      say("Nothing new on the pen.", "ok");
    }
  }, [removeAfter, say, sayError]);

  const startSync = () => {
    if (!controllerRef.current) return;
    offlineRef.current = { notes: [], index: 0, strokes: new Map(), saved: 0, failed: false };
    setSyncing({ done: 0, total: 0, percent: 0, saving: false });
    controllerRef.current.RequestOfflineNoteList(0, 0);
  };

  // ---- the pen's messages ----
  const onMessage = useCallback(
    async (mac: string, type: number, args: any) => {
      const T = sdkRef.current?.PenMessageType;
      const PenHelper = sdkRef.current?.PenHelper;
      if (!T || !PenHelper) return;
      const controller = PenHelper.getPenByMacAddress?.(mac) || controllerRef.current;
      controllerRef.current = controller;
      const readAt = Date.now();

      try {
        switch (type) {
          case T.PEN_CONNECTION_SUCCESS:
            infoRef.current = controller?.info ?? null;
            macRef.current = String(controller?.info?.MacAddress || mac || "").toLowerCase();
            clockPhaseRef.current = "first";
            setClockDone(false);
            setPhase("connected");
            say(`Connected to ${controller?.info?.SubName || controller?.info?.DeviceName || "the pen"}.`);
            break;

          case T.PEN_SETTING_INFO: {
            const info = infoRef.current ?? controller?.info;
            // On connecting, "Locked" is the pen itself saying it demands a password.
            if (clockPhaseRef.current === "first") passwordSetRef.current = !!args?.Locked;
            setFacts({
              name: info?.SubName || info?.DeviceName || "Smartpen",
              battery: typeof args?.Battery === "number" ? args.Battery : null,
              memory: typeof args?.UsedMem === "number" ? args.UsedMem : null,
              passwordSet: passwordSetRef.current,
            });
            const macAddress = macRef.current;
            const penClock = Number(args?.TimeStamp);
            if (!macAddress || !Number.isFinite(penClock)) break;
            if (clockPhaseRef.current === "first") {
              // Register, then read the clock BEFORE anything sets it: that reading times the pages
              // already on the pen. Only then set the clock.
              try {
                const reg = await penApi.register(info, passwordSetRef.current ? "pen_asked" : "none");
                connectionIdRef.current = reg.connectionId;
              } catch (error) {
                sayError(error, "This pen could not be registered to you.");
                if (controller) PenHelper.disconnect(controller);
                return;
              }
              if (!passwordSetRef.current) holdRef.current = "password";
              const { reading, consistentWithHistory } = await penApi.clock(macAddress, penClock, "on_connect", readAt);
              readingIdRef.current = reading.id;
              setClock({ offsetMs: reading.offsetMs, afterResetMs: null, consistent: consistentWithHistory });
              if (consistentWithHistory === false) {
                say("The pen's clock moved since it was last checked. Pages on it will be marked as not verified.", "warn");
              }
              // A locked pen only takes settings once unlocked: set its clock after the password.
              if (args?.Locked) {
                clockPhaseRef.current = "awaiting_auth";
              } else {
                clockPhaseRef.current = "resetting";
                controller?.SetRtcTime();
              }
            } else if (clockPhaseRef.current === "after") {
              const { reading } = await penApi.clock(macAddress, penClock, "after_reset", readAt);
              setClock((c) => (c ? { ...c, afterResetMs: reading.offsetMs } : c));
              clockPhaseRef.current = "done";
              setClockDone(true);
            }
            break;
          }

          case T.PEN_SETUP_SUCCESS:
            if (clockPhaseRef.current === "resetting") {
              clockPhaseRef.current = "after";
              controller?.RequestPenStatus();
            }
            break;
          case T.PEN_SETUP_FAILURE:
            if (clockPhaseRef.current === "resetting") {
              clockPhaseRef.current = "done";
              setClockDone(true);
              say("The pen's clock could not be set. Its error was measured, so pages are still timed correctly.", "warn");
            }
            break;

          case T.PEN_PASSWORD_REQUEST:
            setPhase("locked");
            setUnlock({ tries: Number(args?.RetryCount) || 0, max: Number(args?.ResetCount) || 10 });
            break;

          case T.PEN_AUTHORIZED:
            setPhase("ready");
            setUnlock(null);
            if (clockPhaseRef.current === "awaiting_auth") {
              clockPhaseRef.current = "resetting";
              controller?.SetRtcTime();
            }
            break;

          case T.PASSWORD_SETUP_SUCCESS: {
            if (pwdTimerRef.current) window.clearTimeout(pwdTimerRef.current);
            const changed = changingRef.current;
            changingRef.current = false;
            setPwd({ a: "", b: "", busy: false });
            setChange(null);
            if (args?.UsingPassword === false) {
              // The password was switched off on the pen (not from LegalNote): stop until one is set.
              passwordSetRef.current = false;
              holdRef.current = "password";
              setFacts((f) => (f ? { ...f, passwordSet: false } : f));
              try {
                const reg = await penApi.register(infoRef.current, "none");
                connectionIdRef.current = reg.connectionId;
              } catch {
                connectionIdRef.current = null;
              }
              say("The pen no longer has a password. Set one to keep using it.", "warn");
              break;
            }
            passwordSetRef.current = true;
            setFacts((f) => (f ? { ...f, passwordSet: true } : f));
            try {
              const reg = await penApi.register(infoRef.current, changed ? "changed" : "set_now");
              connectionIdRef.current = reg.connectionId;
              say(
                changed
                  ? "Pen password changed. Use the new one from now on."
                  : "Pen password set. The pen asks for it each time it connects; keep it somewhere safe.",
                "ok",
              );
              if (holdRef.current === "password") releaseHeld();
            } catch (error) {
              sayError(error, "The password was set on the pen, but LegalNote could not record it. Disconnect and connect again.");
            }
            break;
          }
          case T.PASSWORD_SETUP_FAILURE:
            if (pwdTimerRef.current) window.clearTimeout(pwdTimerRef.current);
            setPwd((p) => ({ ...p, busy: false }));
            setChange((c) => (c ? { ...c, busy: false } : c));
            say(
              changingRef.current
                ? "The pen did not accept the change. Check the current password; nothing was changed."
                : "The pen did not accept that password. Try again.",
              "bad",
            );
            changingRef.current = false;
            break;
          case T.PEN_ILLEGAL_PASSWORD_0000:
            if (pwdTimerRef.current) window.clearTimeout(pwdTimerRef.current);
            setPwd((p) => ({ ...p, busy: false }));
            setChange((c) => (c ? { ...c, busy: false } : c));
            changingRef.current = false;
            say("0000 cannot be used. Choose different digits.", "bad");
            break;

          case T.PEN_DISCONNECTED: {
            setPhase("idle");
            connectionIdRef.current = null;
            const wasSyncing = !!offlineRef.current;
            setSyncing(null);
            offlineRef.current = null;
            say(
              wasSyncing
                ? "The pen disconnected while bringing pages in. Nothing was removed from it; connect again and bring pages in."
                : "The pen disconnected. Writing already received is kept; Save pen pages to seal it.",
              "warn",
            );
            break;
          }

          case T.OFFLINE_DATA_NOTE_LIST: {
            const run = offlineRef.current;
            if (!run) break;
            run.notes = Array.isArray(args) ? args : [];
            if (run.notes.length === 0) {
              offlineRef.current = null;
              setSyncing(null);
              say("Nothing stored on the pen.", "ok");
              break;
            }
            setSyncing({ done: 0, total: run.notes.length, percent: 0, saving: false });
            const n = run.notes[0];
            controller?.RequestOfflineData(n.Section, n.Owner, n.Note, false, []);
            break;
          }
          case T.OFFLINE_DATA_SEND_SUCCESS: {
            const run = offlineRef.current;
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
            setSyncing((s) => (s ? { ...s, percent } : s));
            // 100: the pen has sent the whole notebook; give the last part a moment to be read.
            if (percent >= 100 && offlineRef.current) window.setTimeout(() => void saveOfflineNote(), 500);
            break;
          }
          case T.OFFLINE_DATA_SEND_FAILURE:
            setSyncing(null);
            offlineRef.current = null;
            say("The pen could not send its pages. They stay on the pen; try again.", "bad");
            break;
          case T.OFFLINE_DATA_DELETE_RESPONSE:
            if (args?.Result === false) say("Saved pages could not be removed from the pen. They are safe in LegalNote; remove them next time.", "warn");
            break;
          default:
            break;
        }
      } catch (error) {
        sayError(error, "Something went wrong talking to the pen. Disconnect and connect again.");
      }
    },
    [releaseHeld, saveOfflineNote, say, sayError],
  );

  // Keep the SDK's (global) callbacks pointed at the latest handlers.
  useEffect(() => {
    const s = sdkRef.current;
    if (!s) return;
    s.PenHelper.dotCallback = onDot;
    s.PenHelper.messageCallback = onMessage;
  }, [onDot, onMessage, phase]);

  const connect = async () => {
    if (!bluetoothAvailable()) return;
    setPhase("loading");
    try {
      const s = await loadPenSdk();
      sdkRef.current = s;
      s.PenHelper.dotCallback = onDot;
      s.PenHelper.messageCallback = onMessage;
      setPhase("picking");
      await s.PenHelper.scanPen();
      // scanPen returns once the chooser closes; if no pen connected, go back to the start.
      setPhase((p) => (p === "picking" ? "idle" : p));
    } catch (error) {
      setPhase("idle");
      const message = penErrorMessage(error);
      if (message) say(message, "bad");
    }
  };

  const disconnect = () => {
    try {
      if (controllerRef.current) sdkRef.current?.PenHelper?.disconnect(controllerRef.current);
    } catch {
      setPhase("idle"); // already gone
    }
  };

  /** Send a password request to the pen; if it does not answer, say so rather than spin. */
  const sendPassword = (oldOne: string, newOne: string, changing: boolean) => {
    if (!controllerRef.current) return;
    changingRef.current = changing;
    if (pwdTimerRef.current) window.clearTimeout(pwdTimerRef.current);
    pwdTimerRef.current = window.setTimeout(() => {
      setPwd((p) => ({ ...p, busy: false }));
      setChange((c) => (c ? { ...c, busy: false } : c));
      changingRef.current = false;
      say("The pen did not answer. Check it is on and connected, then try again.", "bad");
    }, PASSWORD_WAIT_MS);
    try {
      controllerRef.current.SetPassword(oldOne, newOne);
    } catch (error) {
      if (pwdTimerRef.current) window.clearTimeout(pwdTimerRef.current);
      setPwd((p) => ({ ...p, busy: false }));
      setChange((c) => (c ? { ...c, busy: false } : c));
      changingRef.current = false;
      sayError(error, "The password could not be sent to the pen. Try again.");
    }
  };

  const setPassword = () => {
    setPwd((p) => ({ ...p, busy: true }));
    sendPassword(FACTORY_PASSWORD, pwd.a, false);
  };

  const changePassword = () => {
    if (!change) return;
    setChange({ ...change, busy: true });
    sendPassword(change.old, change.a, true);
  };

  useEffect(() => () => {
    if (pwdTimerRef.current) window.clearTimeout(pwdTimerRef.current);
  }, []);

  if (!access?.enabled) return null;

  const supported = bluetoothAvailable();
  const connected = phase === "connected" || phase === "ready" || phase === "locked";
  const needsPassword = phase === "ready" && facts !== null && !facts.passwordSet;
  const usable = phase === "ready" && !!facts?.passwordSet;
  const writingInto = liveInto === "unfiled" ? "Unfiled pages, for you to file" : targetLabel || "this meeting";

  return (
    <section className="lnw-panel" aria-labelledby="pen-heading" data-testid="panel-pen">
      <div className="lnw-panel-head">
        <div>
          <p className="lnw-cap">Smartpen · testing</p>
          <h2 id="pen-heading" className="lnw-disp lnw-h3">
            Write on <span className="lnw-gilt">paper</span>, kept in LegalNote
          </h2>
        </div>
        {connected ? (
          <button type="button" className="lnw-btn lnw-btn-cream" onClick={disconnect} data-testid="button-pen-disconnect">
            Disconnect
          </button>
        ) : (
          <button type="button" className="lnw-btn" onClick={() => void connect()} disabled={!supported || phase === "loading" || phase === "picking"} data-testid="button-pen-connect">
            <span className="lnw-orb" aria-hidden />
            {phase === "loading" ? "Getting ready…" : phase === "picking" ? "Choose your pen…" : "Connect pen"}
          </button>
        )}
      </div>

      {!supported && (
        <p className="lnw-note lnw-note-warn">
          This browser cannot reach a pen. Use Chrome or Edge on a computer. Safari, Firefox, and any browser on an iPhone or iPad do not allow it. Pages
          written meanwhile stay safely on the pen until you connect from a computer.
        </p>
      )}

      {phase === "idle" && supported && !facts && (
        <p className="lnw-sm">
          Switch the pen on, then Connect pen and choose it in the list. The first time, LegalNote registers the pen to you and asks you to set its password.
        </p>
      )}

      {facts && (
        <dl className="lnw-facts">
          <div><dt>Pen</dt><dd>{facts.name}</dd></div>
          <div><dt>Battery</dt><dd className={facts.battery !== null && facts.battery < 20 ? "lnw-warn" : ""}>{facts.battery ?? "?"}%</dd></div>
          <div>
            <dt>Clock</dt>
            <dd>
              {clock ? (
                <>
                  {fmtOffset(clock.offsetMs)} when connected
                  {clock.afterResetMs !== null ? `, now ${fmtOffset(clock.afterResetMs)}` : clockDone ? "" : ", setting…"}
                </>
              ) : (
                "reading…"
              )}
            </dd>
          </div>
          <div><dt>Password</dt><dd className={facts.passwordSet ? "" : "lnw-warn"}>{facts.passwordSet ? "Set" : "Not set"}</dd></div>
        </dl>
      )}

      {needsPassword && (
        <div className="lnw-note lnw-note-warn" role="alert">
          <p>
            <strong>Set a password to use this pen.</strong> Without one, anyone nearby could connect to it and read pages stored on it. Anything you write
            now is held safely and saved once the password is set.
          </p>
          <div className="lnw-row">
            <input className="lnw-input" type="password" inputMode="numeric" autoComplete="new-password" maxLength={4} placeholder="4 digits" value={pwd.a} onChange={(e) => setPwd({ ...pwd, a: e.target.value.replace(/\D/g, "") })} aria-label="New pen password" />
            <input className="lnw-input" type="password" inputMode="numeric" autoComplete="new-password" maxLength={4} placeholder="Again" value={pwd.b} onChange={(e) => setPwd({ ...pwd, b: e.target.value.replace(/\D/g, "") })} aria-label="New pen password again" />
            <button type="button" className="lnw-btn lnw-btn-cog" disabled={pwd.busy || pwd.a.length !== 4 || pwd.a !== pwd.b || pwd.a === "0000"} onClick={setPassword} data-testid="button-pen-set-password">
              {pwd.busy ? "Setting…" : "Set password"}
            </button>
          </div>
          <p className="lnw-sm">
            {pwd.a.length === 4 && pwd.b.length === 4 && pwd.a !== pwd.b
              ? "The two entries do not match."
              : pwd.a === "0000"
                ? "0000 cannot be used."
                : "Keep it somewhere safe: after too many wrong tries the pen erases what it stores."}
          </p>
        </div>
      )}

      {phase === "locked" && unlock && (
        <div className="lnw-note" role="alert">
          <p>
            Enter the pen&apos;s password. {Math.max(0, unlock.max - unlock.tries)} tries left before the pen erases what it stores.
          </p>
          <div className="lnw-row">
            <input className="lnw-input" type="password" inputMode="numeric" autoComplete="off" maxLength={4} value={unlockValue} onChange={(e) => setUnlockValue(e.target.value.replace(/\D/g, ""))} aria-label="Pen password" />
            <button
              type="button"
              className="lnw-btn"
              disabled={unlockValue.length !== 4}
              onClick={() => {
                controllerRef.current?.InputPassword(unlockValue);
                setUnlockValue("");
              }}
            >
              Unlock
            </button>
          </div>
        </div>
      )}

      {askSame && (
        <div className="lnw-note lnw-note-warn" role="alert" data-testid="pen-same-meeting">
          <p>
            You stopped writing for {askSame.minutes} minutes. Is this still <strong>{targetLabel || "the same meeting"}</strong>? Nothing new is saved until
            you answer.
          </p>
          <div className="lnw-row">
            <button type="button" className="lnw-btn" onClick={() => void answerSame(true)}>
              Yes, same meeting
            </button>
            <button type="button" className="lnw-btn lnw-btn-cream" onClick={() => void answerSame(false)}>
              No, a different meeting
            </button>
          </div>
        </div>
      )}

      {usable && (
        <>
          <p className="lnw-sm">
            Writing now goes into <strong>{writingInto}</strong>.
          </p>
          <div className="lnw-paper">
            <canvas ref={canvasRef} className="lnw-canvas" aria-label="What the pen is writing" data-testid="canvas-pen" />
            {livePageCount === 0 && <p className="lnw-hint">Write in the Ncode notebook. It appears here as you write.</p>}
          </div>
          <div className="lnw-row lnw-row-between">
            <label className="lnw-check">
              <input type="checkbox" checked={removeAfter} onChange={(e) => setRemoveAfter(e.target.checked)} />
              Remove pages from the pen once LegalNote has sealed them
            </label>
            <div className="lnw-row">
              <button type="button" className="lnw-btn lnw-btn-cream" onClick={startSync} disabled={!!syncing || !clockDone} data-testid="button-pen-sync">
                {syncing
                  ? syncing.saving
                    ? "Saving pages…"
                    : `Bringing in pages${syncing.total > 1 ? ` (${syncing.done + 1} of ${syncing.total})` : ""}… ${Math.round(syncing.percent)}%`
                  : "Bring in pages from the pen"}
              </button>
              <button type="button" className="lnw-btn" onClick={() => void finishLive()} disabled={livePageCount === 0} data-testid="button-pen-finish">
                Save pen pages
              </button>
            </div>
          </div>
          <p className="lnw-sm">
            Pages written while the pen was not connected come in to Unfiled pages, split so that no page mixes two meetings, with the meeting they were
            written in suggested for you to confirm.
            {syncedToFile > 0 && (
              <>
                {" "}
                <Link href="/" className="lnw-back">
                  File the {syncedToFile} page{syncedToFile === 1 ? "" : "s"} now
                </Link>
              </>
            )}
          </p>
        </>
      )}

      {usable && !change && (
        <button type="button" className="lnw-back" style={{ background: "none", border: 0, borderBottom: "1px solid var(--hair)", cursor: "pointer" }} onClick={() => setChange({ old: "", a: "", b: "", busy: false })} data-testid="button-pen-change-password">
          Change pen password
        </button>
      )}

      {usable && change && (
        <div className="lnw-note" data-testid="pen-change-password">
          <p>
            <strong>Change the pen&apos;s password.</strong> The pen checks the current one; LegalNote never sees the digits.
          </p>
          <div className="lnw-row">
            <input className="lnw-input" type="password" inputMode="numeric" autoComplete="current-password" maxLength={4} placeholder="Current" value={change.old} onChange={(e) => setChange({ ...change, old: e.target.value.replace(/\D/g, "") })} aria-label="Current pen password" />
            <input className="lnw-input" type="password" inputMode="numeric" autoComplete="new-password" maxLength={4} placeholder="New" value={change.a} onChange={(e) => setChange({ ...change, a: e.target.value.replace(/\D/g, "") })} aria-label="New pen password" />
            <input className="lnw-input" type="password" inputMode="numeric" autoComplete="new-password" maxLength={4} placeholder="Again" value={change.b} onChange={(e) => setChange({ ...change, b: e.target.value.replace(/\D/g, "") })} aria-label="New pen password again" />
            <button type="button" className="lnw-btn lnw-btn-cog" disabled={change.busy || change.old.length !== 4 || change.a.length !== 4 || change.a !== change.b || change.a === "0000" || change.a === change.old} onClick={changePassword} data-testid="button-pen-confirm-change">
              {change.busy ? "Changing…" : "Change password"}
            </button>
            <button type="button" className="lnw-btn lnw-btn-ghost" disabled={change.busy} onClick={() => setChange(null)}>
              Cancel
            </button>
          </div>
          <p className="lnw-sm">
            {change.a.length === 4 && change.b.length === 4 && change.a !== change.b
              ? "The two new entries do not match."
              : change.a === "0000"
                ? "0000 cannot be used."
                : "Forgotten the current one? LegalNote cannot recover it. Bring in your pages before trying, because too many wrong tries make the pen erase what it stores."}
          </p>
        </div>
      )}

      {lines.length > 0 && (
        <ul className="lnw-log" aria-live="polite">
          {lines.map((l, i) => (
            <li key={i} data-tone={l.tone}>
              {l.text}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
