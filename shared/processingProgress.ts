/**
 * Percentage for a step-based progress bar that keeps moving while a step runs.
 * Each step owns an equal band; inside it the figure eases towards the band's end
 * without reaching it, so the bar never sits still for minutes and never jumps back.
 */
export function creepingPercent(
  stepIndex: number,
  stepCount: number,
  elapsedInStepMs: number,
  easeMs = 30000,
): number {
  if (stepCount <= 0) return 0;
  if (stepIndex >= stepCount) return 100;
  const band = 100 / stepCount;
  const start = Math.max(0, stepIndex) * band;
  const eased = 1 - Math.exp(-Math.max(0, elapsedInStepMs) / easeMs);
  // At most 90% of the band, so the next step's start is always a step forward.
  return Math.min(99, Math.floor(start + band * 0.9 * eased));
}
