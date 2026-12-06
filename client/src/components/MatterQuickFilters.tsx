import { useEffect, useState } from "react";
import { CalendarClock, X } from "lucide-react";
import { PRACTICE_AREA_LABELS, type PracticeArea } from "@shared/schema";
import { EMPTY_MATTER_FILTERS, practiceAreasPresent, type MatterFilterState } from "@shared/matterFilters";

const STORAGE_KEY = "ln.matterQuickFilters";

/** Quick filters remembered on this device, so "my practice areas" stays set between visits. */
export function useMatterQuickFilters(): [MatterFilterState, (next: MatterFilterState) => void] {
  const [filters, setFilters] = useState<MatterFilterState>(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) return { ...EMPTY_MATTER_FILTERS, ...JSON.parse(raw) };
    } catch {
      // ignore
    }
    return EMPTY_MATTER_FILTERS;
  });
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(filters));
    } catch {
      // ignore
    }
  }, [filters]);
  return [filters, setFilters];
}

const chip = (on: boolean) =>
  `inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors ${
    on
      ? "border-[#2E221B] bg-[#2E221B] text-[#F6EBDD] dark:border-[#D9B870] dark:bg-[#D9B870] dark:text-[#2E221B]"
      : "border-[var(--ln-hair)] text-[var(--ln-text)] hover:bg-[#f6efe3] dark:hover:bg-accent/30"
  }`;

export function MatterQuickFilters({
  matters,
  filters,
  onChange,
  dueThisWeekCount,
}: {
  matters: Array<{ practiceArea?: string | null }>;
  filters: MatterFilterState;
  onChange: (next: MatterFilterState) => void;
  dueThisWeekCount?: number;
}) {
  const areas = practiceAreasPresent(matters);
  // Keep a chosen area visible even if it has no matters in the current tab.
  for (const a of filters.practiceAreas) if (!areas.some((x) => x.area === a)) areas.push({ area: a, count: 0 });
  const active = filters.dueThisWeek || filters.practiceAreas.length > 0;
  const toggleArea = (area: string) =>
    onChange({
      ...filters,
      practiceAreas: filters.practiceAreas.includes(area)
        ? filters.practiceAreas.filter((a) => a !== area)
        : [...filters.practiceAreas, area],
    });

  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Quick filters" data-testid="matter-quick-filters">
      <button
        type="button"
        className={chip(filters.dueThisWeek)}
        aria-pressed={filters.dueThisWeek}
        onClick={() => onChange({ ...filters, dueThisWeek: !filters.dueThisWeek })}
        data-testid="filter-due-this-week"
      >
        <CalendarClock className="h-3.5 w-3.5" />
        Due this week{typeof dueThisWeekCount === "number" ? ` (${dueThisWeekCount})` : ""}
      </button>
      {areas.length > 1 &&
        areas.map(({ area }) => (
          <button
            key={area}
            type="button"
            className={chip(filters.practiceAreas.includes(area))}
            aria-pressed={filters.practiceAreas.includes(area)}
            onClick={() => toggleArea(area)}
            data-testid={`filter-area-${area}`}
          >
            {PRACTICE_AREA_LABELS[area as PracticeArea] ?? area}
          </button>
        ))}
      {active && (
        <button
          type="button"
          className="inline-flex items-center gap-1 px-2 py-1 text-xs text-[var(--ln-text)] hover:text-foreground"
          onClick={() => onChange(EMPTY_MATTER_FILTERS)}
          data-testid="filter-clear"
        >
          <X className="h-3 w-3" />
          Clear
        </button>
      )}
    </div>
  );
}
