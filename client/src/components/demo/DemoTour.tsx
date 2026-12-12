import { useState, useEffect, useCallback, useRef, useImperativeHandle, forwardRef } from "react";
import { Button } from "@/components/ui/button";
import { ArrowRight } from "lucide-react";
import { INTRO_CARDS, type IntroCard } from "@/demo/DemoProblemIntro";

export interface TourStep {
  id: number;
  target: string;
  title: string;
  description: string;
  placement?: "top" | "bottom" | "left" | "right";
  requiresNavigation?: boolean;
  navigationHint?: string;
  actionRequired?: boolean;
  delayMs?: number;
  autoAdvanceMs?: number;
  animatedCursor?: boolean;
  cursorTarget?: string;
  autoClick?: boolean;
  autoAction?: boolean;
  yellowWash?: boolean;
  fullScreenCard?: boolean;
  skipSpotlightScroll?: boolean;
  /**
   * Once the step's action is done, shrink the card into a small dock in the
   * corner, drop the dimming and stop re-centring the spotlight, so the person
   * can read and scroll what the tap opened without the card in the way.
   */
  readingDock?: { title: string; description: string };
  /** A problem card that opens the walkthrough, shown over the live dashboard. */
  introCard?: IntroCard;
}

/** Every opening problem card shares this target; the card itself carries it. */
export const INTRO_CARD_TARGET = "demo-intro-card";

const NAV_TARGETS = ["nav-sessions", "nav-documents", "nav-obligations", "nav-undertakings", "nav-consent", "nav-audit"];

/** What each sidebar item is called in the phone section menu. */
const NAV_LABELS: Record<string, string> = {
  "nav-sessions": "Sessions",
  "nav-documents": "Documents",
  "nav-obligations": "Obligations",
  "nav-undertakings": "Undertakings",
  "nav-consent": "Consent Evidence",
  "nav-audit": "Audit Trail",
};

const SECTION_MENU_ID = "button-mobile-section-menu";

const isShown = (el: Element | null): el is Element => {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
};

/**
 * The element a step points at. On a phone the case page has no sidebar: its
 * sections sit in a menu at the top (items tagged mobile-nav-*), so a sidebar
 * step points at the menu item when the menu is open, and at the menu button
 * when it is closed. Without this the step's target never shows on a phone
 * and the walkthrough strands there.
 */
function findTourTarget(target: string): Element | null {
  const el = document.querySelector(`[data-testid="${target}"]`);
  if (!target.startsWith("nav-") || isShown(el)) return el;
  const item = document.querySelector(`[data-testid="mobile-${target}"]`);
  if (isShown(item)) return item;
  const menu = document.querySelector(`[data-testid="${SECTION_MENU_ID}"]`);
  return isShown(menu) ? menu : el;
}

const INTRO_STEPS: TourStep[] = INTRO_CARDS.map((card, i) => ({
  id: 100 + i,
  target: INTRO_CARD_TARGET,
  title: card.headline,
  description: card.subtext,
  actionRequired: false,
  fullScreenCard: true,
  introCard: card,
}));

