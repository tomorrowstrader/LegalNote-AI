import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { getApiErrorMessage } from "@/lib/queryClient";
import {
  drawStrokes,
  inkApi,
  renderPagePng,
  PAGE_UNITS_H,
  PAGE_UNITS_W,
  type InkTarget,
  type PendingStroke,
} from "@/lib/ink";

const FLUSH_MS = 1500;
const RULE_GAP = 46; // page units between ruled lines

/**
 * A page to write on with a stylus (Apple Pencil or any pen), or a finger if no pen is used.
 * Strokes are sent to LegalNote as they are written, so they are timed by the server on arrival.
 * A page is only created once something is written on it.
 */
export function InkWritingPad({
  target,
  onFinished,
  onSession,
}: {
  target: InkTarget;
  onFinished: (pagesSaved: number) => void;
  /** The session LegalNote made for these pages, when the target had none. */
  onSession?: (sessionId: string) => void;
}) {
  const targetRef = useRef<InkTarget>(target);
  // A session made elsewhere on the page (a photo added first) is used for writing too.
  useEffect(() => {
    if (target.meetingSessionId && !targetRef.current.meetingSessionId) {
      targetRef.current = { ...targetRef.current, meetingSessionId: target.meetingSessionId };
    }
  }, [target.meetingSessionId]);
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokesRef = useRef<PendingStroke[]>([]); // everything on this page, for drawing and the PNG
  const queueRef = useRef<PendingStroke[]>([]); // not yet sent
  const currentRef = useRef<PendingStroke | null>(null);
  const pageIdRef = useRef<string | null>(null);
  const openingRef = useRef<Promise<string> | null>(null);
  const penSeenRef = useRef(false);
  const sendingRef = useRef(false);
  const [pageNumber, setPageNumber] = useState(1);
  const [saved, setSaved] = useState(0);
  const [busy, setBusy] = useState<null | "page" | "finish">(null);
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(null);
  const [hasInk, setHasInk] = useState(false);
  const [width, setWidth] = useState(600);

  // Fit the page to the available width.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.max(280, Math.min(el.clientWidth, 900))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const h = Math.round((width * PAGE_UNITS_H) / PAGE_UNITS_W);
    if (canvas.width !== Math.round(width * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${h}px`;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#FFFDF8";
    ctx.fillRect(0, 0, width, h);
    const k = width / PAGE_UNITS_W;
    ctx.strokeStyle = "rgba(176,138,69,.22)";
    ctx.lineWidth = 1;
    for (let y = RULE_GAP * 2; y < PAGE_UNITS_H; y += RULE_GAP) {
      ctx.beginPath();
      ctx.moveTo(0, y * k);
      ctx.lineTo(width, y * k);
      ctx.stroke();
    }
    ctx.strokeStyle = "rgba(156,107,67,.28)";
    ctx.beginPath();
    ctx.moveTo(90 * k, 0);
    ctx.lineTo(90 * k, h);
    ctx.stroke();
    const all = currentRef.current ? [...strokesRef.current, currentRef.current] : strokesRef.current;
    drawStrokes(ctx, all, width, "#2E221B");
  }, [width]);

  useEffect(() => redraw(), [redraw]);

  const ensurePage = useCallback(async () => {
    if (pageIdRef.current) return pageIdRef.current;
    if (!openingRef.current) {
      openingRef.current = inkApi.open(targetRef.current, "stylus", { deviceLabel: navigator.platform || undefined }).then((p) => {
        pageIdRef.current = p.id;
        // Later pages go to the same session LegalNote made for the first one.
        // (A finished or declined bot meeting also lands in a session rather than the meeting.)
        if (p.meetingSessionId && !p.meetingImportId && p.meetingSessionId !== targetRef.current.meetingSessionId) {
          targetRef.current = { caseId: p.caseId, meetingSessionId: p.meetingSessionId };
          onSession?.(p.meetingSessionId);
        }
        return p.id;
      });
      openingRef.current.catch(() => (openingRef.current = null));
    }
    return openingRef.current;
  }, [onSession]);

  const flush = useCallback(async () => {
    if (sendingRef.current || queueRef.current.length === 0) return;
    sendingRef.current = true;
    const batch = queueRef.current.splice(0, queueRef.current.length);
    try {
      const id = await ensurePage();
      await inkApi.sendStrokes(id, batch);
      setStatus(null);
    } catch (error) {
      queueRef.current.unshift(...batch); // keep it and try again
      setStatus({ text: getApiErrorMessage(error, "Not saved yet. Still trying."), error: true });
    } finally {
      sendingRef.current = false;
    }
  }, [ensurePage]);

  useEffect(() => {
    const id = window.setInterval(() => void flush(), FLUSH_MS);
    return () => window.clearInterval(id);
  }, [flush]);

  // Warn before leaving with writing not yet sent.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (queueRef.current.length || currentRef.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const toPage = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const rect = e.currentTarget.getBoundingClientRect();
    return [((e.clientX - rect.left) / rect.width) * PAGE_UNITS_W, ((e.clientY - rect.top) / rect.height) * PAGE_UNITS_H];
  };
  const pressure = (e: React.PointerEvent) => (e.pointerType === "mouse" || !e.pressure ? 0.5 : e.pressure);

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === "pen") penSeenRef.current = true;
    // Once a pen has been used, ignore the hand resting on the screen.
    if (e.pointerType === "touch" && penSeenRef.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const [x, y] = toPage(e);
    currentRef.current = { d: Date.now(), p: [[x, y, pressure(e), 0]] };
    void ensurePage().catch((error) => setStatus({ text: getApiErrorMessage(error, "Could not start the page"), error: true }));
    redraw();
  };
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const cur = currentRef.current;
    if (!cur) return;
    const events = typeof e.nativeEvent.getCoalescedEvents === "function" ? e.nativeEvent.getCoalescedEvents() : [e.nativeEvent];
    const rect = e.currentTarget.getBoundingClientRect();
    for (const ev of events) {
      const x = ((ev.clientX - rect.left) / rect.width) * PAGE_UNITS_W;
      const y = ((ev.clientY - rect.top) / rect.height) * PAGE_UNITS_H;
      const f = ev.pointerType === "mouse" || !ev.pressure ? 0.5 : ev.pressure;
      cur.p.push([x, y, f, Date.now() - cur.d]);
    }
    redraw();
  };
  const onUp = () => {
    const cur = currentRef.current;
    if (!cur) return;
    currentRef.current = null;
    strokesRef.current.push(cur);
    queueRef.current.push(cur);
    setHasInk(true);
    redraw();
  };

  /** Send what's left, seal the page, and hand its picture over for reading. */
  const closeCurrent = async (): Promise<boolean> => {
    if (strokesRef.current.length === 0) return true;
    await flush();
    if (queueRef.current.length) {
      setStatus({ text: "Some writing has not reached LegalNote yet. Check your connection and try again.", error: true });
      return false;
    }
    const id = pageIdRef.current;
    if (!id) return false;
    await inkApi.close(id, renderPagePng(strokesRef.current));
    setSaved((n) => n + 1);
    return true;
  };

  const newPage = async () => {
    setBusy("page");
    try {
      if (!(await closeCurrent())) return;
      strokesRef.current = [];
      pageIdRef.current = null;
      openingRef.current = null;
      setHasInk(false);
      setPageNumber((n) => n + 1);
      redraw();
      setStatus({ text: "Page saved. This is a new page." });
    } catch (error) {
      setStatus({ text: getApiErrorMessage(error, "The page could not be saved"), error: true });
    } finally {
      setBusy(null);
    }
  };

  const finish = async () => {
    setBusy("finish");
    try {
      const before = saved;
      if (!(await closeCurrent())) return;
      onFinished(before + (strokesRef.current.length ? 1 : 0));
    } catch (error) {
      setStatus({ text: getApiErrorMessage(error, "The page could not be saved"), error: true });
    } finally {
      setBusy(null);
    }
  };

  const undo = () => {
    // Only what has not been sent can be taken back; sent strokes are part of the record.
    const last = queueRef.current.pop();
    if (!last) {
      setStatus({ text: "Writing already saved stays on the page. Cross it out instead." });
      return;
    }
    strokesRef.current = strokesRef.current.filter((s) => s !== last);
    setHasInk(strokesRef.current.length > 0);
    redraw();
  };

  return (
    <div className="lnw-panel" data-testid="ink-writing-pad">
      <div className="lnw-panel-head">
        <div>
          <p className="lnw-cap">
            On this screen · page {pageNumber}
            {saved > 0 ? ` · ${saved} saved` : ""}
          </p>
          <h2 className="lnw-disp lnw-h3">
            Write with a <span className="lnw-gilt">stylus</span>
          </h2>
        </div>
        <div className="lnw-row">
          <button type="button" className="lnw-btn lnw-btn-ghost" onClick={undo} disabled={!hasInk || busy !== null} data-testid="button-ink-undo">
            Undo last stroke
          </button>
          <button type="button" className="lnw-btn lnw-btn-cream" onClick={() => void newPage()} disabled={!hasInk || busy !== null} data-testid="button-ink-new-page">
            {busy === "page" ? <Loader2 className="w-4 h-4 animate-spin" /> : "New page"}
          </button>
          <button type="button" className="lnw-btn" onClick={() => void finish()} disabled={busy !== null} data-testid="button-ink-finish">
            {busy === "finish" ? <Loader2 className="w-4 h-4 animate-spin" /> : "Finish"}
          </button>
        </div>
      </div>
      <div ref={wrapRef} className="w-full flex justify-center">
        <canvas
          ref={canvasRef}
          className="lnw-paper touch-none select-none"
          style={{ touchAction: "none" }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onPointerLeave={(e) => e.buttons === 0 && onUp()}
          aria-label="Writing page"
          data-testid="canvas-ink"
        />
      </div>
      {status && (
        <p className="lnw-status" data-tone={status.error ? "bad" : undefined} role="status" aria-live="polite">
          {status.text}
        </p>
      )}
    </div>
  );
}
