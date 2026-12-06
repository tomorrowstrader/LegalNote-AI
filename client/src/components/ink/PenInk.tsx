import { useCallback, useEffect, useRef } from "react";
import { drawStrokes, PAGE_UNITS_H, PAGE_UNITS_W, type PendingStroke } from "@/lib/ink";
import { penSession } from "@/lib/penSession";

/** Page units shown in "lines" mode: about eight lines of handwriting. */
const LINES_WINDOW = 420;

/** Where to look in "lines" mode: the latest lines, cropped to the writing, at a readable size. */
function linesView(strokes: PendingStroke[], w: number) {
  const recent = strokes.slice(-3);
  let bottom = 0;
  for (const s of recent) for (const p of s.p) bottom = Math.max(bottom, p[1]);
  bottom = Math.min(PAGE_UNITS_H, bottom + 30);
  const top = Math.max(0, bottom - LINES_WINDOW);
  let minX = PAGE_UNITS_W;
  let maxX = 0;
  for (const s of strokes) {
    for (const p of s.p) {
      if (p[1] < top || p[1] > bottom) continue;
      minX = Math.min(minX, p[0]);
      maxX = Math.max(maxX, p[0]);
    }
  }
  if (maxX <= minX) {
    minX = 0;
    maxX = PAGE_UNITS_W;
  }
  minX = Math.max(0, minX - 20);
  maxX = Math.min(PAGE_UNITS_W, maxX + 20);
  // Never smaller than the whole page width, never larger than about 3x.
  const scale = Math.min(w / 350, Math.max(w / PAGE_UNITS_W, w / (maxX - minX)));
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
}: {
  mode?: "page" | "lines";
  hint?: string;
  className?: string;
  /** "lines" mode: the drawing area's height range in pixels. */
  minHeight?: number;
  maxHeight?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hintRef = useRef<HTMLParagraphElement>(null);

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // The strip lives in its own window: size for that window's screen.
    const view = canvas.ownerDocument.defaultView ?? window;
    const dpr = view.devicePixelRatio || 1;
    const w = canvas.clientWidth || 320;
    const strokes = penSession.activeStrokes();
    if (hintRef.current) hintRef.current.style.display = strokes.length ? "none" : "";
    const v = mode === "lines" ? linesView(strokes, w) : null;
    const h = v ? Math.max(minHeight, Math.min(maxHeight, v.height)) : Math.round((w * PAGE_UNITS_H) / PAGE_UNITS_W);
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
      drawStrokes(ctx, strokes, PAGE_UNITS_W * v.scale, "#2E221B");
    } else {
      drawStrokes(ctx, strokes, w, "#2E221B");
    }
  }, [mode, minHeight, maxHeight]);

  useEffect(() => {
    redraw();
    const unsub = penSession.subscribeInk(redraw);
    const view = canvasRef.current?.ownerDocument.defaultView ?? window;
    view.addEventListener("resize", redraw);
    return () => {
      unsub();
      view.removeEventListener("resize", redraw);
    };
  }, [redraw]);

  return (
    <div className={className ?? "lnw-paper"} style={{ position: "relative" }}>
      <canvas ref={canvasRef} style={{ display: "block", width: "100%" }} aria-label="What the pen is writing" data-testid={`canvas-pen-${mode}`} />
      {hint && (
        <p ref={hintRef} className="lnw-hint" style={mode === "lines" ? { fontSize: 15 } : undefined}>
          {hint}
        </p>
      )}
    </div>
  );
}