const TOUR_STEPS: TourStep[] = [
  ...INTRO_STEPS,
  {
    id: 1,
    target: "dashboard-welcome-header",
    title: "Your dashboard",
    description: "This is your LegalNote dashboard: every active matter, upcoming meeting and obligation in one place.",
    placement: "bottom",
    actionRequired: false,
    navigationHint: "This is the header at the top of your dashboard.",
  },
  {
    id: 2,
    target: "button-join-meeting-dashboard",
    title: "Run this consultation through Meeting to Matter",
    description: "Tap Join Meeting to run this session through Meeting to Matter. One recording becomes a draft attendance note, a sealed consent record and an attributable matter trail, while you stay focused on the client.",
    placement: "bottom",
    actionRequired: true,
    navigationHint: "Look for Join Meeting in the top-right of your dashboard.",
  },
  {
    id: 3,
    target: "demo-meeting-connect",
    title: "Consent and retention set up before you start",
    description: "Consent capture, a 7-day audio retention period and a sealed audit trail are set up by default. Tap Connect to join.",
    placement: "left",
    actionRequired: true,
    navigationHint: "This appears after you tap Join Meeting.",
  },
  {
    id: 4,
    target: "demo-consent-confirm",
    title: "Log consent in one tap",
    description: "Your client has agreed. Tap to log it: timestamped, with the wording you read, and sealed to the audit trail.",
    placement: "bottom",
    actionRequired: true,
    navigationHint: "This appears a few seconds into the recording.",
  },
  {
    id: 5,
    target: "demo-end-recording",
    title: "Wrap up the session",
    description: "Tap End Recording when your session is complete. Meeting to Matter drafts your attendance note for you to review, picks out obligations, and seals the audit trail from one recording.",
    placement: "right",
    actionRequired: true,
    navigationHint: "This button is at the bottom of the live recording panel.",
  },
  {
    id: 6,
    target: "audio-player-collapsed",
    title: "The recording, kept for 7 days",
    description: "The meeting recording is kept here for 7 days so you can check any part of it, then deleted automatically. The transcript stays on the file.",
    placement: "bottom",
    actionRequired: false,
    navigationHint: "Scroll to the top of the Documents page to find the recording.",
  },
  {
    id: 7,
    target: "nav-sessions",
    title: "Every meeting on this matter, in one place",
    description: "This matter has 3 meetings so far: the first consultation, a meeting before the hearing and a debrief after it. Each has its own note and transcript, filed against the matter. Tap Sessions to see them.",
    placement: "right",
    actionRequired: true,
    yellowWash: true,
    readingDock: {
      title: "The matter's meetings",
      description: "The first consultation, the meeting before the hearing and the debrief after it, each with its own note and transcript. Carry on to open the first one.",
    },
    navigationHint: "Look for Sessions in the left sidebar.",
  },
  {
    id: 8,
    target: "tab-attendance",
    title: "Your attendance note, ready to review",
    description: "Drafted in the first person from what was said in the meeting, for you to read, correct and adopt as your own. Tap Attendance Note to open it.",
    placement: "bottom",
    actionRequired: true,
    readingDock: {
      title: "Read it at your own pace",
      description: "Scroll through the note. Each topic sets out what was discussed, the advice, the reasoning and the client's instructions. Carry on when you're ready.",
    },
    navigationHint: "Look for the Attendance Note tab near the top of Documents.",
  },
  {
    id: 10,
    target: "reasoning-gap-anchor-0",
    title: "Flags reasoning it could not find",
    description: "Where advice was given but no reason for it was said in the meeting, LegalNote flags the gap instead of inventing a reason or leaving it out. Tap the flagged passage.",
    placement: "bottom",
    actionRequired: true,
    skipSpotlightScroll: true,
    readingDock: {
      title: "The flag sits where the reason should be",
      description: "You add the reason when you review the note, as you would for any gap. Carry on and the demo fills it in.",
    },
    navigationHint: "The flagged passage is in the Travel abroad section of the attendance note.",
  },
  {
    id: 9,
    target: "tab-transcript",
    title: "The full transcript behind the note",
    description: "Every word, every speaker, timestamped and attributed, so you can check any line of the note against what was actually said.",
    placement: "bottom",
    actionRequired: true,
    // Give the reasoning that was just filled in a moment on screen first.
    delayMs: 2600,
    readingDock: {
      title: "Check any line against what was said",
      description: "Speaker by speaker, with timestamps. Scroll to the Portugal question near the end and compare it with the note. Carry on when you're ready.",
    },
    navigationHint: "Look for the Transcript tab next to Attendance Note.",
  },
  {
    id: 11,
    target: "tab-summary",
    title: "A letter to the client, drafted from the same meeting",
    description: "A plain-English letter to the client, drafted from the same meeting, for you to review before anything is sent. Tap Client Letter to see it.",
    placement: "bottom",
    actionRequired: true,
    readingDock: {
      title: "Plain English, for the client",
      description: "Drafted from the attendance note, without the internal reasoning, and left as a draft until you approve it. Carry on when you're ready.",
    },
    navigationHint: "Look for the Client Letter tab next to Transcript.",
  },
  {
    id: 16,
    target: "nav-obligations",
    title: "Obligations captured from the recording",
    description: "Undertakings and obligations picked out from the transcript, for you to confirm, then tracked until discharged. Tap Obligations to see them.",
    placement: "right",
    actionRequired: true,
    yellowWash: true,
    navigationHint: "Look for Obligations in the left sidebar.",
  },
  {
    id: 17,
    target: "nav-consent",
    title: "Consent evidence, sealed",
    description: "The meeting audio is deleted after 7 days, but the moment of consent is kept: the excerpt, the time and the wording read, sealed so it can't be altered unnoticed. Tap Consent to view it.",
    placement: "right",
    actionRequired: true,
    yellowWash: true,
    navigationHint: "Look for Consent Evidence in the left sidebar.",
  },
  {
    id: 18,
    target: "nav-audit",
    title: "Tamper-evident audit trail",
    description: "Every event, consent, recording and approval is logged with a cryptographic fingerprint, so any later change shows. Tap Audit Trail.",
    placement: "right",
    actionRequired: true,
    yellowWash: true,
    navigationHint: "Look for Audit Trail in the left sidebar.",
  },
  {
    id: 19,
    target: "audit-trail-content",
    title: "Every entry fingerprinted",
    description: "Every entry is sealed with a cryptographic fingerprint. If a record is altered, the fingerprint no longer matches, so the trail is tamper-evident.",
    placement: "top",
    actionRequired: false,
    autoAdvanceMs: 4500,
    navigationHint: "Open Audit Trail from the left sidebar to see this.",
  },
  {
    id: 23,
    target: "demo-final-impact",
    title: "That's the whole record",
    description: "You have just seen one matter from first meeting to file. Book a 15-minute call to see how it would fit the way you work.",
    placement: "bottom",
    actionRequired: false,
    fullScreenCard: true,
  },
];

