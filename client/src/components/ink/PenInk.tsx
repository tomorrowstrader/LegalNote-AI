import { useCallback, useEffect, useRef, useState } from "react";
import { drawPage, drawStrokes, pageBox, PAGE_UNITS_W, type PendingStroke } from "@/lib/ink";
import { penSession } from "@/lib/penSession";
import {
  getInkLook,
  INK_COLOURS,
  INK_WIDTHS,
  inkColourHex,
  inkWidthScale,
  setInkLook,
  subscribeInkLook,
  type InkLook,
} from "@/lib/inkLook";

/** Ink colour and thickness for the live view: how it looks on screen, never the saved page. */
export function InkLookBar() {
  const [look, setLook] = useState<InkLook>(getInkLook);
  useEffect(() => subscribeInkLook(() => setLook(getInkLook())), []);
  return (
    <div
      role="toolbar"
      aria-label="Ink on screen"
      className="flex flex-col items-center gap-1.5 rounded-full border border-[var(--ln-hair-soft,#E8DFD2)] bg-white/80 px-1 py-2"
      data-testid="ink-look-bar"
    >
      {INK_COLOURS.map((c) => (
        <button
          key={c.id}
          type="button"
          title={`${c.label} ink`}
          aria-label={`${c.label} ink`}
          aria-pressed={look.colour === c.id}
          onClick={() => setInkLook({ colour: c.id })}
          className={`h-5 w-5 rounded-full transition-shadow ${look.colour === c.id ? "ring-2 ring-offset-1 ring-[#B08A45]" : "hover:ring-1 hover:ring-[#B08A45]/50"}`}
          style={{ background: c.hex }}
          data-testid={`ink-colour-${c.id}`}
        />
      ))}
      <span className="my-0.5 h-px w-4 bg-[#E3D8C8]" aria-hidden="true" />
      {INK_WIDTHS.map((w) => (
        <button
          key={w.id}
          type="button"
          title={`${w.label} line`}
          aria-label={`${w.label} line`}
          aria-pressed={look.width === w.id}
          onClick={() => setInkLook({ width: w.id })}
          className={`flex h-6 w-6 items-center justify-center rounded-full ${look.width === w.id ? "bg-[#F1E7D6]" : "hover:bg-[#F6EFE4]"}`}
          data-testid={`ink-width-${w.id}`}
        >
          <span className="block w-3.5 rounded-full" style={{ height: Math.round(2.5 * w.scale), background: inkColourHex(look) }} />
        </button>
      ))}
    </div>
  );
}

/** Where to look in "lines" mode: the latest lines, cropped to the writing, at a readable size. */
function linesView(strokes: PendingStroke[], w: number, maxHeight: number) {
  // Fitted to where the writing actually is, never to an assumed sheet: some pen papers report
  // positions outside A4, and cropping to the sheet would draw nothing at all.
  const recent = strokes.slice(-40);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  for (const s of recent) {
    for (const p of s.p) {
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] < minY) minY = p[1];
    }
  }
  let bottom = -Infinity;
  for (const s of strokes.slice(-3)) for (const p of s.p) bottom = Math.max(bottom, p[1]);
  if (!Number.isFinite(minX) || !Number.isFinite(bottom)) return { top: 0, minX: 0, scale: w / PAGE_UNITS_W, height: 0 };
  const span = Math.max(maxX - minX, 1);
  // Never more than about 3x the page; as wide as the writing needs otherwise, with a margin.
  const scale = Math.min(w / 350, (w - 32) / span);
  const pad = 16 / scale;
  minX -= pad;
  bottom += pad;
  const top = Math.max(minY - pad, bottom - maxHeight / scale);
  return { top, minX, scale, height: Math.round((bottom - top) * scale) };
}

/**
 * The page the pen is writing, drawn as it is written. "page" shows the whole sheet; "lines"
 * shows only the latest lines at a readable size, for the slim meeting strip.
 */
export function PenInk({
  mode = "page",
  hint,
  className,
  minHeight = 90,
  maxHeight = 200,
  fill = false,
}: {
  mode?: "page" | "lines";
  hint?: string;
  className?: string;
  /** "lines" mode: the drawing area's height range in pixels. */
  minHeight?: number;
  maxHeight?: number;
  /** "lines" mode: take whatever height the parent gives, showing earlier lines above the latest. */
  fill?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hintRef = useRef<HTMLParagraphElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // The strip lives in its own window: size for that window's screen.
    const view = canvas.ownerDocument.defaultView ?? window;
    const dpr = view.devicePixelRatio || 1;
    const w = canvas.clientWidth || 320;
    const strokes = penSession.activeStrokes();
    const look = getInkLook();
    const colour = inkColourHex(look);
    const widthScale = inkWidthScale(look);
    if (hintRef.current) hintRef.current.style.display = strokes.length ? "none" : "";
    const v = mode === "lines" ? linesView(strokes, w, maxHeight) : null;
    const boxH = fill ? Math.floor(boxRef.current?.clientHeight ?? 0) : 0;
    const h = v
      ? fill && boxH > 0
        ? Math.max(minHeight, boxH)
        : Math.max(minHeight, Math.min(maxHeight, v.height))
      : (() => {
          const box = pageBox(strokes);
          return Math.round((w * box.h) / box.w);
        })();
    // While the writing fits, it starts at the top left like a page; once it outgrows the box,
    // the box follows the latest lines (linesView already anchors those to the bottom).
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.height = `${h}px`;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#FFFDF8";
    ctx.fillRect(0, 0, w, h);
    if (v) {
      ctx.translate(-v.minX * v.scale, -v.top * v.scale);
      drawStrokes(ctx, strokes, PAGE_UNITS_W * v.scale, colour, widthScale);
    } else {
      drawPage(ctx, strokes, w, colour, widthScale);
    }
  }, [mode, minHeight, maxHeight, fill]);

  useEffect(() => {
    redraw();
    const unsub = penSession.subscribeInk(redraw);
    const unsubLook = subscribeInkLook(redraw);
    const view = canvasRef.current?.ownerDocument.defaultView ?? window;
    view.addEventListener("resize", redraw);
    // In fill mode the box's height follows the strip window, so redraw when it changes.
    const RO = (view as typeof window).ResizeObserver;
    const ro = fill && boxRef.current && RO ? new RO(() => redraw()) : null;
    if (ro && boxRef.current) ro.observe(boxRef.current);
    return () => {
      unsub();
      unsubLook();
      view.removeEventListener("resize", redraw);
      ro?.disconnect();
    };
  }, [redraw]);

  return (
    <div
      ref={boxRef}
      className={className ?? "lnw-paper"}
      style={fill ? { position: "relative", flex: "1 1 0", minHeight, overflow: "hidden" } : { position: "relative" }}
    >
      <canvas
        ref={canvasRef}
        style={fill ? { display: "block", width: "100%", position: "absolute", inset: 0 } : { display: "block", width: "100%" }} aria-label="What the pen is writing" data-testid={`canvas-pen-${mode}`} />
      {hint && (
        <p ref={hintRef} className="lnw-hint" style={mode === "lines" ? { fontSize: 17, padding: "12px 16px" } : undefined}>
          {hint}
        </p>
      )}
    </div>
  );
}
