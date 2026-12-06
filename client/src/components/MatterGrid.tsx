import type { Case } from "@shared/schema";
import { format } from "date-fns";
import { caseStatusDot } from "@/lib/caseStatus";

export interface MatterGridItem {
  caseItem: Case;
  /** Shown first with a gilt edge, e.g. matched from the meeting invite. */
  likely?: boolean;
}

/**
 * The one matter picker layout: two columns on wider screens so more matters
 * are visible without a long scroll, full titles (wrapping, never cut off),
 * client and reference underneath, and the same status dots as the Matters list.
 */
export function MatterGrid({
  items,
  onPick,
  testIdPrefix = "matter-grid-item",
}: {
  items: MatterGridItem[];
  onPick: (caseItem: Case) => void;
  testIdPrefix?: string;
}) {
  return (
    <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {items.map(({ caseItem: c, likely }) => {
        const dot = caseStatusDot(c.status);
        return (
          <li key={c.id} className="min-w-0">
            <button
              type="button"
              onClick={() => onPick(c)}
              className={`flex h-full w-full flex-col gap-1 rounded-xl border px-3.5 py-3 text-left transition-colors hover:bg-[#f6efe3] dark:hover:bg-accent/30 ${
                likely
                  ? "border-[#B08A45]/60 bg-[#fffaf0] dark:border-amber-500/40 dark:bg-amber-500/5"
                  : "border-[var(--ln-hair-soft)] bg-white/70 dark:border-border dark:bg-card"
              }`}
              data-testid={`${testIdPrefix}-${c.id}`}
            >
              <span className="flex items-start justify-between gap-2">
                <span className="line-clamp-2 text-sm font-medium leading-snug text-foreground">{c.title}</span>
                {likely && (
                  <span className="shrink-0 rounded-full bg-[#B08A45]/15 px-2 py-0.5 text-[10.5px] font-medium text-[#7A5C25] dark:text-amber-300">
                    Likely match
                  </span>
                )}
              </span>
              <span className="truncate text-xs text-[var(--ln-text)]">
                {c.clientName || "No client name"}
                {c.matterReference ? ` · ${c.matterReference}` : ""}
              </span>
              <span className="mt-auto flex items-center gap-1.5 pt-1 text-[11px] text-[var(--ln-text)]">
                <span className={`h-1.5 w-1.5 rounded-full ${dot.color}`} aria-hidden="true" />
                {dot.label}
                <span aria-hidden="true">·</span>
                {format(new Date(c.updatedAt || c.createdAt), "d MMM yyyy")}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
