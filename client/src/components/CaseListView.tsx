import { Fragment, useState, useRef, useEffect, useLayoutEffect, useCallback } from "react";
import { CaseRowDetails } from "@/components/CaseRowDetails";
import { CASE_STATUS_DOT, type CaseStatusKey } from "@/lib/caseStatus";
import { format, isPast, differenceInDays } from "date-fns";
import { ChevronRight, Shield } from "lucide-react";
import { motion } from "framer-motion";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { Case, PRACTICE_AREA_LABELS, type PracticeArea } from "@shared/schema";
import { useLocation } from "wouter";
import CaseDetailDrawer from "./CaseDetailDrawer";

// Hook for reduced motion preference
function useReducedMotion(): boolean {
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handler = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    mediaQuery.addEventListener('change', handler);
    return () => mediaQuery.removeEventListener('change', handler);
  }, []);

  return prefersReducedMotion;
}

interface CaseListViewProps {
  cases: Case[];
  onCaseClick?: (caseItem: Case) => void;
  amlActivityDates?: Record<string, string>;
  complianceEnabled?: boolean;
  selectedIds?: Set<string>;
  onSelectionChange?: (ids: Set<string>) => void;
  selectionEnabled?: boolean;
  /** Case ids to pulse after an attention chip is pressed. */
  spotlightIds?: string[];
  /** Bumps on each press so the same row can pulse again. */
  spotlightToken?: number;
  spotlightTone?: "overdue" | "review";
}

function scrollableAncestor(el: HTMLElement): HTMLElement | null {
  let node = el.parentElement;
  while (node && node !== document.body) {
    const oy = window.getComputedStyle(node).overflowY;
    if ((oy === "auto" || oy === "scroll") && node.scrollHeight > node.clientHeight + 1) return node;
    node = node.parentElement;
  }
  return null;
}

/**
 * Bring a group of highlighted rows fully into view, not just the edge of the first one:
 * the case list panel moves to the top of the screen, then its list scrolls so the
 * first highlighted row sits at the top with the rest beneath it.
 */
function scrollRowsIntoAttention(first: HTMLElement) {
  const behavior: ScrollBehavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  const panel = first.closest<HTMLElement>("[data-case-list-panel]") ?? document.getElementById("case-files");
  panel?.scrollIntoView({ behavior, block: "start" });
  const list = scrollableAncestor(first);
  if (list && panel?.contains(list)) {
    const header = list.querySelector<HTMLElement>("thead, [data-case-list-header]");
    const offset = header ? header.getBoundingClientRect().height + 8 : 8;
    const top = first.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop - offset;
    list.scrollTo({ top: Math.max(0, top), behavior });
  }
}

type CaseStatus = CaseStatusKey;

/**
 * Status dots encode workflow status only.
 * Urgency (overdue / urgent / soon) stays in the Priority column + deadline colour.
 */
const STATUS_DOT = CASE_STATUS_DOT;

const STATUS_LEGEND: Array<{ color: string; label: string; pulse?: boolean }> = [
  STATUS_DOT.pending,
  STATUS_DOT.processing,
  STATUS_DOT.review_required,
  STATUS_DOT.completed,
  STATUS_DOT.failed,
];

const RISK_AGEING_THRESHOLDS: Record<string, number> = {
  low: 365,
  medium: 183,
  high: 91,
};

function isRiskAgeingOverdue(caseItem: Case, amlActivityDates?: Record<string, string>): boolean {
  if (!caseItem.riskLevel || caseItem.archived || caseItem.reviewed) return false;
  const threshold = RISK_AGEING_THRESHOLDS[caseItem.riskLevel as string];
  if (!threshold) return false;
  const lastActivity = amlActivityDates?.[caseItem.id] ? new Date(amlActivityDates[caseItem.id]) : new Date(caseItem.createdAt);
  return differenceInDays(new Date(), lastActivity) > threshold;
}

function getStatusDot(caseItem: Case): { color: string; label: string; pulse?: boolean } {
  if (caseItem.reviewed) {
    return { color: STATUS_DOT.completed.color, label: "Reviewed" };
  }
  const status = caseItem.status as CaseStatus;
  return STATUS_DOT[status] ?? { color: "bg-muted-foreground", label: "Unknown" };
}

