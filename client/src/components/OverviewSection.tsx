import { useState } from "react";
import { FileText, Eye, ShieldCheck, ClipboardCheck } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import StatsCard from "@/components/StatsCard";

// Moved from the dashboard (December 2026) so the dashboard shows what needs doing next,
// and the figures live on the Summary page instead.
interface ProductivityStats {
  totalCases: number;
  awaitingReview: number;
  evidenceCompletePercent: number;
  documentationRate: number;
  thisMonthCases: number;
  monthlyTrend: "up" | "down" | "neutral";
  monthlyChange: number;
}

type StatsRange = "7d" | "30d" | "all";

export function OverviewSection() {
  const [statsRange, setStatsRange] = useState<StatsRange>("all");

  const { data: productivityStats } = useQuery<ProductivityStats>({
    queryKey: ["/api/dashboard/productivity-stats", statsRange],
    queryFn: async () => {
      const params = statsRange !== "all" ? `?range=${statsRange}` : "";
      const res = await fetch(`/api/dashboard/productivity-stats${params}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch stats");
      return res.json();
    },
  });

  return (
    <section className="mb-12" data-testid="section-overview">
      <div className="flex items-center justify-between mb-3">
        <span className="ln-cap">Overview</span>
        <div className="flex items-center gap-1 rounded-full p-1 border border-[var(--ln-hair-soft)] bg-[rgba(244,236,225,.85)] dark:bg-white/5">
          {([
            { value: "7d", label: "Last 7 days" },
            { value: "30d", label: "Last 30 days" },
            { value: "all", label: "All time" },
          ] as const).map(opt => (
            <button
              key={opt.value}
              onClick={() => setStatsRange(opt.value)}
              className={`px-3 py-1 text-xs font-medium rounded-full transition-colors ${
                statsRange === opt.value
                  ? "bg-[#FFFDF8] text-foreground shadow-sm dark:bg-white/10"
                  : "text-[var(--ln-text)]"
              }`}
              data-testid={`button-stats-range-${opt.value}`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
      <div className="grid gap-4 sm:gap-5 grid-cols-2 lg:grid-cols-4">
        <StatsCard
          title="Matters"
          value={productivityStats?.totalCases ?? 0}
          icon={FileText}
          description={`${productivityStats?.thisMonthCases ?? 0} this month`}
          variant="ring"
          ringColor="primary"
        />
        <StatsCard
          title="Awaiting review"
          value={productivityStats?.awaitingReview ?? 0}
          icon={Eye}
          description="ready for sign-off"
          variant="ring"
          ringColor="amber"
        />
        <StatsCard
          title="Defensibility ready"
          value={productivityStats?.evidenceCompletePercent ?? 0}
          icon={ShieldCheck}
          suffix="%"
          description="protected & audit-ready"
          variant="ring"
          ringColor="emerald"
        />
        <StatsCard
          title="Documented"
          value={productivityStats?.documentationRate ?? 0}
          icon={ClipboardCheck}
          suffix="%"
          description="matters with attendance notes"
          variant="ring"
          ringColor="blue"
        />
      </div>
    </section>
  );
}
