import { useEffect, useRef, useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  estimateRemainingSeconds,
  estimateTranscriptionSeconds,
  formatEtaLabel,
  formatEtaCountdown,
  processingStartStorageKey,
} from "@/lib/processingEta";

// Mirror the real progress values emitted by the server pipeline
// (aiProcessingPipeline.ts) so the creep cap tracks the actual next step. The
// heaviest phase (attendance-note generation) runs while the server reports 40,
// so 40 -> 55 must span a wide range for the bar to keep visibly moving.
const PROCESSING_PROGRESS_MILESTONES = [10, 20, 35, 40, 55, 70, 85, 100];
const INITIAL_PROGRESS = 12;
// Time-based creep: ease toward the cap but never fully stall, so long LLM
// phases still show continuous motion instead of parking at one number.
const CREEP_EASE_PER_SEC = 0.09; // close ~9% of the remaining gap each second
const CREEP_MIN_RATE = 0.5; // ...but always advance at least 0.5%/sec until the cap
// A very long recording's transcription-estimate-based rate can be so slow
// (minutes per visible percent) that the bar looks frozen even though it's
// technically still moving. Guarantee at least one visible percent every
// 75s during that hold so there's always something to see happening.
const LONG_RECORDING_CREEP_FLOOR_SEC_PER_PERCENT = 75;
// Recordings at or above this length get an explicit "this is normal" note
// during the transcription hold, since that's the phase long meetings spend
// the most real time in without the percentage moving much.
const LONG_RECORDING_NOTE_THRESHOLD_SEC = 45 * 60;

function getNextProcessingMilestone(progress: number): number {
  for (const milestone of PROCESSING_PROGRESS_MILESTONES) {
    if (milestone > progress) return milestone;
  }
  return 100;
}

function getProcessingCreepCap(realProgress: number): number {
  if (realProgress >= 100) return 100;
  // During transcription (below doc-gen at 40%), creep toward 39 for visible motion
  if (realProgress < 40) {
    const docGenMilestone = PROCESSING_PROGRESS_MILESTONES.find((m) => m >= 40);
    if (docGenMilestone) return docGenMilestone - 1;
  }
  // Long attendance-note generation sits at server 40 - creep toward 69 so the
  // bar doesn't park at 54%. Do NOT open the gate all the way to 99% here; later
  // phases (client letter at 70) must keep a truthful gap to 100.
  if (realProgress >= 40 && realProgress < 55) {
    return 69;
  }
  let next = getNextProcessingMilestone(realProgress);
  if (next - realProgress <= 5) {
    const further = getNextProcessingMilestone(next);
    if (further > next) next = further;
  }
  return next - 1;
}


/**
 * The server's pipeline step (aiProcessingPipeline.ts currentStep) in plain
 * words for a solicitor. Unknown steps fall through unchanged so a new server
 * message is never hidden.
 */
export function plainProcessingStep(step?: string, documentLabel = "attendance note"): { key: string; label: string } {
  const raw = (step || "").trim();
  const minutes = raw.match(/\(([^)]*min[^)]*)\)/)?.[1];
  const table: [RegExp, string, string][] = [
    [/^Queued/i, "queue", "In the queue, starting shortly"],
    [/^Retrying/i, "retry", "Trying again"],
    [/^Validating uploaded transcript/i, "validate", "Checking the uploaded transcript"],
    [/^Preparing the note from your handwriting/i, "ink", "Reading your handwritten notes"],
    [/^Downloading/i, "fetch", "Fetching the recording"],
    [/^Converting speech/i, "transcribe", "Transcribing and telling the speakers apart"],
    [/^Applying context-aware/i, "correct", "Checking names and legal terms in the transcript"],
    [/^Producing attendance note/i, "note", `Writing the ${documentLabel}`],
    [/^Producing meeting notes|^Producing internal/i, "note", "Writing the meeting notes"],
    [/^Extracting relationship dates/i, "dates", "Noting key dates mentioned in the meeting"],
    [/^Producing client letter/i, "letter", "Writing the client letter"],
    [/^Verifying client letter/i, "verify", "Checking the client letter against the attendance note"],
    [/^Processing complete/i, "done", "Finishing off"],
  ];
  for (const [re, key, label] of table) {
    if (re.test(raw)) return { key, label: minutes ? `${label} (${minutes})` : label };
  }
  if (!raw) return { key: "prep", label: "Getting ready" };
  return { key: raw, label: raw.replace(/\.{2,}$|…$/, "") };
}

const PHASES: { label: string; until: number }[] = [
  { label: "Saving", until: 20 },
  { label: "Transcribing", until: 40 },
  { label: "Producing", until: 85 },
  { label: "Checking", until: 101 },
];

export interface MeetingToMatterProcessingStatusCardProps {
  caseId: string;
  realProgress: number;
  currentStep?: string;
  error?: string;
  sessionExpired?: boolean;
  audioDurationSec?: number | null;
  /** "attendance note" for a client matter, "meeting notes" for a non-client one. */
  documentLabel?: string;
}

