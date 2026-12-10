import { useEffect, useRef, useState } from "react";
import { Loader2, Check } from "lucide-react";
import { creepingPercent } from "@shared/processingProgress";

export type ProcessingStep = "saving" | "uploading" | "processing" | "complete";

interface MeetingToMatterProcessingOverlayProps {
  processingStep: ProcessingStep;
  /** Live video-bot path uses slightly different step labels. */
  variant?: "default" | "live_bot";
}

const ORDER: ProcessingStep[] = ["saving", "uploading", "processing", "complete"];

export default function MeetingToMatterProcessingOverlay({
  processingStep,
  variant = "default",
}: MeetingToMatterProcessingOverlayProps) {
  const isLiveBot = variant === "live_bot";
  const current = ORDER.indexOf(processingStep);
  const done = processingStep === "complete";

  const steps: { key: ProcessingStep; label: string }[] = [
    { key: "saving", label: isLiveBot ? "Call ended, collecting the recording" : "Saving the matter details" },
    { key: "uploading", label: isLiveBot ? "Uploading the meeting audio" : "Uploading the recording" },
    { key: "processing", label: "Producing the attendance note" },
  ];

  // Coarse share of this hand-off stage; the matter page then shows the server's own percentage.
  // The figure keeps edging forward while a step runs, so a long upload never looks frozen at 50%
  // and then jumps; it stays inside the step's share and never goes backwards.
  const stepStartRef = useRef({ step: processingStep, at: Date.now() });
  if (stepStartRef.current.step !== processingStep) stepStartRef.current = { step: processingStep, at: Date.now() };
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (done) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [done]);
  const pct = done ? 100 : creepingPercent(Math.max(0, current), steps.length, now - stepStartRef.current.at, 30000);

  return (
    <div className="py-6" data-testid="processing-overlay">
      <div className="flex flex-col gap-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-1.5">
            <p className="ln-cap">Meeting to Matter</p>
            <h3 className="ln-display text-[26px] leading-tight text-foreground" data-testid="text-processing-title">
              {done ? "Attendance note under way" : steps[Math.max(0, current)].label}
            </h3>
            <p className="text-sm text-[var(--ln-text)]" data-testid="text-processing-description">
              {done
                ? isLiveBot
                  ? "Your attendance note is ready."
                  : "Opening the matter, where you can follow each step."
                : "You can keep working. Nothing is lost if you close this window."}
            </p>
          </div>
          <span className="ln-figure text-[40px] leading-none text-foreground" aria-hidden="true">
            {pct}
            <span className="text-[20px] text-[var(--ln-label)]">%</span>
          </span>
        </div>

        <div
          className="h-2 w-full overflow-hidden rounded-full bg-[rgba(176,138,69,.16)] shadow-[inset_0_1px_2px_rgba(46,34,27,.12)]"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          aria-label="Meeting to Matter progress"
        >
          <div
            className="h-full rounded-full bg-[linear-gradient(90deg,#7A5522,#B08A45_40%,#E2C27E_60%,#B08A45_80%)] transition-all duration-1000 ease-linear"
            style={{ width: `${pct}%` }}
          />
        </div>

        <ol className="flex flex-col gap-2.5">
          {steps.map((step, i) => {
            const state = done || i < current ? "done" : i === current ? "active" : "todo";
            return (
              <li key={step.key} className="flex items-center gap-3">
                <span
                  className={`grid h-7 w-7 flex-shrink-0 place-items-center rounded-full border ${
                    state === "done"
                      ? "border-green-700/30 bg-green-700/10 text-green-700 dark:text-green-300"
                      : state === "active"
                        ? "border-[rgba(176,138,69,.5)] bg-[rgba(176,138,69,.12)] text-[var(--ln-label)]"
                        : "border-[var(--ln-hair-soft)] text-[var(--ln-text)] opacity-60"
                  }`}
                >
                  {state === "done" ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : state === "active" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <span className="font-mono text-[11px]">{i + 1}</span>
                  )}
                </span>
                <span
                  className={`text-sm ${state === "active" ? "font-medium text-foreground" : "text-[var(--ln-text)]"}`}
                >
                  {step.label}
                </span>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
