import { useEffect, useRef, useState, Children, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  BatteryLow,
  Check,
  CloudUpload,
  GripHorizontal,
  Loader2,
  Mic,
  Minimize2,
  Shield,
  Video,
  WifiOff,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { RecordingSyncIndicator } from "@/components/RecordingSyncIndicator";
import { registerCapturePanel } from "@/lib/meetingNotices";

export type ControlCenterTone =
  | "recording"
  | "countdown"
  | "live"
  | "processing"
  | "warning";

export interface RecordingControlCenterSafeguards {
  protected?: boolean;
  online?: boolean;
  isUploading?: boolean;
  chunksUploaded?: number;
  pendingChunks?: number;
  lastSyncTime?: Date | null;
  showChunkStatus?: boolean;
}

export interface RecordingControlCenterAlerts {
  isSilent?: boolean;
  batteryLevel?: number | null;
}

/** Where the panel sits on a desktop screen. Phones always use the bottom, above the tab bar. */
export type ControlCenterCorner = "top-right" | "top-left" | "bottom-right" | "bottom-left";

const CORNER_CLASSES: Record<ControlCenterCorner, string> = {
  // Top corners sit below the site header; bottom-left clears the pen button.
  "top-right": "lg:top-24 lg:bottom-auto lg:right-5",
  "top-left": "lg:top-24 lg:bottom-auto lg:left-5 lg:right-auto",
  "bottom-right": "lg:bottom-5 lg:right-5",
  "bottom-left": "lg:bottom-24 lg:left-5 lg:right-auto",
};

/** The panel never runs off screen: the body scrolls inside it instead. */
const CORNER_MAX_HEIGHT: Record<ControlCenterCorner, string> = {
  "top-right": "lg:max-h-[calc(100dvh-7.25rem)]",
  // Stops above the pen button at the bottom left.
  "top-left": "lg:max-h-[calc(100dvh-12rem)]",
  "bottom-right": "lg:max-h-[calc(100dvh-2.5rem)]",
  "bottom-left": "lg:max-h-[calc(100dvh-7.25rem)]",
};

const NOTICE_PILL: Record<"info" | "done" | "action" | "error", string> = {
  info: "border-border bg-muted text-foreground",
  done: "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
  action: "border-amber-500/40 bg-amber-500/15 text-amber-900 dark:text-amber-200",
  error: "border-destructive/30 bg-destructive/10 text-destructive",
};
const NOTICE_TEXT: Record<"info" | "done" | "action" | "error", string> = {
  info: "text-foreground",
  done: "text-emerald-700 dark:text-emerald-300",
  action: "text-amber-800 dark:text-amber-300",
  error: "text-destructive",
};

const CORNERS: ControlCenterCorner[] = ["top-right", "top-left", "bottom-right", "bottom-left"];

function readCorner(key: string | undefined, fallback: ControlCenterCorner): ControlCenterCorner {
  if (!key || typeof window === "undefined") return fallback;
  try {
    const saved = window.localStorage.getItem(`ln-control-center-corner:${key}`);
    return CORNERS.includes(saved as ControlCenterCorner) ? (saved as ControlCenterCorner) : fallback;
  } catch {
    return fallback;
  }
}

function saveCorner(key: string | undefined, corner: ControlCenterCorner) {
  if (!key || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`ln-control-center-corner:${key}`, corner);
  } catch {
    // Storage blocked: the corner holds for this page only.
  }
}

/** Keyboard moves between corners: left/right swaps side, up/down swaps top and bottom. */
function cornerAfterKey(corner: ControlCenterCorner, key: string): ControlCenterCorner | null {
  const [v, h] = corner.split("-") as ["top" | "bottom", "left" | "right"];
  if (key === "ArrowLeft") return `${v}-left`;
  if (key === "ArrowRight") return `${v}-right`;
  if (key === "ArrowUp") return `top-${h}`;
  if (key === "ArrowDown") return `bottom-${h}`;
  return null;
}