/**
 * Isolated so progress creep (rAF) and ETA ticks only re-render this card -
 * not CaseDetail / DocumentViewer - which previously starved click handling
 * on the side menu and top nav during long LLM phases.
 * Remount (via key) when processing is re-queued to reset animation/ETA.
 */
export default function MeetingToMatterProcessingStatusCard({
  caseId,
  realProgress,
  currentStep,
  error,
  sessionExpired,
  audioDurationSec,
  documentLabel = "attendance note",
}: MeetingToMatterProcessingStatusCardProps) {
  const [displayProgress, setDisplayProgress] = useState(INITIAL_PROGRESS);
  const [etaSeconds, setEtaSeconds] = useState<number | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const realProgressRef = useRef(realProgress);
  const displayProgressRef = useRef(INITIAL_PROGRESS);
  const audioDurationRef = useRef(audioDurationSec);
  audioDurationRef.current = audioDurationSec;
  const rafIdRef = useRef<number | null>(null);
  const processingStartedAtRef = useRef<number | null>(null);
  const lastEtaProgressRef = useRef(0);
  const [doneSteps, setDoneSteps] = useState<string[]>([]);
  const lastStepRef = useRef<{ key: string; label: string } | null>(null);

  useEffect(() => {
    const next = plainProcessingStep(currentStep, documentLabel);
    const prev = lastStepRef.current;
    if (prev && prev.key !== next.key) {
      // Drop the live minute count from the finished entry.
      const finished = prev.label.replace(/ \([^)]*min[^)]*\)$/, "");
      setDoneSteps((list) => (list.includes(finished) ? list : [...list, finished]));
    }
    lastStepRef.current = next;
  }, [currentStep, documentLabel]);

  useEffect(() => {
    realProgressRef.current = realProgress;
    if (realProgress >= 100) {
      displayProgressRef.current = 100;
      setDisplayProgress(100);
    } else if (realProgress > displayProgressRef.current) {
      displayProgressRef.current = realProgress;
      setDisplayProgress(realProgress);
    }
  }, [realProgress]);

  useEffect(() => {
    // Start from real progress when joining mid-pipeline (avoids a 12% flash).
    const start = Math.max(INITIAL_PROGRESS, realProgressRef.current);
    displayProgressRef.current = start;
    setDisplayProgress(start);

    let lastTs = performance.now();
    let lastPublishedRound = Math.round(start);

    const animate = (now: number) => {
      // Clamp dt so a backgrounded tab doesn't produce a huge jump on return.
      const dtSec = Math.min(Math.max((now - lastTs) / 1000, 0), 0.5);
      lastTs = now;

      const real = realProgressRef.current;
      let display = displayProgressRef.current;

      if (real >= 100) {
        display = 100;
      } else if (real > display) {
        display = real;
      } else {
        const cap = getProcessingCreepCap(real);
        if (display < cap) {
          const duration = audioDurationRef.current;
          const longTranscription = real < 40 && !!duration && duration >= 20 * 60;
          if (longTranscription) {
            // Cover the transcription hold over the expected wait. A fixed
            // 0.5%/s rate reaches 39% in under a minute and then looks frozen
            // for the rest of a long meeting.
            const transcriptionSec = estimateTranscriptionSeconds(duration);
            const span = Math.max(cap - Math.max(real, INITIAL_PROGRESS), 1);
            const estimatedRate = span / Math.max(transcriptionSec, 1);
            // For very long recordings the estimate-based rate alone can take
            // minutes to move a single visible percent - floor it so there's
            // always some motion to see within LONG_RECORDING_CREEP_FLOOR_SEC_PER_PERCENT.
            const floorRate = 1 / LONG_RECORDING_CREEP_FLOOR_SEC_PER_PERCENT;
            const rate = Math.max(estimatedRate, floorRate);
            display = Math.min(display + rate * dtSec, cap);
          } else {
            const remaining = cap - display;
            const easeStep = remaining * CREEP_EASE_PER_SEC * dtSec;
            const floorStep = CREEP_MIN_RATE * dtSec;
            display = Math.min(display + Math.max(easeStep, floorStep), cap);
          }
        }
        display = Math.min(display, 99);
      }

      display = Math.max(display, real);
      displayProgressRef.current = display;

      // Publish at most once per whole percent - the bar already rounds.
      // Avoiding 60fps setState keeps this subtree cheap even if isolation slips.
      const rounded = Math.round(display);
      if (rounded !== lastPublishedRound) {
        lastPublishedRound = rounded;
        setDisplayProgress(display);
      }

      rafIdRef.current = requestAnimationFrame(animate);
    };

    rafIdRef.current = requestAnimationFrame(animate);

    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const storageKey = processingStartStorageKey(caseId);
    if (!processingStartedAtRef.current) {
      let startedAt = Date.now();
      try {
        const stored = sessionStorage.getItem(storageKey);
        if (stored) {
          const parsed = parseInt(stored, 10);
          if (Number.isFinite(parsed) && parsed > 0) startedAt = parsed;
          else sessionStorage.setItem(storageKey, String(startedAt));
        } else {
          sessionStorage.setItem(storageKey, String(startedAt));
        }
      } catch {
        /* ignore */
      }
      processingStartedAtRef.current = startedAt;
      lastEtaProgressRef.current = realProgressRef.current;
    }

    const tick = () => {
      const startedAt = processingStartedAtRef.current ?? Date.now();
      const elapsedSec = Math.max(0, (Date.now() - startedAt) / 1000);
      setElapsedSeconds(elapsedSec);
      const progress = realProgressRef.current;
      const target = estimateRemainingSeconds({
        progress,
        elapsedSec,
        audioDurationSec,
        currentStep,
      });

      const progressAdvanced = progress > lastEtaProgressRef.current + 0.5;
      if (progressAdvanced) lastEtaProgressRef.current = progress;

      setEtaSeconds((prev) => {
        if (progress >= 100) return 0;
        if (prev == null) return target;
        if (target < prev) {
          return Math.max(progress >= 90 ? 3 : 8, target);
        }
        if (progressAdvanced) return target;
        const floor = progress >= 90 ? 3 : Math.max(8, target);
        return Math.max(floor, prev - 1);
      });
    };

    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [caseId, realProgress, currentStep, audioDurationSec]);

  const roundedDisplay = Math.round(displayProgress);
  const isLongRecording =
    !!audioDurationSec && audioDurationSec >= LONG_RECORDING_NOTE_THRESHOLD_SEC;
  // The reassurance note is only useful while in the slow, mostly-flat
  // transcription hold - once doc generation starts the bar moves on its own.
  const showLongRecordingNote = isLongRecording && realProgress < 40;

  const step = plainProcessingStep(currentStep, documentLabel);
  const phaseIndex = Math.max(0, PHASES.findIndex((p) => realProgress < p.until));

  return (
    <div className="ln-paper rounded-[20px] p-5 sm:p-6" data-testid="processing-status-card">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex flex-col gap-1">
          <p className="ln-cap flex items-center gap-2">
            Meeting to Matter
            <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
          </p>
          <p className="ln-display text-[22px] leading-snug text-foreground" data-testid="text-current-step">
            {step.label}
          </p>
        </div>
        <p className="ln-figure shrink-0 text-[40px] leading-none text-foreground" data-testid="text-progress-percentage">
          {roundedDisplay}
          <span className="text-[20px] text-[var(--ln-label)]">%</span>
        </p>
      </div>
      <div className="mt-4 space-y-2">
        <Progress value={roundedDisplay} data-testid="progress-bar" />
        <div className="grid grid-cols-4 gap-2" aria-hidden="true">
          {PHASES.map((p, i) => (
            <span
              key={p.label}
              className={`text-[11px] font-medium uppercase tracking-[.14em] ${
                i < phaseIndex
                  ? "text-green-700 dark:text-green-300"
                  : i === phaseIndex
                    ? "text-foreground"
                    : "text-[var(--ln-text)] opacity-60"
              }`}
            >
              {p.label}
            </span>
          ))}
        </div>
        <div className="flex items-center justify-between gap-3 pt-1 font-mono text-[11.5px] text-[var(--ln-text)] tabular-nums">
          <p data-testid="text-progress-elapsed">Running {formatEtaCountdown(elapsedSeconds)}</p>
          {etaSeconds != null && (
            <p data-testid="text-progress-eta">{formatEtaLabel(etaSeconds, realProgress)}</p>
          )}
        </div>
        {doneSteps.length > 0 && (
          <div className="pt-2" data-testid="processing-done-log">
            <p className="ln-cap mb-1.5">Done so far</p>
            <ul className="flex flex-col gap-1">
              {doneSteps.map((d) => (
                <li key={d} className="flex items-center gap-2 text-[13px] text-[var(--ln-text)]">
                  <Check className="h-3.5 w-3.5 text-green-700 dark:text-green-300" aria-hidden="true" />
                  {d}
                </li>
              ))}
            </ul>
          </div>
        )}
        {showLongRecordingNote && (
          <p className="pt-1 text-[13px] text-[var(--ln-text)]" data-testid="text-long-recording-note">
            This is a long recording, so transcription takes a while and the percentage moves slowly. LegalNote is still working. You don't need to keep this page open; the note will be ready when you come back.
          </p>
        )}
      </div>
      {error && (
        <Alert variant="destructive" className="mt-3" data-testid="alert-processing-error">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {sessionExpired && (
        <Alert variant="destructive" className="mt-3" data-testid="alert-processing-session">
          <AlertDescription>
            Your session expired while documents were being produced. Sign in again to see the latest status - your previous version remains on file.
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}
