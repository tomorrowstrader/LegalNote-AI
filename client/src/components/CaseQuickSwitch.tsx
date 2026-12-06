import { useState, useEffect, useRef, useLayoutEffect } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { ChevronDown, Briefcase, Loader2, FolderOpen, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { format } from "date-fns";
import type { Case } from "@shared/schema";
import { caseStatusDot } from "@/lib/caseStatus";

export default function CaseQuickSwitch() {
  const [location, setLocation] = useLocation();
  const caseMatch = location.match(/\/case\/([^/]+)/);
  const currentCaseId = caseMatch ? caseMatch[1] : null;
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  const { data: cases = [], isLoading } = useQuery<Case[]>({
    queryKey: ["/api/cases"],
    enabled: open,
  });

  const { data: currentCaseData } = useQuery<Case>({
    queryKey: ["/api/cases", currentCaseId],
    enabled: !!currentCaseId,
  });

  const recentCases = cases
    .filter((c) => !c.archived)
    .sort(
      (a, b) =>
        new Date(b.updatedAt || b.createdAt).getTime() -
        new Date(a.updatedAt || a.createdAt).getTime()
    )
    .slice(0, 8);

  const handleCaseSelect = (caseId: string) => {
    setLocation(`/case/${caseId}`);
    setOpen(false);
  };

  // The panel lives on the top layer (portal) so sticky page headers can never cut through it.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const r = triggerRef.current?.getBoundingClientRect();
      if (!r) return;
      const width = Math.min(448, window.innerWidth - 16);
      setPos({ top: r.bottom + 8, left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)) });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleClick = (e: MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t) || panelRef.current?.contains(t)) return;
      setOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  const panel = open && pos && (
    <div
      ref={panelRef}
      style={{ top: pos.top, left: pos.left }}
      className="fixed z-[80] w-[min(28rem,calc(100vw-1rem))] overflow-hidden rounded-2xl border border-[var(--ln-hair,#e6ddd0)] bg-[var(--ln-paper,#fffdf8)] shadow-2xl dark:border-border dark:bg-popover animate-in fade-in slide-in-from-top-1 duration-150"
      data-testid="panel-recent-cases"
      role="dialog"
      aria-label="Recent matters"
    >
      <div className="flex items-center justify-between gap-3 px-4 pt-3.5 pb-2">
        <span className="ln-cap">Recent matters</span>
        <Button
          size="sm"
          variant="ghost"
          className="h-7 text-xs px-2 gap-1.5"
          onClick={() => {
            setLocation("/cases");
            setOpen(false);
          }}
          data-testid="quick-switch-view-all"
        >
          <FolderOpen className="w-3.5 h-3.5" />
          All matters
        </Button>
      </div>

      <div className="max-h-[min(26rem,calc(100dvh-8rem))] overflow-y-auto overscroll-contain px-2 pb-2">
        {isLoading ? (
          <div className="flex items-center justify-center py-10">
            <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
          </div>
        ) : recentCases.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-10 text-center px-4">
            <Briefcase className="w-7 h-7 text-muted-foreground mb-2" />
            <p className="text-sm text-muted-foreground">No matters yet</p>
          </div>
        ) : (
          <ul className="divide-y divide-[var(--ln-hair-soft)] dark:divide-border">
            {recentCases.map((caseItem) => {
              const isCurrent = currentCaseId === caseItem.id;
              const dot = caseStatusDot(caseItem.status);
              return (
                <li key={caseItem.id}>
                  <button
                    type="button"
                    onClick={() => handleCaseSelect(caseItem.id)}
                    aria-current={isCurrent ? "page" : undefined}
                    className={`group flex w-full items-center gap-3 rounded-lg px-2.5 py-2.5 text-left transition-colors hover:bg-[#f6efe3] dark:hover:bg-accent/30 ${
                      isCurrent ? "bg-[#f6efe3] dark:bg-accent/20" : ""
                    }`}
                    data-testid={`quick-switch-case-${caseItem.id}`}
                  >
                    <span className={`h-2 w-2 shrink-0 rounded-full ${dot.color}`} title={dot.label} aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-foreground">{caseItem.title}</span>
                      <span className="block truncate text-xs text-[var(--ln-text)]">
                        {caseItem.clientName || "No client name"}
                        {" · "}
                        {format(new Date(caseItem.updatedAt || caseItem.createdAt), "d MMM")}
                        {" · "}
                        {dot.label}
                      </span>
                    </span>
                    {isCurrent ? (
                      <span className="shrink-0 text-[11px] text-[var(--ln-text)]">Open now</span>
                    ) : (
                      <ArrowRight className="w-3.5 h-3.5 shrink-0 text-[var(--ln-text)] opacity-0 transition-opacity group-hover:opacity-100" />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );

  return (
    <div className="relative hidden xl:block" ref={triggerRef}>
      <Button
        variant="ghost"
        size="sm"
        className="flex shrink-0 gap-2 text-[var(--ln-text)] hover:text-foreground max-w-[200px]"
        onClick={() => setOpen((o) => !o)}
        data-testid="button-case-quick-switch"
        aria-label="Recent matters"
        aria-expanded={open}
      >
        <Briefcase className="w-4 h-4 flex-shrink-0" />
        <span className="truncate hidden 2xl:inline">
          {currentCaseData ? currentCaseData.title : "Switch matter"}
        </span>
        <ChevronDown className="w-3 h-3 flex-shrink-0" />
      </Button>
      {panel && typeof document !== "undefined" ? createPortal(panel, document.body) : null}
    </div>
  );
}