/**
 * Where a step sits in the walkthrough, looked up by what it points at, so
 * steps can be added in front without renumbering every caller.
 */
export function tourStepIndex(target: string): number {
  const i = TOUR_STEPS.findIndex((s) => s.target === target);
  if (i < 0) throw new Error(`No tour step points at ${target}`);
  return i;
}

/** The first step inside the product, after the opening problem cards. */
const FIRST_PRODUCT_STEP_INDEX = INTRO_STEPS.length;

const TOUR_KEY = "legalnote_demo_tour_complete_v17";

interface TooltipPosition {
  top?: number;
  left?: number;
  isMobileSheet?: boolean;
  mobileSheetAtTop?: boolean;
}

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface DemoTourHandle {
  advanceTourToStep: (index: number, completed?: boolean) => void;
  markActionCompleted: () => void;
}

interface DemoTourProps {
  restartTrigger: number;
  practiceArea?: string;
  startAtStep?: number;
  resumeTrigger?: number;
  name?: string;
  firmName?: string;
  hidden?: boolean;
  onStepTargetChange?: (target: string | null) => void;
  onStepAutoAction?: (stepId: number) => void;
  onComplete?: () => void;
  /**
   * Put the page back where this step expects it (reopen the meeting, go back
   * to Documents, and so on). Offered as "Take me back" whenever the step's
   * target has gone, so nobody is left stranded mid-tour.
   */
  onRecover?: (target: string) => void;
}