export interface RecordingControlCenterProps {
  tone?: ControlCenterTone;
  statusLabel: string;
  title?: string | null;
  subtitle?: string | null;
  elapsedSeconds?: number;
  countdown?: number | null;
  safeguards?: RecordingControlCenterSafeguards;
  alerts?: RecordingControlCenterAlerts;
  /** Primary control row (Stop, Confirm, Cancel, Open status, etc.) */
  actions?: ReactNode;
  /** Optional expanded body (e.g. meeting notes) */
  children?: ReactNode;
  icon?: "mic" | "video";
  /** Force expanded (e.g. stop confirm pending) */
  forceExpanded?: boolean;
  /** Allow collapse to a compact chip. Default true. */
  collapsible?: boolean;
  defaultCollapsed?: boolean;
  /** Shrink to the chip a few seconds after this turns true (the user can open it again). */
  collapseWhen?: boolean;
  /** Desktop corner before the solicitor moves it. Default bottom-right. */
  defaultCorner?: ControlCenterCorner;
  /** Remember where the solicitor dragged it, under this key. Omit to make the panel fixed. */
  placementKey?: string;
  /** Show it here for now, without changing the remembered corner, and don't let it move. */
  cornerOverride?: ControlCenterCorner | null;
  /** A short line that stands in for the status for a few seconds ("Consent recorded 14:02"). */
  notice?: { id: number; text: string; tone: "info" | "done" | "action" | "error" } | null;
  className?: string;
  "data-testid"?: string;
}

