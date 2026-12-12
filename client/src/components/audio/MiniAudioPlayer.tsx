import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { Pause, Play, RotateCcw, RotateCw, X } from "lucide-react";
import { logAuditEvent } from "@/lib/auditLogger";
import { miniAudio, useAttachedAudio, useMiniAudio } from "@/lib/miniAudio";

const SKIP_SECONDS = 15;

function clock(s: number): string {
  if (!isFinite(s) || s < 0) s = 0;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  const mm = h ? String(m).padStart(2, "0") : String(m);
  return `${h ? `${h}:` : ""}${mm}:${String(sec).padStart(2, "0")}`;
}

/** Time, length and playing state of an audio element, kept current from its own events. */
function useAudioState(el: HTMLAudioElement | null) {
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!el) return;
    const sync = () => {
      setTime(el.currentTime);
      if (isFinite(el.duration) && el.duration > 0) setDuration(el.duration);
      setPlaying(!el.paused && !el.ended);
    };
    sync();
    const events = ["timeupdate", "loadedmetadata", "durationchange", "play", "pause", "ended", "seeked"];
    events.forEach((e) => el.addEventListener(e, sync));
    return () => events.forEach((e) => el.removeEventListener(e, sync));
  }, [el]);
  return { time, duration, playing };
}

type Meta = { title?: string; caseId?: string; audioRecordingId?: string; knownDuration?: number };

/** The bar itself: play/pause, skip back and forward, a draggable progress knob, times. */
function PlayerBar({
  el,
  meta,
  shown,
  onClose,
  showMatterLink,
}: {
  el: HTMLAudioElement | null;
  meta: Meta;
  shown: boolean;
  onClose?: () => void;
  showMatterLink: boolean;
}) {
  const { time, duration: elDuration, playing } = useAudioState(el);
  const duration = elDuration || meta.knownDuration || 0;
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragAt, setDragAt] = useState<number | null>(null);

  const log = (eventType: string, metadata: Record<string, unknown>) =>
    void logAuditEvent({
      eventType,
      caseId: meta.caseId,
      audioRecordingId: meta.audioRecordingId,
      metadata: { ...metadata, source: "mini_player" },
      severity: "info",
    });

  const toggle = async () => {
    if (!el) return;
    if (el.paused) {
      try {
        await el.play();
        log("audio_playback_started", { startedAt: el.currentTime, duration: el.duration });
      } catch {
        // The browser refused; the button stays on Play.
      }
    } else {
      el.pause();
      log("audio_playback_paused", { pausedAt: el.currentTime, duration: el.duration });
    }
  };

  const seekTo = (to: number, how: string) => {
    if (!el || !duration) return;
    const target = Math.max(0, Math.min(duration, to));
    log("audio_seeked", { from: el.currentTime, to: target, duration, how });
    el.currentTime = target;
  };

  const fractionAt = (clientX: number) => {
    const r = trackRef.current?.getBoundingClientRect();
    if (!r || !r.width) return 0;
    return Math.max(0, Math.min(1, (clientX - r.left) / r.width));
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!duration) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragAt(fractionAt(e.clientX) * duration);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragAt === null) return;
    setDragAt(fractionAt(e.clientX) * duration);
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragAt === null) return;
    seekTo(fractionAt(e.clientX) * duration, "drag");
    setDragAt(null);
  };

  const at = dragAt ?? time;
  const pct = duration ? Math.min(100, (at / duration) * 100) : 0;
  const matterHref = meta.caseId ? `/case/${meta.caseId}` : null;

  return (
    <div
      className={`ln-above-dock fixed bottom-5 left-1/2 z-40 w-[min(36rem,calc(100vw-8rem))] max-lg:w-[calc(100vw-1.5rem)] -translate-x-1/2 transition-all duration-300 ${
        shown ? "opacity-100 translate-y-0" : "pointer-events-none opacity-0 translate-y-3"
      }`}
      role="region"
      aria-label="Recording player"
      aria-hidden={!shown}
      data-testid="mini-audio-player"
    >
      <div className="rounded-2xl border border-border bg-card px-3 pb-2.5 pt-2 shadow-lg">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => seekTo((el?.currentTime ?? 0) - SKIP_SECONDS, "back_15")}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label={`Back ${SKIP_SECONDS} seconds`}
            data-testid="button-mini-audio-back"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => void toggle()}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground active:scale-95"
            aria-label={playing ? "Pause" : "Play"}
            data-testid="button-mini-audio-toggle"
          >
            {playing ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => seekTo((el?.currentTime ?? 0) + SKIP_SECONDS, "forward_15")}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label={`Forward ${SKIP_SECONDS} seconds`}
            data-testid="button-mini-audio-forward"
          >
            <RotateCw className="h-4 w-4" />
          </button>
          <p className="ml-1 min-w-0 flex-1 truncate text-sm font-medium">{meta.title || "Recording"}</p>
          {showMatterLink && matterHref && (
            <Link href={matterHref} className="shrink-0 text-xs font-medium text-accent hover:underline" data-testid="link-mini-audio-matter">
              Back to matter
            </Link>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
              aria-label="Stop and close"
              data-testid="button-mini-audio-close"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <div className="mt-1.5 flex items-center gap-2.5">
          <span className="w-12 shrink-0 text-right font-mono text-[11px] tabular-nums text-muted-foreground">{clock(at)}</span>
          <div
            ref={trackRef}
            className="group relative h-4 flex-1 cursor-pointer touch-none"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            role="slider"
            tabIndex={0}
            aria-label="Position in the recording"
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.round(at)}
            aria-valuetext={`${clock(at)} of ${clock(duration)}`}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft") seekTo((el?.currentTime ?? 0) - 5, "key");
              if (e.key === "ArrowRight") seekTo((el?.currentTime ?? 0) + 5, "key");
            }}
            data-testid="mini-audio-progress"
          >
            <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-muted" />
            <div className="absolute left-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-primary" style={{ width: `${pct}%` }} />
            <div
              className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card bg-primary shadow transition-transform group-hover:scale-110"
              style={{ left: `${pct}%` }}
              aria-hidden="true"
            />
          </div>
          <span className="w-12 shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">{clock(duration)}</span>
        </div>
      </div>
    </div>
  );
}