function getPriorityBadge(caseItem: Case) {
  if (caseItem.reviewed) {
    return (
      <Badge className="bg-emerald-500/15 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-400 border-emerald-500/30 text-xs font-medium">
        Reviewed
      </Badge>
    );
  }
  
  if (caseItem.deadline && isPast(new Date(caseItem.deadline))) {
    return (
      <Badge className="bg-red-500/15 text-red-700 dark:bg-red-500/20 dark:text-red-400 border-red-500/30 text-xs font-medium">
        Overdue
      </Badge>
    );
  }
  
  if (caseItem.priority === "urgent") {
    return (
      <Badge className="bg-red-500/15 text-red-700 dark:bg-red-500/20 dark:text-red-400 border-red-500/30 text-xs font-medium">
        Urgent
      </Badge>
    );
  }
  
  if (caseItem.priority === "deadline-soon") {
    return (
      <Badge className="bg-amber-500/15 text-amber-700 dark:bg-amber-500/20 dark:text-amber-400 border-amber-500/30 text-xs font-medium">
        Soon
      </Badge>
    );
  }
  
  return null;
}

export default function CaseListView({
  cases,
  amlActivityDates,
  complianceEnabled,
  selectedIds,
  onSelectionChange,
  selectionEnabled = false,
  spotlightIds,
  spotlightToken,
  spotlightTone = "overdue",
}: CaseListViewProps) {
  const [, setLocation] = useLocation();
  const [selectedCase, setSelectedCase] = useState<Case | null>(null);
  const [focusedIndex, setFocusedIndex] = useState<number>(-1);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef<(HTMLDivElement | null)[]>([]);
  const prefersReducedMotion = useReducedMotion();

  const selection = selectedIds ?? new Set<string>();
  const allSelected = cases.length > 0 && cases.every((c) => selection.has(c.id));
  const someSelected = cases.some((c) => selection.has(c.id)) && !allSelected;
  const spotlightSet = new Set(spotlightIds ?? []);
  const spotlightClass = spotlightTone === "review" ? "case-row-spotlight-amber" : "case-row-spotlight";

  useLayoutEffect(() => {
    if (spotlightToken == null || spotlightSet.size === 0) return;
    const rows: HTMLElement[] = [];
    let first: HTMLElement | null = null;
    cases.forEach((caseItem, index) => {
      const el = rowRefs.current[index];
      if (!el || !spotlightSet.has(caseItem.id)) return;
      if (!first) first = el;
      rows.push(el);
    });
    if (!first) return;

    // Restart the pulse before paint so a second tap replays it cleanly.
    rows.forEach((el) => {
      el.style.animation = "none";
    });
    void first.offsetWidth;
    rows.forEach((el) => {
      el.style.animation = "";
    });

    const target = first;
    const frame = window.requestAnimationFrame(() => {
      scrollRowsIntoAttention(target);
    });
    return () => window.cancelAnimationFrame(frame);
    // Restart only when the user presses an attention chip again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spotlightToken]);

  const handleToggleSelect = useCallback((caseId: string, checked: boolean) => {
    if (!onSelectionChange) return;
    const next = new Set(selection);
    if (checked) next.add(caseId);
    else next.delete(caseId);
    onSelectionChange(next);
  }, [onSelectionChange, selection]);

  const handleToggleSelectAll = useCallback((checked: boolean) => {
    if (!onSelectionChange) return;
    if (checked) {
      onSelectionChange(new Set(cases.map((c) => c.id)));
    } else {
      onSelectionChange(new Set());
    }
  }, [onSelectionChange, cases]);

  // A click expands the row in place (key facts, next actions); "Quick actions" opens the drawer.
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const handleRowClick = useCallback((caseItem: Case, index: number) => {
    setFocusedIndex(index);
    setExpandedId((prev) => (prev === caseItem.id ? null : caseItem.id));
  }, []);
  const openDrawer = useCallback((caseItem: Case) => {
    setSelectedCase(caseItem);
    setIsDrawerOpen(true);
  }, []);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (cases.length === 0) return;

    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setFocusedIndex(prev => {
          const next = prev < cases.length - 1 ? prev + 1 : prev;
          rowRefs.current[next]?.focus();
          return next;
        });
        break;
      case "ArrowUp":
        e.preventDefault();
        setFocusedIndex(prev => {
          const next = prev > 0 ? prev - 1 : 0;
          rowRefs.current[next]?.focus();
          return next;
        });
        break;
      case "Enter":
      case " ":
        e.preventDefault();
        if (focusedIndex >= 0 && focusedIndex < cases.length) {
          handleRowClick(cases[focusedIndex], focusedIndex);
        }
        break;
      case "Escape":
        if (isDrawerOpen) {
          e.preventDefault();
          setIsDrawerOpen(false);
        }
        break;
    }
  }, [cases, focusedIndex, isDrawerOpen, handleRowClick]);

  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isDrawerOpen) {
        setIsDrawerOpen(false);
      }
    };
    
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [isDrawerOpen]);

  if (cases.length === 0) {
    return null;
  }

  const gridCols = selectionEnabled
    ? "sm:grid-cols-[auto_auto_1fr_1fr_minmax(0,140px)_100px_100px_32px]"
    : "sm:grid-cols-[auto_1fr_1fr_minmax(0,140px)_100px_100px_32px]";
  const mobileGridCols = selectionEnabled
    ? "grid-cols-[auto_auto_1fr_auto]"
    : "grid-cols-[auto_1fr_auto]";

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-1 pb-2 text-xs text-muted-foreground" data-testid="case-status-legend">
        <span className="font-medium text-muted-foreground/80">Status</span>
        {STATUS_LEGEND.map((item) => (
          <span key={item.label} className="inline-flex items-center gap-1.5">
            <span
              className={cn(
                "w-2 h-2 rounded-full shrink-0",
                item.color,
                item.pulse && !prefersReducedMotion && "animate-pulse",
              )}
              aria-hidden
            />
            {item.label}
          </span>
        ))}
      </div>

      <TooltipProvider delayDuration={200}>
      <div 
        ref={listRef}
        className="divide-y divide-border rounded-lg border border-border bg-card overflow-hidden"
        role="listbox"
        aria-label="Case list"
        aria-multiselectable={selectionEnabled || undefined}
        onKeyDown={handleKeyDown}
      >
        {/* Header row */}
        <div data-case-list-header="" className={cn(
          "hidden sm:grid gap-3 px-4 py-2.5 bg-muted/50 text-xs font-medium text-muted-foreground uppercase tracking-wider items-center",
          gridCols,
        )}>
          {selectionEnabled && (
            <div className="flex items-center justify-center" onClick={(e) => e.stopPropagation()}>
              <Checkbox
                checked={allSelected ? true : someSelected ? "indeterminate" : false}
                onCheckedChange={(checked) => handleToggleSelectAll(checked === true)}
                aria-label="Select all cases"
                data-testid="checkbox-select-all-cases"
              />
            </div>
          )}
          <div className="w-3" aria-hidden />
          <div>Client</div>
          <div>Case Title</div>
          <div>Practice Area</div>
          <div className="flex items-center">Deadline</div>
          <div className="flex items-center">Priority</div>
          <div></div>
        </div>

        {/* Case rows */}
        {cases.map((caseItem, index) => {
          const statusDot = getStatusDot(caseItem);
          const priorityBadge = getPriorityBadge(caseItem);
          const isSelected = selectedCase?.id === caseItem.id && isDrawerOpen;
          const isFocused = focusedIndex === index;
          const isChecked = selection.has(caseItem.id);
          const isSpotlight = spotlightSet.has(caseItem.id);

          const isExpanded = expandedId === caseItem.id;
          return (
            <Fragment key={caseItem.id}>
            <motion.div
              ref={el => rowRefs.current[index] = el}
              onClick={() => handleRowClick(caseItem, index)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  handleRowClick(caseItem, index);
                }
              }}
              tabIndex={0}
              initial={prefersReducedMotion ? false : { opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ 
                duration: 0.2, 
                delay: prefersReducedMotion ? 0 : index * 0.03,
                ease: "easeOut"
              }}
              className={cn(
                "w-full text-left transition-colors duration-150 cursor-pointer",
                "hover:bg-muted/50 focus:bg-muted/50 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-primary/50",
                "grid gap-2 sm:gap-3 px-4 py-2.5",
                mobileGridCols,
                gridCols,
                isSelected && "bg-primary/5 border-l-2 border-l-primary",
                isFocused && !isSelected && "bg-muted/30",
                isChecked && "bg-primary/5",
                isSpotlight && spotlightClass,
              )}
              role="option"
              aria-selected={selectionEnabled ? isChecked : isSelected}
              aria-expanded={isExpanded}
              data-testid={`row-case-${caseItem.id}`}
              data-spotlight={isSpotlight ? spotlightTone : undefined}
            >
              {selectionEnabled && (
                <div
                  className="flex items-center justify-center"
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                >
                  <Checkbox
                    checked={isChecked}
                    onCheckedChange={(checked) => handleToggleSelect(caseItem.id, checked === true)}
                    aria-label={`Select ${caseItem.clientName}`}
                    data-testid={`checkbox-case-${caseItem.id}`}
                  />
                </div>
              )}

              {/* Workflow status indicator */}
              <div className="flex items-center justify-center pt-0.5">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span
                      className={cn(
                        "w-2.5 h-2.5 rounded-full ring-2 ring-background shadow-sm transition-transform duration-150",
                        statusDot.color,
                        statusDot.pulse && !prefersReducedMotion && "animate-pulse",
                      )}
                      aria-label={`Status: ${statusDot.label}`}
                      data-testid={`status-dot-${caseItem.id}`}
                    />
                  </TooltipTrigger>
                  <TooltipContent side="right" className="text-xs">
                    {statusDot.label}
                  </TooltipContent>
                </Tooltip>
              </div>

              {/* Client name */}
              <div className="min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <p className="font-medium text-foreground truncate text-sm">
                    {caseItem.clientName}
                  </p>
                  {/* Mobile: the badge sits by the name, so the matter gets the full width below */}
                  {priorityBadge && <div className="sm:hidden shrink-0">{priorityBadge}</div>}
                </div>
                {/* Mobile: the matter below the client, on up to two lines */}
                <p className="text-xs text-muted-foreground line-clamp-2 break-words sm:hidden mt-0.5" title={caseItem.title}>
                  {caseItem.title}
                </p>
              </div>

              {/* Case title - desktop only */}
              <div className="hidden sm:block min-w-0">
                <p className="text-sm text-muted-foreground line-clamp-2 break-words" title={caseItem.title}>
                  {caseItem.title}
                </p>
              </div>

              {/* Practice area - desktop only */}
              <div className="hidden sm:flex items-center min-w-0">
                {caseItem.practiceArea ? (
                  <Badge variant="outline" className="text-[11px] truncate max-w-full no-default-hover-elevate no-default-active-elevate" data-testid={`badge-practice-${caseItem.id}`}>
                    {PRACTICE_AREA_LABELS[caseItem.practiceArea as PracticeArea] || caseItem.practiceArea}
                  </Badge>
                ) : (
                  <span className="text-muted-foreground/50 text-xs">-</span>
                )}
              </div>

              {/* Deadline */}
              <div className="hidden sm:flex items-center text-sm text-muted-foreground">
                {caseItem.deadline ? (
                  <span className={cn(
                    isPast(new Date(caseItem.deadline)) && !caseItem.reviewed && "text-red-600 dark:text-red-400 font-medium"
                  )}>
                    {format(new Date(caseItem.deadline), "d MMM")}
                  </span>
                ) : (
                  <span className="text-muted-foreground/50">-</span>
                )}
              </div>

              {/* Priority badge */}
              <div className="hidden sm:flex items-center gap-1.5">
                {priorityBadge || <span className="text-muted-foreground/50 text-xs">Normal</span>}
                {complianceEnabled && caseItem.riskLevel && (
                  <Badge className={cn(
                    "text-xs no-default-hover-elevate no-default-active-elevate",
                    caseItem.riskLevel === "high" && "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300",
                    caseItem.riskLevel === "medium" && "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
                    caseItem.riskLevel === "low" && "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300",
                  )} data-testid={`badge-risk-${caseItem.id}`}>
                    {(caseItem.riskLevel as string).charAt(0).toUpperCase()}
                  </Badge>
                )}
                {complianceEnabled && isRiskAgeingOverdue(caseItem, amlActivityDates) && (
                  <Badge
                    className="text-xs cursor-pointer bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300"
                    onClick={(e) => {
                      e.stopPropagation();
                      setLocation(`/case/${caseItem.id}?tab=compliance`);
                    }}
                    data-testid={`badge-aml-overdue-${caseItem.id}`}
                  >
                    <Shield className="w-3 h-3 mr-0.5" />
                    AML Review
                  </Badge>
                )}
              </div>

              {/* Arrow indicator + mobile badge */}
              <div className="flex items-center gap-2 justify-end">
                <ChevronRight className={cn(
                  "w-4 h-4 text-muted-foreground/50 transition-transform duration-150",
                  isExpanded && "rotate-90 text-foreground"
                )} />
              </div>
            </motion.div>
            {isExpanded && <CaseRowDetails caseItem={caseItem} onMore={() => openDrawer(caseItem)} />}
            </Fragment>
          );
        })}
      </div>
      </TooltipProvider>

      {/* Case Detail Drawer */}
      <CaseDetailDrawer
        caseItem={selectedCase}
        open={isDrawerOpen}
        onOpenChange={setIsDrawerOpen}
      />
    </>
  );
}