function formatElapsed(seconds: number) {
  const total = Math.max(0, Math.floor(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

const toneStyles: Record<
  ControlCenterTone,
  { pill: string; glow: string; pulse: boolean; chipDot: string }
> = {
  recording: {
    pill: "bg-destructive text-destructive-foreground",
    glow: "from-destructive/15 via-transparent to-transparent",
    pulse: true,
    chipDot: "bg-destructive",
  },
  countdown: {
    pill: "bg-destructive/90 text-destructive-foreground",
    glow: "from-destructive/20 via-transparent to-transparent",
    pulse: true,
    chipDot: "bg-destructive",
  },
  live: {
    pill: "bg-foreground text-background",
    glow: "from-foreground/8 via-transparent to-transparent",
    pulse: false,
    chipDot: "bg-foreground",
  },
  processing: {
    pill: "bg-accent text-accent-foreground",
    glow: "from-accent/20 via-transparent to-transparent",
    pulse: false,
    chipDot: "bg-accent",
  },
  warning: {
    pill: "bg-amber-500/90 text-white",
    glow: "from-amber-500/15 via-transparent to-transparent",
    pulse: true,
    chipDot: "bg-amber-500",
  },
};

/**
 * Bottom-right meeting control center - shared shell for Quick Record,
 * live video bots, and any in-progress capture session.
 *
 * Always opaque (`bg-card`) so theme switches mid-call keep readable contrast.
 */
export default function RecordingControlCenter({
  tone = "recording",
  statusLabel,
  title,
  subtitle,
  elapsedSeconds,
  countdown = null,
  safeguards,
  alerts,
  actions,
  children,
  icon = "mic",
  forceExpanded = false,
  collapsible = true,
  defaultCollapsed = false,
  collapseWhen = false,
  defaultCorner = "bottom-right",
  placementKey,
  cornerOverride = null,
  notice = null,
  className,
  "data-testid": testId = "recording-control-center",
}: RecordingControlCenterProps) {
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  const [savedCorner, setCorner] = useState<ControlCenterCorner>(() => readCorner(placementKey, defaultCorner));
  const corner = cornerOverride ?? savedCorner;
  const movable = !!placementKey && !cornerOverride;
  const panelRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number } | null>(null);

  const moveTo = (next: ControlCenterCorner) => {
    setCorner(next);
    saveCorner(placementKey, next);
  };

  // Drag by the header; let go and it settles into the nearest corner.
  const onHeaderPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!movable || e.button !== 0) return;
    if (!window.matchMedia("(min-width: 1024px)").matches) return;
    const target = e.target as HTMLElement;
    if (!target.closest("[data-drag-handle]") && target.closest("button, a, input, textarea, [role='button']")) return;
    // No text selection while dragging.
    e.preventDefault();
    dragRef.current = { x: e.clientX, y: e.clientY, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onHeaderPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 6) return;
    d.moved = true;
    setDragOffset({ x: dx, y: dy });
  };
  const onHeaderPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (!d?.moved) return;
    const rect = panelRef.current?.getBoundingClientRect();
    setDragOffset(null);
    if (!rect) return;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const v = cy < window.innerHeight / 2 ? "top" : "bottom";
    const h = cx < window.innerWidth / 2 ? "left" : "right";
    moveTo(`${v}-${h}`);
  };
  const styles = toneStyles[tone];
  const Icon = icon === "video" ? Video : Mic;
  const showProtected = safeguards?.protected === true;
  // Show sync chip when uploading, offline, or pending chunks waiting
  const showNetwork =
    !!safeguards?.showChunkStatus &&
    (!!safeguards.isUploading ||
      safeguards.online === false ||
      (safeguards.pendingChunks ?? 0) > 0);
  const showSyncIndicator = !!safeguards?.showChunkStatus;
  const batteryLow =
    alerts?.batteryLevel != null && alerts.batteryLevel < 20
      ? alerts.batteryLevel
      : null;

  const isCollapsed = collapsible && collapsed && !forceExpanded;
  // Conditional `{cond && <Node />}` children are still a truthy array - only count real nodes
  const hasNotepadBody = Children.toArray(children).some(Boolean);
  const displayTitle =
    title?.trim() || (icon === "video" ? "Video meeting" : "Quick Record");
  const timerLabel =
    countdown !== null
      ? String(countdown)
      : typeof elapsedSeconds === "number"
        ? formatElapsed(elapsedSeconds)
        : null;

  useEffect(() => {
    if (forceExpanded) setCollapsed(false);
  }, [forceExpanded]);

  // While this panel is on screen, app pop-ups come in at the top centre, never on top of it.
  useEffect(() => registerCapturePanel(), []);

  useEffect(() => {
    if (!collapseWhen || !collapsible) return;
    const id = window.setTimeout(() => setCollapsed(true), 4000);
    return () => window.clearTimeout(id);
  }, [collapseWhen, collapsible]);

  const chip = (
    <div
      className={cn(
        "fixed bottom-5 right-5 z-[60] max-lg:bottom-[calc(5rem+env(safe-area-inset-bottom,0px))]",
        CORNER_CLASSES[corner],
        "animate-in fade-in-0 zoom-in-95 duration-200",
        className,
      )}
      data-testid={testId}
      data-collapsed="true"
    >
      <button
        type="button"
        onClick={() => setCollapsed(false)}
        className={cn(
          "group flex items-center gap-2.5 rounded-full border border-border bg-card px-3.5 py-2.5",
          "shadow-[0_12px_40px_-18px_rgba(15,18,28,0.55)]",
          "transition-all duration-200 hover:shadow-lg hover:border-border",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        )}
        data-testid="button-expand-control-center"
        aria-label={`Expand ${statusLabel} controls`}
      >
        <span
          className={cn(
            "h-2 w-2 rounded-full shrink-0",
            styles.chipDot,
            styles.pulse && "animate-pulse",
          )}
        />
        {notice ? (
          <span
            key={notice.id}
            className={cn("max-w-[16rem] truncate text-sm font-medium tracking-tight animate-in fade-in-0 slide-in-from-top-1 duration-300", NOTICE_TEXT[notice.tone])}
            role="status"
            data-testid="text-control-center-notice"
          >
            {notice.text}
          </span>
        ) : (
          <span className="text-sm font-medium tracking-tight text-foreground">
            {statusLabel}
          </span>
        )}
        {timerLabel && (
          <span
            className="min-w-[4.5ch] text-right font-mono text-sm font-semibold tabular-nums text-foreground/80"
            data-testid="text-control-center-duration"
          >
            {timerLabel}
          </span>
        )}
        {(alerts?.isSilent || batteryLow != null || showNetwork) && (
          <span className="flex items-center gap-1 text-amber-600 dark:text-amber-400">
            {alerts?.isSilent && <AlertTriangle className="h-3 w-3" />}
            {batteryLow != null && <BatteryLow className="h-3 w-3" />}
            {showNetwork &&
              (safeguards?.isUploading ? (
                <CloudUpload className="h-3 w-3 animate-pulse text-blue-600" />
              ) : (
                <WifiOff className="h-3 w-3" />
              ))}
          </span>
        )}
        {showProtected && !alerts?.isSilent && batteryLow == null && !showNetwork && (
          <Shield className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
        )}
      </button>
    </div>
  );

  const panel = (
    <div
      ref={panelRef}
      className={cn(
        "fixed bottom-5 right-5 z-[60] max-lg:bottom-[calc(5rem+env(safe-area-inset-bottom,0px))]",
        CORNER_CLASSES[corner],
        hasNotepadBody
          ? "w-[min(380px,calc(100vw-1.5rem))]"
          : "w-[min(340px,calc(100vw-1.5rem))]",
        !dragOffset && "animate-in fade-in-0 duration-300",
        !dragOffset && (corner.startsWith("top") ? "lg:slide-in-from-top-3" : "slide-in-from-bottom-3"),
        className,
      )}
      style={dragOffset ? { transform: `translate(${dragOffset.x}px, ${dragOffset.y}px)` } : undefined}
      data-testid={testId}
      data-collapsed="false"
      data-corner={corner}
    >
      <div
        className={cn(
          "relative flex flex-col overflow-hidden rounded-2xl border border-border bg-card",
          "max-h-[calc(100dvh-7rem)]",
          CORNER_MAX_HEIGHT[corner],
          dragOffset && "shadow-2xl ring-1 ring-accent/40",
          "shadow-[0_18px_50px_-20px_rgba(15,18,28,0.55)]",
          hasNotepadBody && "shadow-[0_18px_50px_-18px_rgba(60,35,20,0.35)] dark:shadow-[0_18px_50px_-20px_rgba(15,18,28,0.55)]",
        )}
      >
        <div
          className={cn(
            "pointer-events-none absolute inset-0 bg-gradient-to-br opacity-90",
            styles.glow,
          )}
          aria-hidden
        />
        {hasNotepadBody && (
          <div
            className="pointer-events-none absolute bottom-0 left-0 top-0 w-[3px] bg-accent/70 dark:bg-accent/50"
            aria-hidden
          />
        )}

        <div
          className={cn("relative z-10 shrink-0 p-4 text-foreground", movable && "lg:cursor-grab", dragOffset && "lg:cursor-grabbing select-none")}
          onPointerDown={onHeaderPointerDown}
          onPointerMove={onHeaderPointerMove}
          onPointerUp={onHeaderPointerUp}
          onPointerCancel={() => {
            dragRef.current = null;
            setDragOffset(null);
          }}
          data-testid="control-center-drag-area"
        >
          {movable && (
            <button
              type="button"
              data-drag-handle
              onKeyDown={(e) => {
                const next = cornerAfterKey(corner, e.key);
                if (!next) return;
                e.preventDefault();
                moveTo(next);
              }}
              className="absolute left-1/2 top-1 hidden h-4 w-10 -translate-x-1/2 cursor-grab items-center justify-center rounded-full text-muted-foreground/50 hover:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:flex"
              aria-label="Move this panel to another corner. Drag it, or use the arrow keys."
              title="Drag to any corner"
              data-testid="button-move-control-center"
            >
              <GripHorizontal className="h-3.5 w-3.5" aria-hidden />
            </button>
          )}
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex min-h-[22px] items-center gap-2">
                {notice ? (
                  <span
                    key={notice.id}
                    className={cn(
                      // Wraps rather than cuts off: an instruction must be read whole.
                      "inline-flex max-w-full items-start gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-semibold leading-snug tracking-wide",
                      "animate-in fade-in-0 slide-in-from-top-1 duration-300",
                      NOTICE_PILL[notice.tone],
                    )}
                    role="status"
                    data-testid="text-control-center-notice"
                  >
                    {notice.tone === "done" ? <Check className="mt-px h-3 w-3 shrink-0" /> : <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-current" />}
                    <span>{notice.text}</span>
                  </span>
                ) : (
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-wide",
                    styles.pill,
                    styles.pulse && "animate-pulse",
                  )}
                  data-testid="badge-control-center-status"
                >
                  {tone === "processing" ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <span className="h-1.5 w-1.5 rounded-full bg-current opacity-90" />
                  )}
                  {statusLabel}
                </span>
                )}
                {showProtected && !notice && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span
                        className="inline-flex items-center gap-1 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400"
                        data-testid="indicator-control-center-protected"
                      >
                        <Shield className="h-3 w-3" />
                        Protected
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="top" className="max-w-[240px] text-xs">
                      Safeguards active: tab-close warning, local + cloud chunk backup, and recovery available.
                    </TooltipContent>
                  </Tooltip>
                )}
              </div>
              <div className="mt-2.5 flex items-center gap-2 min-w-0">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium tracking-tight text-foreground">
                    {displayTitle}
                  </p>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {subtitle?.trim() ||
                      (countdown !== null
                        ? "Starting shortly"
                        : tone === "processing"
                          ? "Meeting to Matter in progress"
                          : "Stays on screen while active")}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex shrink-0 flex-col items-end gap-1 pt-0.5">
              {collapsible && (
                <button
                  type="button"
                  onClick={() => setCollapsed(true)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  aria-label="Minimize control center"
                  data-testid="button-collapse-control-center"
                >
                  <Minimize2 className="h-3.5 w-3.5" />
                </button>
              )}
              {countdown !== null ? (
                <p
                  className="min-w-[2ch] text-right font-mono text-3xl font-semibold tabular-nums tracking-tight text-foreground"
                  data-testid="text-control-center-countdown"
                >
                  {countdown}
                </p>
              ) : typeof elapsedSeconds === "number" ? (
                <p
                  className="min-w-[5ch] text-right font-mono text-3xl font-semibold tabular-nums tracking-tight text-foreground"
                  data-testid="text-control-center-duration"
                >
                  {formatElapsed(elapsedSeconds)}
                </p>
              ) : null}
            </div>
          </div>

          {(showNetwork || showSyncIndicator || alerts?.isSilent || batteryLow != null) && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5">

              {showSyncIndicator && (
                <RecordingSyncIndicator
                  isRecording
                  chunksUploaded={safeguards?.chunksUploaded ?? 0}
                  lastSyncTime={safeguards?.lastSyncTime ?? null}
                  networkOnline={safeguards?.online !== false}
                  pendingChunks={safeguards?.pendingChunks ?? 0}
                  className="rounded-full border border-border/60 px-2 py-0.5 text-[11px]"
                />
              )}

              {showNetwork && !showSyncIndicator && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium",
                        safeguards?.isUploading
                          ? "border-blue-500/25 bg-blue-500/10 text-blue-700 dark:text-blue-400"
                          : "border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-400",
                      )}
                      data-testid="indicator-control-center-sync"
                    >
                      {safeguards?.isUploading ? (
                        <CloudUpload className="h-3 w-3 animate-pulse" />
                      ) : (
                        <WifiOff className="h-3 w-3" />
                      )}
                      {safeguards?.isUploading ? "Syncing" : "Offline"}
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="top" className="max-w-[240px] text-xs">
                    {safeguards?.isUploading
                      ? "Uploading the latest audio chunk to secure storage."
                      : "Offline - chunks are saved locally and will upload when you reconnect."}
                  </TooltipContent>
                </Tooltip>
              )}

              {alerts?.isSilent && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span
                      className="inline-flex items-center gap-1 rounded-full border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-400 animate-pulse"
                      data-testid="indicator-control-center-silence"
                    >
                      <AlertTriangle className="h-3 w-3" />
                      Silence
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="top" className="max-w-[240px] text-xs">
                    No audio detected for 30+ seconds. Check your microphone.
                  </TooltipContent>
                </Tooltip>
              )}

              {batteryLow != null && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span
                      className="inline-flex items-center gap-1 rounded-full border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-400"
                      data-testid="indicator-control-center-battery"
                    >
                      <BatteryLow className="h-3 w-3" />
                      {batteryLow}%
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="top" className="max-w-[240px] text-xs">
                    Low battery. Recording remains protected - consider plugging in.
                  </TooltipContent>
                </Tooltip>
              )}
            </div>
          )}

          {actions && <div className="mt-3.5 flex flex-col gap-2">{actions}</div>}
        </div>

        {children && <div className="relative z-10 min-h-0 overflow-y-auto overscroll-contain">{children}</div>}
      </div>
    </div>
  );

  const content = isCollapsed ? chip : panel;
  if (typeof document === "undefined") return content;
  return createPortal(content, document.body);
}

export function ControlCenterActionButton({
  children,
  onClick,
  variant = "default",
  "data-testid": testId,
  className,
  disabled,
}: {
  children: ReactNode;
  onClick: () => void;
  variant?: "default" | "destructive" | "outline" | "confirm";
  pending?: boolean;
  "data-testid"?: string;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <Button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "h-10 w-full gap-2 rounded-xl text-sm font-medium shadow-none",
        variant === "confirm" &&
          "border border-amber-500/40 bg-amber-500/15 text-amber-800 hover:bg-amber-500/25 dark:text-amber-300 animate-pulse",
        className,
      )}
      variant={
        variant === "outline" || variant === "confirm"
          ? "outline"
          : variant === "destructive"
            ? "destructive"
            : "default"
      }
      data-testid={testId}
    >
      {children}
    </Button>
  );
}
