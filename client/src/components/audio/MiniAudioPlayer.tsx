import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { Pause, Play, X } from "lucide-react";
import { logAuditEvent } from "@/lib/auditLogger";
import { miniAudio, useMiniAudio } from "@/lib/miniAudio";

function clock(s: number): string {
  if (!isFinite(s) || s < 0) s = 0;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  const mm = h ? String(m).padStart(2, "0") : String(m);
  return `${h ? `${h}:` : ""}${mm}:${String(sec).padStart(2, "0")}`;
}

/**
 * Bottom mini player: a recording keeps playing while the solicitor moves around the app.
 * On the recording's own matter page the full player takes the place back and this closes.
 */
export function MiniAudioPlayer() {
  const track = useMiniAudio();
  const [location] = useLocation();
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);

  // Start where the full player stopped.
  useEffect(() => {
    const el = audioRef.current;
    if (!track || !el) return;
    setTime(track.startAt);
    setDuration(track.duration ?? 0);
    const begin = () => {
      el.currentTime = track.startAt;
      el.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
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

  if (!track) return null;

  const log = (eventType: string, metadata: Record<string, unknown>) =>
    void logAuditEvent({
      eventType,
      caseId: track.caseId,
      audioRecordingId: track.audioRecordingId,
      metadata: { ...metadata, source: "mini_player" },
      severity: "info",
    });

  const toggle = async () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      try {
        await el.play();
        setPlaying(true);
        log("audio_playback_started", { startedAt: el.currentTime, duration: el.duration });
      } catch {
        setPlaying(false);
      }
    } else {
      el.pause();
      setPlaying(false);
      log("audio_playback_paused", { pausedAt: el.currentTime, duration: el.duration });
    }
  };

  const seek = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = audioRef.current;
    if (!el || !duration) return;
    const r = e.currentTarget.getBoundingClientRect();
    const to = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * duration;
    log("audio_seeked", { from: el.currentTime, to, duration });
    el.currentTime = to;
    setTime(to);
  };

  const stop = () => {
    const el = audioRef.current;
    if (el && !el.paused) {
      el.pause();
      log("audio_playback_paused", { pausedAt: el.currentTime, duration: el.duration });
    }
    miniAudio.close();
  };

  const matterHref = track.caseId ? `/case/${track.caseId}` : null;
  const onOwnMatter = matterHref !== null && location.split("?")[0] === matterHref;
  const pct = duration ? Math.min(100, (time / duration) * 100) : 0;

  return (
    <div
      className="fixed bottom-5 left-1/2 z-40 w-[min(30rem,calc(100vw-8rem))] -translate-x-1/2"
      role="region"
      aria-label="Recording playing"
      data-testid="mini-audio-player"
    >
      <audio
        ref={audioRef}
        src={track.audioUrl}
        preload="metadata"
        onTimeUpdate={(e) => {
          setTime(e.currentTarget.currentTime);
          miniAudio.report(e.currentTarget.currentTime, !e.currentTarget.paused);
        }}
        onLoadedMetadata={(e) => {
          if (isFinite(e.currentTarget.duration) && e.currentTarget.duration > 0) setDuration(e.currentTarget.duration);
        }}
        onPlay={() => setPlaying(true)}
        onPause={(e) => {
          setPlaying(false);
          miniAudio.report(e.currentTarget.currentTime, false);
        }}
        onEnded={() => setPlaying(false)}
      />
      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-lg">
        <div className="flex items-center gap-3 px-3 py-2">
          <button
            type="button"
            onClick={() => void toggle()}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground active:scale-95"
            aria-label={playing ? "Pause" : "Play"}
            data-testid="button-mini-audio-toggle"
          >
            {playing ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{track.title || "Recording"}</p>
            <p className="text-xs tabular-nums text-muted-foreground">
              {clock(time)} / {clock(duration)}
            </p>
          </div>
          {matterHref && !onOwnMatter && (
            <Link href={matterHref} className="shrink-0 text-xs font-medium text-accent hover:underline" data-testid="link-mini-audio-matter">
              Back to matter
            </Link>
          )}
          <button
            type="button"
            onClick={stop}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
            aria-label="Stop and close"
            data-testid="button-mini-audio-close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="h-1.5 cursor-pointer bg-muted" onClick={seek} data-testid="mini-audio-progress">
          <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
        </div>
      </div>
    </div>
  );
}
