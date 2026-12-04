import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getApiErrorMessage } from "@/lib/queryClient";
import { drawStrokes, inkApi, renderPagePng, PAGE_UNITS_H, PAGE_UNITS_W, type InkTarget, type PendingStroke } from "@/lib/ink";
import {
  bluetoothAvailable,
  isWritingDot,
  loadPenSdk,
  offlineStroke,
  pageRefOf,
  penApi,
  penPressure,
  strokeKey,
  type PenSdk,
} from "@/lib/pen";
import { MAX_STROKES_PER_BATCH, ncodeToPage } from "@shared/ink";

const FLUSH_MS = 1500;

type Phase = "idle" | "loading" | "picking" | "connected" | "locked" | "ready";
type LivePage = { ref: string; id: string | null; opening: Promise<string> | null; strokes: PendingStroke[]; queue: PendingStroke[] };
type PenFacts = { name: string; battery: number | null; memory: number | null; passwordSet: boolean };
type Clock = { offsetMs: number; afterResetMs: number | null; consistent: boolean | null };
type Line = { text: string; tone?: "ok" | "warn" | "bad" };

function fmtOffset(ms: number): string {
  const a = Math.abs(ms);
  const sign = ms > 0 ? "fast" : "slow";
  if (a < 1000) return `within ${Math.max(0.1, Math.round(a / 100) / 10)} s`;
  if (a < 60_000) return `${(a / 1000).toFixed(1)} s ${sign}`;
  return `${Math.floor(a / 60_000)} min ${Math.round((a % 60_000) / 1000)} s ${sign}`;
}

/**
 * The NeoLAB smartpen, for accounts allowed to test it. On connect LegalNote registers the pen to
 * the fee earner, reads its clock against server time BEFORE setting it, then sets it. Writing
 * while connected arrives live; pages written away from LegalNote come in from the pen's memory,
 * timed by that first clock reading, and are removed from the pen once sealed.
 */