export const DemoTour = forwardRef<DemoTourHandle, DemoTourProps>(function DemoTour(
  { restartTrigger, practiceArea, startAtStep, resumeTrigger, name, firmName, hidden, onStepTargetChange, onStepAutoAction, onComplete, onRecover },
  ref
) {
  const tourKey = practiceArea ? `${TOUR_KEY}_${practiceArea}` : TOUR_KEY;
  const [active, setActive] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [tooltipPos, setTooltipPos] = useState<TooltipPosition>({ top: 100, left: 20 });
  const [visible, setVisible] = useState(false);
  const [elementMissing, setElementMissing] = useState(false);
  const [spotlightRect, setSpotlightRect] = useState<SpotlightRect | null>(null);
  const [yellowWashRect, setYellowWashRect] = useState<SpotlightRect | null>(null);
  const [stepActionCompleted, setStepActionCompleted] = useState(false);
  const [cursorPos, setCursorPos] = useState<{ x: number; y: number } | null>(null);
  const [cursorAnimating, setCursorAnimating] = useState(false);
  const positionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const spotlightTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const cursorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Whether the step we're about to land on should open already "done" (its
  // real action already happened - e.g. the sidebar tap that got us here).
  // The step-change effect below reads this once and clears it, rather than
  // unconditionally resetting to false, so advanceTourToStep(index, true)
  // isn't immediately clobbered by that effect.
  const pendingCompletedRef = useRef(false);
  // Kept in sync so advanceTourToStep can tell "already on this step" (e.g.
  // its own scheduled auto-advance got here first) from "moving to a new
  // one" without a stale closure - it isn't in that callback's own deps.
  const stepIndexRef = useRef(stepIndex);
  useEffect(() => {
    stepIndexRef.current = stepIndex;
  }, [stepIndex]);

  const currentStep = TOUR_STEPS[stepIndex];

  const isNavTarget = (target: string) => NAV_TARGETS.includes(target);

  // Consecutive 300ms checks that found the target gone. One miss is often
  // just a re-render; two in a row means the page has moved on without us.
  const missCountRef = useRef(0);
  const updateSpotlight = useCallback((step: TourStep) => {
    const el = findTourTarget(step.target);
    const r = el?.getBoundingClientRect();
    if (!el || !r || r.width === 0 || r.height === 0) {
      setSpotlightRect(null);
      setYellowWashRect(null);
      missCountRef.current += 1;
      if (missCountRef.current >= 2) {
        setElementMissing(true);
        setTooltipPos({ top: 80, left: 20 });
      }
      return;
    }
    missCountRef.current = 0;
    // Some steps deliberately scroll away from the target after the user taps it
    // (e.g. jumping to a flagged passage further down) - re-centering here every
    // 300ms would fight that and snap the page straight back.
    if (!step.skipSpotlightScroll) {
      el.scrollIntoView({ behavior: "instant", block: "nearest", inline: "nearest" });
    }
    requestAnimationFrame(() => {
      const rect = el.getBoundingClientRect();
      setSpotlightRect({
        top: rect.top,
        left: rect.left,
        width: rect.width,
        height: rect.height,
      });
      if (step.yellowWash && isNavTarget(step.target)) {
        setYellowWashRect({
          top: rect.top,
          left: rect.left,
          width: rect.width,
          height: rect.height,
        });
      } else {
        setYellowWashRect(null);
      }
    });
  }, []);

  const positionTooltip = useCallback((step?: TourStep) => {
    const s = step ?? currentStep;
    if (!s) return;

    if (s.fullScreenCard) {
      setElementMissing(false);
      setTooltipPos({ top: 0, left: 0 });
      setVisible(true);
      setSpotlightRect(null);
      setYellowWashRect(null);
      return;
    }

    const isMobile = window.innerWidth < 640;
    if (isMobile) {
      const el = findTourTarget(s.target);
      if (el) {
        el.scrollIntoView({ behavior: "instant", block: "center" });
      }
      setElementMissing(false);
      requestAnimationFrame(() => {
        const SHEET_HEIGHT = 220;
        let atTop = false;
        let sRect: SpotlightRect | null = null;
        if (el) {
          const rect = (el as HTMLElement).getBoundingClientRect();
          // If element centre is in the bottom portion that the sheet would cover, flip to top
          const elCentre = rect.top + rect.height / 2;
          atTop = elCentre > window.innerHeight - SHEET_HEIGHT - 20;
          if (rect.width > 0 && rect.height > 0) {
            sRect = { top: rect.top, left: rect.left, width: rect.width, height: rect.height };
          }
        }
        setTooltipPos({ isMobileSheet: true, mobileSheetAtTop: atTop });
        setSpotlightRect(sRect);
        setYellowWashRect(null);
        setVisible(true);
      });
      return;
    }

    const el = findTourTarget(s.target);
    if (!el) {
      if (s.target === "demo-consent-confirm") {
        setElementMissing(true);
        setTooltipPos({ top: 80, left: 20 });
        setVisible(false);
        setSpotlightRect(null);
        setYellowWashRect(null);
        return;
      }
      setElementMissing(true);
      setTooltipPos({ top: 80, left: 20 });
      setVisible(!!s.navigationHint || !!onRecover);
      setSpotlightRect(null);
      setYellowWashRect(null);
      return;
    }

    const elRect = el.getBoundingClientRect();
    if (elRect.width === 0 || elRect.height === 0) {
      setElementMissing(true);
      setTooltipPos({ top: 80, left: 20 });
      setVisible(false);
      setSpotlightRect(null);
      setYellowWashRect(null);
      return;
    }

    setElementMissing(false);
    el.scrollIntoView({ behavior: "instant", block: "nearest", inline: "nearest" });
    requestAnimationFrame(() => {
      const rect = el.getBoundingClientRect();
      const tooltipWidth = 300;
      const tooltipHeight = 200;
      const margin = 14;
      const preferred = s.placement || "bottom";

      const place = (placement: NonNullable<TourStep["placement"]>) => {
        let t = 0;
        let l = 0;
        if (placement === "bottom") {
          t = rect.bottom + margin;
          l = rect.left + rect.width / 2 - tooltipWidth / 2;
        } else if (placement === "top") {
          t = rect.top - tooltipHeight - margin;
          l = rect.left + rect.width / 2 - tooltipWidth / 2;
        } else if (placement === "right") {
          t = rect.top;
          l = rect.right + margin;
        } else {
          t = rect.top;
          l = rect.left - tooltipWidth - margin;
        }
        l = Math.max(8, Math.min(l, window.innerWidth - tooltipWidth - 8));
        t = Math.min(Math.max(70, t), window.innerHeight - tooltipHeight - 24);
        return { t, l };
      };
      // On a short screen, keeping the card on screen can push it back over
      // the very thing it asks the person to tap. Try the other sides first.
      // A wide target (a full-width button) only needs its middle left clear.
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const covers = ({ t, l }: { t: number; l: number }) =>
        cx > l - 12 && cx < l + tooltipWidth + 12 && cy > t - 12 && cy < t + tooltipHeight + 12;
      const order: NonNullable<TourStep["placement"]>[] = [preferred, "top", "bottom", "right", "left"];
      const chosen = order.map(place).find((p) => !covers(p)) ?? place(preferred);
      const top = chosen.t;
      const left = chosen.l;

      setTooltipPos({ top, left });
      setVisible(true);

      setSpotlightRect({
        top: rect.top,
        left: rect.left,
        width: rect.width,
        height: rect.height,
      });

      if (s.yellowWash && isNavTarget(s.target)) {
        setYellowWashRect({
          top: rect.top,
          left: rect.left,
          width: rect.width,
          height: rect.height,
        });
      } else {
        setYellowWashRect(null);
      }
    });
  }, [currentStep, onRecover]);

  useImperativeHandle(ref, () => ({
    advanceTourToStep: (index: number, completed?: boolean) => {
      if (!active) return;
      const step = TOUR_STEPS[index];
      if (!step) return;
      onStepTargetChange?.(step.target);

      if (index === stepIndexRef.current) {
        // Already on this step - e.g. its own scheduleNavAutoAdvance
        // fallback got here first, and now the real tap arrives. setStepIndex
        // below would be a no-op, so the step-change effect that normally
        // applies pendingCompletedRef never runs - apply it directly instead.
        setStepActionCompleted(!!completed);
        return;
      }
      pendingCompletedRef.current = !!completed;

      if (step.delayMs && step.delayMs > 0) {
        setVisible(false);
        setSpotlightRect(null);
        setYellowWashRect(null);
        setStepIndex(index);
        positionTimerRef.current = setTimeout(() => {
          positionTooltip(step);
        }, step.delayMs);
      } else {
        setStepIndex(index);
      }
    },
    markActionCompleted: () => {
      if (!active) return;
      setStepActionCompleted(true);
    },
  }), [active, positionTooltip, onStepTargetChange]);

  useEffect(() => {
    const done = localStorage.getItem(tourKey);
    if (!done) {
      setActive(true);
      setStepIndex(0);
    }
  }, [tourKey]);

  useEffect(() => {
    if (restartTrigger > 0) {
      localStorage.removeItem(tourKey);
      setActive(true);
      setStepIndex(FIRST_PRODUCT_STEP_INDEX);
    }
  }, [restartTrigger, tourKey]);

  useEffect(() => {
    if (resumeTrigger && resumeTrigger > 0) {
      const idx = startAtStep !== undefined ? startAtStep : 0;
      localStorage.removeItem(tourKey);
      setActive(true);
      setStepIndex(idx);
    }
  }, [resumeTrigger, tourKey, startAtStep]);

  useEffect(() => {
    if (!active || !currentStep) {
      onStepTargetChange?.(null);
      return;
    }
    onStepTargetChange?.(currentStep.target);
  }, [active, currentStep, onStepTargetChange]);

  useEffect(() => {
    setStepActionCompleted(pendingCompletedRef.current);
    pendingCompletedRef.current = false;
  }, [stepIndex]);

  useEffect(() => {
    if (!active || !currentStep) return;
    setVisible(false);
    setSpotlightRect(null);
    setYellowWashRect(null);
    setElementMissing(false);
    missCountRef.current = 0;
    if (positionTimerRef.current) clearTimeout(positionTimerRef.current);
    positionTimerRef.current = setTimeout(() => {
      positionTooltip();
    }, Math.max(600, currentStep.delayMs ?? 0));
    return () => {
      if (positionTimerRef.current) clearTimeout(positionTimerRef.current);
    };
  }, [active, currentStep, positionTooltip]);

  useEffect(() => {
    if (!active || !currentStep || !elementMissing) return;
    const interval = setInterval(() => {
      const el = findTourTarget(currentStep.target);
      if (el) {
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          setElementMissing(false);
          positionTooltip();
          clearInterval(interval);
        }
      }
    }, 300);
    return () => clearInterval(interval);
  }, [active, currentStep, elementMissing, positionTooltip]);

  useEffect(() => {
    if (!active || !currentStep || !visible || hidden) {
      if (spotlightTimerRef.current) clearInterval(spotlightTimerRef.current);
      return;
    }
    if (currentStep.fullScreenCard) return;
    if (spotlightTimerRef.current) clearInterval(spotlightTimerRef.current);
    if (currentStep.readingDock && stepActionCompleted) {
      setSpotlightRect(null);
      setYellowWashRect(null);
      return;
    }
    spotlightTimerRef.current = setInterval(() => {
      updateSpotlight(currentStep);
    }, 300);
    return () => {
      if (spotlightTimerRef.current) clearInterval(spotlightTimerRef.current);
    };
  }, [active, currentStep, visible, hidden, updateSpotlight, stepActionCompleted]);

  useEffect(() => {
    return () => {
      if (spotlightTimerRef.current) clearInterval(spotlightTimerRef.current);
    };
  }, []);

  // While hidden (e.g. the processing screen is covering everything), drop
  // the stale tooltip/spotlight for whatever step was last on screen. Without
  // this, the moment `hidden` turns false again the old card flashes back up
  // - pointing at an element that's gone now the page underneath has moved
  // on - before the real resume logic has a chance to pick the next step.
  useEffect(() => {
    if (hidden) {
      setVisible(false);
      setSpotlightRect(null);
      setYellowWashRect(null);
    }
  }, [hidden]);

  const autoAdvanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (autoAdvanceTimerRef.current) clearTimeout(autoAdvanceTimerRef.current);
    if (!active || !currentStep || !visible || hidden) return;
    if (!currentStep.autoAdvanceMs) return;
    const isLast = stepIndex === TOUR_STEPS.length - 1;
    autoAdvanceTimerRef.current = setTimeout(() => {
      if (!isLast) {
        setStepIndex((i) => i + 1);
      } else {
        handleComplete();
      }
    }, currentStep.autoAdvanceMs);
    return () => {
      if (autoAdvanceTimerRef.current) clearTimeout(autoAdvanceTimerRef.current);
    };
  }, [active, currentStep, visible, hidden, stepIndex, onStepTargetChange, tourKey]);

  useEffect(() => {
    if (cursorTimerRef.current) clearTimeout(cursorTimerRef.current);
    setCursorPos(null);
    setCursorAnimating(false);
    if (!active || !currentStep || !visible || hidden) return;
    if (!currentStep.animatedCursor) return;

    const cursorTargetId = currentStep.cursorTarget || currentStep.target;
    const el = findTourTarget(cursorTargetId);
    if (!el) return;

    const rect = el.getBoundingClientRect();
    const targetX = rect.left + rect.width / 2;
    const targetY = rect.top + rect.height / 2;

    setCursorPos({ x: targetX - 100, y: targetY + 60 });
    setCursorAnimating(false);

    cursorTimerRef.current = setTimeout(() => {
      setCursorPos({ x: targetX, y: targetY });
      setCursorAnimating(true);

      if (currentStep.autoClick || currentStep.autoAction) {
        const stepAtTrigger = currentStep;
        cursorTimerRef.current = setTimeout(() => {
          if (stepAtTrigger.autoClick) {
            const target = document.querySelector(`[data-testid="${stepAtTrigger.target}"]`);
            if (target) {
              (target as HTMLElement).click();
            }
          }
          if (stepAtTrigger.autoAction) {
            onStepAutoAction?.(stepAtTrigger.id);
          }
        }, 800);
      }
    }, 600);

    return () => {
      if (cursorTimerRef.current) clearTimeout(cursorTimerRef.current);
    };
  }, [active, currentStep, visible, hidden, onStepAutoAction]);

  const handleNext = () => {
    setVisible(false);
    setSpotlightRect(null);
    setYellowWashRect(null);
    if (stepIndex < TOUR_STEPS.length - 1) {
      setStepIndex((i) => i + 1);
    } else {
      handleComplete();
    }
  };

  const handleComplete = () => {
    setActive(false);
    setVisible(false);
    setSpotlightRect(null);
    setYellowWashRect(null);
    onStepTargetChange?.(null);
    localStorage.setItem(tourKey, "1");
    onComplete?.();
  };

  if (!active || !currentStep || !visible || hidden) return null;

  if (currentStep.introCard) {
    const card = currentStep.introCard;
    const Visual = card.visual;
    return (
      <div
        className="fixed inset-0 z-[100] flex items-center justify-center p-4"
        style={{ background: "rgba(0,0,0,0.6)" }}
        data-testid={INTRO_CARD_TARGET}
      >
        <div className="max-w-lg w-full bg-background rounded-md border border-border shadow-2xl p-6 sm:p-8 space-y-6">
          {Visual && (
            <div className="flex justify-center py-1">
              <Visual />
            </div>
          )}
          <div className="text-center space-y-3">
            <h2 className="text-xl font-semibold leading-snug">{card.headline}</h2>
            <p className="text-sm text-muted-foreground leading-relaxed">{card.subtext}</p>
          </div>
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setStepIndex(FIRST_PRODUCT_STEP_INDEX)}
              className="text-xs text-muted-foreground hover:text-foreground transition-colors"
              data-testid="button-demo-intro-skip"
            >
              Skip intro
            </button>
            <span className="text-xs text-muted-foreground">
              {stepIndex + 1} of {TOUR_STEPS.length}
            </span>
            <Button size="sm" onClick={handleNext} data-testid={card.cta ? "button-demo-intro-cta" : "button-demo-intro-next"}>
              {card.cta ?? "Next"}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (currentStep.fullScreenCard) {
    return (
      <>
        <style>{`
          @keyframes demo-spotlight-pulse {
            0%, 100% { opacity: 1; }
            50% { opacity: 0.6; }
          }
        `}</style>
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center"
          style={{ background: "rgba(0,0,0,0.85)" }}
          data-testid="demo-final-impact"
        >
          <div className="max-w-lg w-full mx-4 bg-background rounded-md border border-border shadow-2xl p-8 space-y-6 text-center">
            <h2 className="text-2xl font-bold tracking-tight">That's the whole record</h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              You have just seen one matter from first meeting to file.
              Book a 15-minute call to see how it would fit the way you work.
            </p>
            <div className="flex items-center justify-center gap-3 pt-2">
              <Button
                size="default"
                onClick={handleComplete}
                data-testid="button-tour-finish"
              >
                Book a 15-minute call
              </Button>
            </div>
            <div className="flex items-center gap-1.5 justify-center">
              <span className="text-xs text-muted-foreground">
                {stepIndex + 1} of {TOUR_STEPS.length}
              </span>
            </div>
          </div>
        </div>
      </>
    );
  }

  const isLast = stepIndex === TOUR_STEPS.length - 1;
  const isFirst = stepIndex === 0;
  const isActionRequired = currentStep.actionRequired === true;
  const isMobile = tooltipPos.isMobileSheet;
  // A sidebar step on a phone or tablet: the item lives in the section menu instead.
  const viaSectionMenu =
    !!NAV_LABELS[currentStep.target] &&
    !isShown(document.querySelector(`[data-testid="${currentStep.target}"]`));

  const tooltipContent = (
    <>
      <div className="flex items-center gap-2 mb-2">
        <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-primary text-primary-foreground text-xs font-bold flex-shrink-0">
          {stepIndex + 1}
        </span>
        <p className="text-sm font-semibold leading-tight">{currentStep.title}</p>
      </div>

      {elementMissing ? (
        <div className="flex items-start gap-2 mb-3 p-2 rounded-md bg-muted/50 border border-border">
          <ArrowRight className="w-3.5 h-3.5 text-primary mt-0.5 flex-shrink-0" />
          <p className="text-xs text-muted-foreground leading-relaxed">
            {currentStep.navigationHint ?? "The part of the page this step is about isn't showing."}
          </p>
        </div>
      ) : (
        <>
          <p className={`text-xs text-muted-foreground leading-relaxed mb-3 ${isMobile ? (viaSectionMenu ? "line-clamp-2" : "line-clamp-3") : ""}`}>
            {currentStep.description}
          </p>
          {viaSectionMenu && isActionRequired && !stepActionCompleted && (
            <div className="flex items-start gap-2 mb-3 p-2 rounded-md bg-muted/50 border border-border" data-testid="tour-section-menu-hint">
              <ArrowRight className="w-3.5 h-3.5 text-primary mt-0.5 flex-shrink-0" />
              <p className="text-xs text-muted-foreground leading-relaxed">
                Open the menu at the top of the page, then tap {NAV_LABELS[currentStep.target]}.
              </p>
            </div>
          )}
        </>
      )}

      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className="text-xs text-muted-foreground">
            {stepIndex + 1} of {TOUR_STEPS.length}
          </span>
        </div>
        {elementMissing && onRecover ? (
          <Button
            size="sm"
            onClick={() => {
              missCountRef.current = 0;
              onRecover(currentStep.target);
            }}
            data-testid="button-tour-recover"
          >
            Take me back
          </Button>
        ) : isActionRequired && !stepActionCompleted ? (
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-60" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-primary/70" />
            </span>
            Tap the highlighted area
          </div>
        ) : (
          <Button
            size="sm"
            onClick={isLast ? handleComplete : handleNext}
            data-testid="button-tour-next"
          >
            {isLast ? "Finish" : "Got it \u2192"}
          </Button>
        )}
      </div>
      <div className="flex gap-1 justify-center mt-3">
        {TOUR_STEPS.map((_, i) => (
          <div
            key={i}
            className={`h-1 rounded-full transition-all ${
              i === stepIndex ? "w-4 bg-primary" : "w-1 bg-muted-foreground/30"
            }`}
          />
        ))}
      </div>
    </>
  );

  const spotlightPad = 3;
  const mobileAtTop = tooltipPos.mobileSheetAtTop === true;

  if (currentStep.readingDock && stepActionCompleted) {
    return (
      <div
        className={`fixed z-[92] bg-background border border-border shadow-lg p-3 ${
          isMobile ? "left-0 right-0 bottom-0 rounded-t-lg" : "left-4 bottom-20 w-[260px] rounded-md"
        }`}
        data-testid="tour-tooltip"
      >
        <div className="flex items-center gap-2 mb-1.5">
          <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-primary text-primary-foreground text-xs font-bold flex-shrink-0">
            {stepIndex + 1}
          </span>
          <p className="text-sm font-semibold leading-tight">{currentStep.readingDock.title}</p>
        </div>
        <p className="text-xs text-muted-foreground leading-relaxed mb-2.5">{currentStep.readingDock.description}</p>
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">
            {stepIndex + 1} of {TOUR_STEPS.length}
          </span>
          <Button size="sm" onClick={handleNext} data-testid="button-tour-next">
            Continue {"\u2192"}
          </Button>
        </div>
      </div>
    );
  }

  if (isMobile) {
    return (
      <>
        <style>{`
          @keyframes demo-spotlight-pulse {
            0%, 100% { opacity: 1; }
            50% { opacity: 0.6; }
          }
        `}</style>
        <div
          className="fixed inset-0 z-[60] pointer-events-none"
          style={{ background: "rgba(0,0,0,0.35)" }}
        />
        {spotlightRect && (
          <div
            className="fixed z-[91] pointer-events-none rounded-md"
            style={{
              top: spotlightRect.top - spotlightPad,
              left: spotlightRect.left - spotlightPad,
              width: spotlightRect.width + spotlightPad * 2,
              height: spotlightRect.height + spotlightPad * 2,
              boxShadow: "0 0 0 3px hsl(var(--primary)), 0 0 16px 4px hsl(var(--primary) / 0.45)",
              animation: "demo-spotlight-pulse 1.8s ease-in-out infinite",
            }}
          />
        )}
        {yellowWashRect && (
          <div
            className="fixed z-[60] pointer-events-none rounded-md"
            style={{
              top: yellowWashRect.top,
              left: yellowWashRect.left,
              width: yellowWashRect.width,
              height: yellowWashRect.height,
              background: "rgba(253, 224, 71, 0.35)",
            }}
          />
        )}
        <div
          className={`fixed z-[92] left-0 right-0 bg-background shadow-lg p-4 ${
            mobileAtTop
              ? "top-0 border-b border-border rounded-b-lg"
              : "bottom-0 border-t border-border rounded-t-lg"
          }`}
          data-testid="tour-tooltip"
        >
          {tooltipContent}
        </div>
      </>
    );
  }

  return (
    <>
      <style>{`
        @keyframes demo-spotlight-pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.6; }
        }
        @keyframes demo-cursor-click {
          0% { transform: scale(1); }
          50% { transform: scale(0.75); }
          100% { transform: scale(1); }
        }
      `}</style>
      <div
        className="fixed inset-0 z-[60] pointer-events-none"
        style={{ background: "rgba(0,0,0,0.35)" }}
      />
      {spotlightRect && (
        <div
          className="fixed z-[91] pointer-events-none rounded-md"
          style={{
            top: spotlightRect.top - spotlightPad,
            left: spotlightRect.left - spotlightPad,
            width: spotlightRect.width + spotlightPad * 2,
            height: spotlightRect.height + spotlightPad * 2,
            boxShadow: "0 0 0 3px hsl(var(--primary)), 0 0 20px 6px hsl(var(--primary) / 0.45)",
            animation: "demo-spotlight-pulse 1.8s ease-in-out infinite",
          }}
        />
      )}
      {yellowWashRect && (
        <div
          className="fixed z-[60] pointer-events-none rounded-md"
          style={{
            top: yellowWashRect.top,
            left: yellowWashRect.left,
            width: yellowWashRect.width,
            height: yellowWashRect.height,
            background: "rgba(253, 224, 71, 0.35)",
          }}
        />
      )}
      {cursorPos && currentStep?.animatedCursor && (
        <div
          className="fixed z-[95] pointer-events-none"
          style={{
            top: cursorPos.y,
            left: cursorPos.x,
            transition: cursorAnimating ? "top 0.6s cubic-bezier(0.4,0,0.2,1), left 0.6s cubic-bezier(0.4,0,0.2,1)" : undefined,
            transform: "translate(-4px, -4px)",
          }}
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            style={{
              filter: "drop-shadow(0 2px 4px rgba(0,0,0,0.5))",
              animation: cursorAnimating ? "demo-cursor-click 0.5s ease-in-out 0.7s 1" : undefined,
            }}
          >
            <path
              d="M5 3L19 12L12 13L9 20L5 3Z"
              fill="white"
              stroke="black"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      )}
      <div
        className="ln-glass fixed z-[92] w-[300px] rounded-[18px] p-4"
        style={{ top: tooltipPos.top, left: tooltipPos.left }}
        data-testid="tour-tooltip"
      >
        {tooltipContent}
      </div>
    </>
  );
});