/**
 * The recording player at the bottom of the screen, in two cases:
 * - on a page with a full player, whenever that player is scrolled out of view (it works the same
 *   audio, and fades away when the full player is back in view);
 * - after leaving the matter page mid-playback, so the recording carries on.
 */
export function MiniAudioPlayer() {
  const track = useMiniAudio();
  const attached = useAttachedAudio();
  const [location] = useLocation();
  const audioRef = useRef<HTMLAudioElement>(null);
  const [ownEl, setOwnEl] = useState<HTMLAudioElement | null>(null);
  const attachedState = useAudioState(attached?.el ?? null);

  // Carried-on playback: start where the full player stopped.
  useEffect(() => {
    const el = audioRef.current;
    setOwnEl(el);
    if (!track || !el) return;
    const begin = () => {
      el.currentTime = track.startAt;
      void el.play().catch(() => undefined);
    };
    if (el.readyState >= 1) begin();
    else el.addEventListener("loadedmetadata", begin, { once: true });
    return () => el.removeEventListener("loadedmetadata", begin);
  }, [track]);

  // Recordings past retention stop, unless the matter is on litigation hold.
  useEffect(() => {
    if (!track?.expiresAt || track.litigationHold) return;
    const check = () => {
      if (new Date() > track.expiresAt!) {
        audioRef.current?.pause();
        miniAudio.close();
      }
    };
    check();
    const t = setInterval(check, 30_000);
    return () => clearInterval(t);
  }, [track]);

  const onOwnMatter = (caseId?: string) => !!caseId && location.split("?")[0] === `/case/${caseId}`;

  if (track) {
    const stop = () => {
      const el = audioRef.current;
      if (el && !el.paused) {
        el.pause();
        void logAuditEvent({
          eventType: "audio_playback_paused",
          caseId: track.caseId,
          audioRecordingId: track.audioRecordingId,
          metadata: { pausedAt: el.currentTime, duration: el.duration, source: "mini_player" },
          severity: "info",
        });
      }
      miniAudio.close();
    };
    return (
      <>
        <audio
          ref={audioRef}
          src={track.audioUrl}
          preload="metadata"
          onTimeUpdate={(e) => miniAudio.report(e.currentTarget.currentTime, !e.currentTarget.paused)}
          onPause={(e) => miniAudio.report(e.currentTarget.currentTime, false)}
        />
        <PlayerBar
          el={ownEl}
          meta={{ title: track.title, caseId: track.caseId, audioRecordingId: track.audioRecordingId, knownDuration: track.duration }}
          shown
          onClose={stop}
          showMatterLink={!onOwnMatter(track.caseId)}
        />
      </>
    );
  }

  if (!attached) return null;
  // Only once the recording has been started: an untouched player needs no second copy.
  const started = attachedState.playing || attachedState.time > 0;
  return (
    <PlayerBar
      el={attached.el}
      meta={{ title: attached.title, caseId: attached.caseId, audioRecordingId: attached.audioRecordingId, knownDuration: attached.knownDuration }}
      shown={started && !attached.inView}
      showMatterLink={false}
    />
  );
}
