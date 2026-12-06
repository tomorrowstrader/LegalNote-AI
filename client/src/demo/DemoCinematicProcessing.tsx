import { useState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Check, Loader2 } from "lucide-react";

interface ProcessingStep {
  label: string;
  completedText: string;
}

const PROCESSING_STEPS: ProcessingStep[] = [
  { label: "Transcribing session", completedText: "2,124 words transcribed" },
  { label: "Identifying speakers", completedText: "2 speakers identified: Solicitor, Client" },
  { label: "Producing attendance note", completedText: "Attendance note ready" },
  { label: "Checking for gaps in the reasoning", completedText: "1 passage flagged for you" },
  { label: "Extracting undertakings", completedText: "1 undertaking detected" },
  { label: "Logging to audit trail", completedText: "Audit trail sealed with HMAC-SHA256" },
];

const STEP_DURATION_MS = 1200;

interface DemoCinematicProcessingProps {
  onComplete: () => void;
}

export function DemoCinematicProcessing({ onComplete }: DemoCinematicProcessingProps) {
  const [completedSteps, setCompletedSteps] = useState(0);
  const [activeStep, setActiveStep] = useState(0);
  const [done, setDone] = useState(false);
  const calledComplete = useRef(false);

  const triggerComplete = () => {
    if (calledComplete.current) return;
    calledComplete.current = true;
    onComplete();
  };

  useEffect(() => {
    let step = 0;
    const timers: ReturnType<typeof setTimeout>[] = [];

    const advance = () => {
      if (step >= PROCESSING_STEPS.length) {
        setDone(true);
        const t = setTimeout(triggerComplete, 2000);
        timers.push(t);
        return;
      }
      setActiveStep(step);
      const t1 = setTimeout(() => {
        setCompletedSteps(step + 1);
        step++;
        const t2 = setTimeout(advance, 300);
        timers.push(t2);
      }, STEP_DURATION_MS);
      timers.push(t1);
    };

    const t0 = setTimeout(advance, 400);
    timers.push(t0);

    return () => timers.forEach(clearTimeout);
  }, []);

  const progress = Math.round((completedSteps / PROCESSING_STEPS.length) * 100);

  const current = PROCESSING_STEPS[Math.min(activeStep, PROCESSING_STEPS.length - 1)];

  return (
    <div
      className="fixed inset-0 z-[200] flex flex-col items-center justify-center bg-background"
      data-testid="demo-cinematic-processing"
    >
      <div className="ln-paper w-full max-w-[520px] rounded-[24px] px-8 py-9">
        {!done ? (
          <div className="flex flex-col gap-6">
            <div className="flex items-start justify-between gap-4">
              <div className="flex flex-col gap-1.5">
                <p className="ln-cap">Meeting to Matter</p>
                <h2 className="ln-display text-[28px] leading-tight text-foreground">{current.label}</h2>
                <p className="text-sm text-[var(--ln-text)]">
                  In your account this runs in the background while you get on with your day.
                </p>
              </div>
              <span className="ln-figure shrink-0 text-[44px] leading-none text-foreground" aria-hidden="true">
                {progress}
                <span className="text-[22px] text-[var(--ln-label)]">%</span>
              </span>
            </div>

            <div className="h-2 w-full overflow-hidden rounded-full bg-[rgba(176,138,69,.16)] shadow-[inset_0_1px_2px_rgba(46,34,27,.12)]">
              <div
                className="h-full rounded-full bg-[linear-gradient(90deg,#7A5522,#B08A45_40%,#E2C27E_60%,#B08A45_80%)] transition-all duration-500 ease-out"
                style={{ width: `${progress}%` }}
                data-testid="demo-processing-progress"
              />
            </div>

            <ol className="flex flex-col gap-2.5">
              {PROCESSING_STEPS.map((step, i) => {
                const isCompleted = i < completedSteps;
                const isActive = i === activeStep && !isCompleted;
                return (
                  <li
                    key={i}
                    className={`flex items-center gap-3 transition-opacity duration-300 ${
                      i > activeStep && !isCompleted ? "opacity-40" : "opacity-100"
                    }`}
                    data-testid={`demo-processing-step-${i}`}
                  >
                    <span
                      className={`grid h-6 w-6 flex-shrink-0 place-items-center rounded-full border ${
                        isCompleted
                          ? "border-green-700/30 bg-green-700/10 text-green-700 dark:text-green-300"
                          : isActive
                            ? "border-[rgba(176,138,69,.5)] bg-[rgba(176,138,69,.12)] text-[var(--ln-label)]"
                            : "border-[var(--ln-hair-soft)] text-[var(--ln-text)]"
                      }`}
                    >
                      {isCompleted ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : isActive ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <span className="font-mono text-[10.5px]">{i + 1}</span>
                      )}
                    </span>
                    <p
                      className={`text-sm ${
                        isActive ? "font-medium text-foreground" : "text-[var(--ln-text)]"
                      }`}
                    >
                      {isCompleted ? step.completedText : step.label}
                    </p>
                  </li>
                );
              })}
            </ol>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-5 py-2 text-center animate-in fade-in duration-500">
            <span className="grid h-16 w-16 place-items-center rounded-full border border-green-700/30 bg-green-700/10 text-green-700">
              <Check className="h-8 w-8" />
            </span>
            <div className="flex flex-col gap-1.5">
              <p className="ln-cap">Meeting to Matter</p>
              <h2 className="ln-display text-[30px] leading-tight text-foreground">
                Your matter record is <span className="ln-gilt">ready.</span>
              </h2>
              <p className="text-sm text-[var(--ln-text)]">
                The attendance note, transcript and audit trail are in the matter.
              </p>
            </div>
            <Button onClick={triggerComplete} className="gap-2.5" data-testid="demo-processing-review-now">
              <span className="ln-orb" aria-hidden="true" />
              Review now
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