export function PenPanel({ target, onSession }: { target: InkTarget; onSession?: (sessionId: string) => void }) {
  const { data: access } = useQuery<{ enabled: boolean }>({ queryKey: ["/api/pen/access"] });
  const [phase, setPhase] = useState<Phase>("idle");
  const [facts, setFacts] = useState<PenFacts | null>(null);
  const [clock, setClock] = useState<Clock | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [livePageCount, setLivePageCount] = useState(0);
  const [syncing, setSyncing] = useState<null | { done: number; total: number; percent: number }>(null);
  const [removeAfter, setRemoveAfter] = useState(true);
  const [pwd, setPwd] = useState({ open: false, a: "", b: "" });
  const [unlock, setUnlock] = useState<{ tries: number; max: number } | null>(null);
  const [unlockValue, setUnlockValue] = useState("");

  const sdkRef = useRef<PenSdk | null>(null);
  const controllerRef = useRef<any>(null);
  const macRef = useRef<string | null>(null);
  const infoRef = useRef<any>(null);
  const clockPhaseRef = useRef<"first" | "resetting" | "after" | "done">("first");
  const readingIdRef = useRef<string | null>(null);
  const targetRef = useRef<InkTarget>(target);
  const pagesRef = useRef(new Map<string, LivePage>());
  const currentRef = useRef<{ ref: string; stroke: PendingStroke; t0: number } | null>(null);
  const activeRefRef = useRef<string | null>(null);
  const offlineRef = useRef<{ notes: any[]; index: number; strokes: Map<string, PendingStroke[]>; saved: number } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (target.meetingSessionId && !targetRef.current.meetingSessionId) {
      targetRef.current = { ...targetRef.current, meetingSessionId: target.meetingSessionId };
    }
  }, [target.meetingSessionId]);

  const say = useCallback((text: string, tone?: Line["tone"]) => setLines((l) => [{ text, tone }, ...l].slice(0, 6)), []);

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
    const page = activeRefRef.current ? pagesRef.current.get(activeRefRef.current) : null;
    const strokes = page ? [...page.strokes] : [];
    if (currentRef.current && currentRef.current.ref === activeRefRef.current) strokes.push(currentRef.current.stroke);
    drawStrokes(ctx, strokes, w, "#2E221B");
  }, []);

  // ---- live pages ----
  const ensureLivePage = useCallback(
    (page: LivePage) => {
      if (page.id) return Promise.resolve(page.id);
      page.opening ??= inkApi
        .open(targetRef.current, "neolab_live", { deviceLabel: infoRef.current?.SubName || infoRef.current?.DeviceName || "Smartpen" })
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
        page.queue.unshift(...batch);
        say(getApiErrorMessage(error, "Pen writing not saved yet. Still trying."), "bad");
      }
    }
  }, [ensureLivePage, say]);

  useEffect(() => {
    const id = window.setInterval(() => void flushLive(), FLUSH_MS);
    return () => window.clearInterval(id);
  }, [flushLive]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      for (const p of Array.from(pagesRef.current.values())) if (p.queue.length || (p.strokes.length && p.id)) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const onDot = useCallback(
    (_mac: string, dot: any) => {
      const ref = pageRefOf(dot?.pageInfo);
      if (dot?.dotType === 2 || !isWritingDot(dot) || !ref) {
        // Pen up (or a dot that is not writing): finish the stroke in progress.
        if (dot?.dotType === 2 && currentRef.current) {
          const { ref: r, stroke } = currentRef.current;
          currentRef.current = null;
          const page = pagesRef.current.get(r);
          if (page && stroke.p.length) {
            page.strokes.push(stroke);
            page.queue.push(stroke);
          }
          redraw();
        }
        return;
      }
      let page = pagesRef.current.get(ref);
      if (!page) {
        page = { ref, id: null, opening: null, strokes: [], queue: [] };
        pagesRef.current.set(ref, page);
        setLivePageCount(pagesRef.current.size);
        void ensureLivePage(page).catch((error) => say(getApiErrorMessage(error, "Could not start the page"), "bad"));
      }
      activeRefRef.current = ref;
      const [x, y] = ncodeToPage(dot.x, dot.y);
      const penTs = Number(dot.timeStamp) || Date.now();
      if (!currentRef.current || currentRef.current.ref !== ref) {
        // Live pen writing is timed by when LegalNote receives it, like writing on the screen.
        currentRef.current = { ref, t0: penTs, stroke: { d: Date.now(), p: [] } };
      }
      const cur = currentRef.current;
      cur.stroke.p.push([x, y, penPressure(dot.f), Math.max(0, penTs - cur.t0)]);
      redraw();
    },
    [ensureLivePage, redraw, say],
  );

  const finishLive = async () => {
    await flushLive();
    let saved = 0;
    for (const page of Array.from(pagesRef.current.values())) {
      if (!page.id || page.strokes.length === 0) continue;
      if (page.queue.length) {
        say("Some pen writing has not reached LegalNote yet. Check your connection and try again.", "bad");
        return;
      }
      try {
        await inkApi.close(page.id, renderPagePng(page.strokes));
        saved++;
      } catch (error) {
        say(getApiErrorMessage(error, "A page could not be saved"), "bad");
        return;
      }
    }
    pagesRef.current.clear();
    activeRefRef.current = null;
    setLivePageCount(0);
    redraw();
    if (saved) say(`${saved} pen page${saved === 1 ? "" : "s"} sealed. LegalNote is reading ${saved === 1 ? "it" : "them"} now.`, "ok");
  };

  // ---- pages from the pen's memory ----
  const saveOfflineNote = useCallback(async () => {
    const run = offlineRef.current;
    const mac = macRef.current;
    if (!run || !mac) return;
    const note = run.notes[run.index];
    let allSaved = true;
    for (const [ref, strokes] of Array.from(run.strokes.entries())) {
      try {
        const keys = strokes.map(strokeKey);
        const { known } = await penApi.known(ref, keys);
        const knownSet = new Set(known);
        const fresh = strokes.filter((_s: PendingStroke, i: number) => !knownSet.has(keys[i]));
        if (fresh.length === 0) continue; // already in LegalNote from an earlier sync
        const page = await penApi.openOfflinePage(targetRef.current, mac, ref, readingIdRef.current);
        adoptSession(page);
        for (let i = 0; i < fresh.length; i += MAX_STROKES_PER_BATCH) {
          await inkApi.sendStrokes(page.id, fresh.slice(i, i + MAX_STROKES_PER_BATCH));
        }
        await inkApi.close(page.id, renderPagePng(fresh));
        run.saved++;
      } catch (error) {
        allSaved = false;
        say(getApiErrorMessage(error, `Page ${ref} could not be saved. It stays on the pen.`), "bad");
      }
    }
    if (allSaved && removeAfter && note) {
      controllerRef.current?.RequestOfflineDelete(note.Section, note.Owner, [note.Note]);
    }
    run.strokes = new Map();
    run.index++;
    setSyncing((s) => (s ? { ...s, done: run.index, percent: 0 } : s));
    const next = run.notes[run.index];
    if (next) {
      controllerRef.current?.RequestOfflineData(next.Section, next.Owner, next.Note, false, []);
    } else {
      setSyncing(null);
      offlineRef.current = null;
      say(
        run.saved
          ? `${run.saved} page${run.saved === 1 ? "" : "s"} brought in from the pen and sealed.${allSaved && removeAfter ? " Removed from the pen." : ""}`
          : "Nothing new on the pen.",
        "ok",
      );
    }
  }, [adoptSession, removeAfter, say]);

  const startSync = () => {
    if (!controllerRef.current) return;
    offlineRef.current = { notes: [], index: 0, strokes: new Map(), saved: 0 };
    setSyncing({ done: 0, total: 0, percent: 0 });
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

      switch (type) {
        case T.PEN_CONNECTION_SUCCESS:
          infoRef.current = controller?.info ?? null;
          macRef.current = String(controller?.info?.MacAddress || mac || "").toLowerCase();
          clockPhaseRef.current = "first";
          setPhase("connected");
          say(`Connected to ${controller?.info?.SubName || controller?.info?.DeviceName || "the pen"}.`);
          break;

        case T.PEN_SETTING_INFO: {
          const info = infoRef.current ?? controller?.info;
          setFacts({
            name: info?.SubName || info?.DeviceName || "Smartpen",
            battery: typeof args?.Battery === "number" ? args.Battery : null,
            memory: typeof args?.UsedMem === "number" ? args.UsedMem : null,
            passwordSet: !!args?.Locked,
          });
          const macAddress = macRef.current;
          const penClock = Number(args?.TimeStamp);
          if (!macAddress || !Number.isFinite(penClock)) break;
          try {
            if (clockPhaseRef.current === "first") {
              // Register, then read the clock BEFORE anything sets it: that offset times the pages
              // already on the pen. Only then set the clock.
              await penApi.register(info, !!args?.Locked);
              const { reading, consistentWithHistory } = await penApi.clock(macAddress, penClock, "on_connect", readAt);
              readingIdRef.current = reading.id;
              setClock({ offsetMs: reading.offsetMs, afterResetMs: null, consistent: consistentWithHistory });
              say(`Pen clock read: ${fmtOffset(reading.offsetMs)}. Setting it to LegalNote time.`, Math.abs(reading.offsetMs) > 5000 ? "warn" : "ok");
              if (consistentWithHistory === false) say("The pen clock moved since its last check. Pages on it will be marked as not verified.", "warn");
              clockPhaseRef.current = "resetting";
              controller?.SetRtcTime();
            } else if (clockPhaseRef.current === "after") {
              const { reading } = await penApi.clock(macAddress, penClock, "after_reset", readAt);
              setClock((c) => (c ? { ...c, afterResetMs: reading.offsetMs } : c));
              clockPhaseRef.current = "done";
            }
          } catch (error) {
            say(getApiErrorMessage(error, "The pen could not be checked"), "bad");
            // A pen registered to someone else, or one that could not be checked, is not used.
            if (clockPhaseRef.current === "first" && controller) PenHelper.disconnect(controller);
          }
          break;
        }

        case T.PEN_SETUP_SUCCESS:
          if (clockPhaseRef.current === "resetting") {
            clockPhaseRef.current = "after";
            controller?.RequestPenStatus();
          }
          break;

        case T.PEN_PASSWORD_REQUEST:
          setPhase("locked");
          setUnlock({ tries: Number(args?.RetryCount) || 0, max: Number(args?.ResetCount) || 10 });
          break;

        case T.PEN_AUTHORIZED:
          setPhase("ready");
          setUnlock(null);
          break;

        case T.PASSWORD_SETUP_SUCCESS:
          setPwd({ open: false, a: "", b: "" });
          setFacts((f) => (f ? { ...f, passwordSet: true } : f));
          if (infoRef.current) void penApi.register(infoRef.current, true).catch(() => undefined);
          say("Pen password set. Keep it somewhere safe: the pen asks for it each time it connects.", "ok");
          break;
        case T.PASSWORD_SETUP_FAILURE:
        case T.PEN_ILLEGAL_PASSWORD_0000:
          say("That password was not accepted. Choose 4 digits other than 0000.", "bad");
          break;

        case T.PEN_DISCONNECTED:
          setPhase("idle");
          setSyncing(null);
          offlineRef.current = null;
          say("The pen disconnected. Pages already saved are safe; anything unsent stays on the pen.", "warn");
          break;

        case T.OFFLINE_DATA_NOTE_LIST: {
          const run = offlineRef.current;
          if (!run) break;
          run.notes = Array.isArray(args) ? args : [];
          if (run.notes.length === 0) {
            offlineRef.current = null;
            setSyncing(null);
            say("Nothing stored on the pen.");
            break;
          }
          setSyncing({ done: 0, total: run.notes.length, percent: 0 });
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
          // 100 means the pen has sent the whole note; give the last chunk a moment to be parsed.
          if (percent >= 100 && offlineRef.current) window.setTimeout(() => void saveOfflineNote(), 500);
          break;
        }
        case T.OFFLINE_DATA_SEND_FAILURE:
          setSyncing(null);
          offlineRef.current = null;
          say("The pen could not send its pages. They stay on the pen. Try again.", "bad");
          break;
        default:
          break;
      }
    },
    [saveOfflineNote, say],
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
    } catch (error: any) {
      setPhase("idle");
      if (error?.name !== "NotFoundError") say(error?.message || "The pen could not be connected", "bad");
    }
  };

  const disconnect = () => {
    try {
      if (controllerRef.current) sdkRef.current?.PenHelper?.disconnect(controllerRef.current);
    } catch {
      /* already gone */
    }
  };

  if (!access?.enabled) return null;

  const supported = bluetoothAvailable();
  const connected = phase === "connected" || phase === "ready" || phase === "locked";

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
            {phase === "loading" ? "Loading…" : phase === "picking" ? "Choose your pen…" : "Connect pen"}
          </button>
        )}
      </div>

      {!supported && (
        <p className="lnw-note lnw-note-warn">
          This browser cannot reach a pen. Use Chrome or Edge on a computer. Safari, Firefox and iPhone or iPad browsers do not allow it.
        </p>
      )}

      {facts && (
        <dl className="lnw-facts">
          <div><dt>Pen</dt><dd>{facts.name}</dd></div>
          <div><dt>Battery</dt><dd>{facts.battery ?? "?"}%</dd></div>
          <div>
            <dt>Clock</dt>
            <dd>
              {clock ? (
                <>
                  {fmtOffset(clock.offsetMs)} when connected
                  {clock.afterResetMs !== null ? `, now ${fmtOffset(clock.afterResetMs)}` : ", setting…"}
                </>
              ) : (
                "reading…"
              )}
            </dd>
          </div>
          <div><dt>Password</dt><dd className={facts.passwordSet ? "" : "lnw-warn"}>{facts.passwordSet ? "Set" : "None"}</dd></div>
        </dl>
      )}

      {facts && !facts.passwordSet && phase === "ready" && (
        <div className="lnw-note lnw-note-warn">
          <p>
            This pen has no password, so anyone nearby could connect to it and read pages stored on it. Set one before using it for client work.
          </p>
          {pwd.open ? (
            <div className="lnw-row">
              <input className="lnw-input" inputMode="numeric" maxLength={4} placeholder="4 digits" value={pwd.a} onChange={(e) => setPwd({ ...pwd, a: e.target.value.replace(/\D/g, "") })} aria-label="New pen password" />
              <input className="lnw-input" inputMode="numeric" maxLength={4} placeholder="Again" value={pwd.b} onChange={(e) => setPwd({ ...pwd, b: e.target.value.replace(/\D/g, "") })} aria-label="New pen password again" />
              <button
                type="button"
                className="lnw-btn lnw-btn-cog"
                disabled={pwd.a.length !== 4 || pwd.a !== pwd.b || pwd.a === "0000"}
                onClick={() => controllerRef.current?.SetPassword("", pwd.a)}
              >
                Set password
              </button>
            </div>
          ) : (
            <button type="button" className="lnw-btn lnw-btn-cream" onClick={() => setPwd({ open: true, a: "", b: "" })}>
              Set a pen password
            </button>
          )}
        </div>
      )}

      {phase === "locked" && unlock && (
        <div className="lnw-note">
          <p>
            Enter the pen&apos;s password. {unlock.max - unlock.tries} tries left: after that the pen erases what it stores.
          </p>
          <div className="lnw-row">
            <input className="lnw-input" inputMode="numeric" maxLength={4} value={unlockValue} onChange={(e) => setUnlockValue(e.target.value.replace(/\D/g, ""))} aria-label="Pen password" />
            <button type="button" className="lnw-btn" disabled={unlockValue.length !== 4} onClick={() => { controllerRef.current?.InputPassword(unlockValue); setUnlockValue(""); }}>
              Unlock
            </button>
          </div>
        </div>
      )}

      {phase === "ready" && (
        <>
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
              <button type="button" className="lnw-btn lnw-btn-cream" onClick={startSync} disabled={!!syncing} data-testid="button-pen-sync">
                {syncing ? `Bringing in pages${syncing.total ? ` ${syncing.done + 1} of ${syncing.total}` : ""}… ${Math.round(syncing.percent)}%` : "Bring in pages from the pen"}
              </button>
              <button type="button" className="lnw-btn" onClick={() => void finishLive()} disabled={livePageCount === 0} data-testid="button-pen-finish">
                Save pen pages
              </button>
            </div>
          </div>
        </>
      )}

      {lines.length > 0 && (
        <ul className="lnw-log" aria-live="polite">
          {lines.map((l, i) => (
            <li key={i} data-tone={l.tone}>{l.text}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
