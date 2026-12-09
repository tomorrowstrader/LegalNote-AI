import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { differenceInCalendarDays, format, isThisYear } from "date-fns";
import { ListChecks } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import type { ActionItem, Undertaking } from "@shared/schema";

type WithCase<T> = T & { caseTitle?: string; clientName?: string };

type Row = {
  key: string;
  kind: "undertaking" | "obligation";
  text: string;
  caseId: string;
  matter: string;
  due: Date | null;
  /** Spotted in a meeting, not yet confirmed or dismissed. */
  toConfirm?: boolean;
};
type ToConfirm = { caseId: string; caseTitle?: string; clientName?: string; wording: string; deadline: string | null; sourceQuote: string };

type View = "urgent" | "undertakings" | "obligations";

const SHOWN = 6;

/** Overdue first, then closest deadline; anything without a date goes last. */
function byDeadline(a: Row, b: Row): number {
  if (a.due && b.due) return a.due.getTime() - b.due.getTime();
  if (a.due) return -1;
  if (b.due) return 1;
  return 0;
}

function DueLabel({ due }: { due: Date | null }) {
  if (!due) {
    return <span className="text-[var(--ln-label)]">No date</span>;
  }
  const days = differenceInCalendarDays(due, new Date());
  if (days < 0) {
    const over = -days;
    return (
      <span className="text-[#C42A1C] font-medium uppercase tracking-[0.06em] text-[11px]">
        {over === 1 ? "1 day over" : `${over} days over`}
      </span>
    );
  }
  if (days === 0) {
    return <span className="text-[#8A5A12] font-medium uppercase tracking-[0.06em] text-[11px]">Today</span>;
  }
  if (days === 1) return <span>Tomorrow</span>;
  if (days < 7) return <span>{format(due, "EEE d MMM")}</span>;
  return <span>{format(due, isThisYear(due) ? "d MMM" : "d MMM yyyy")}</span>;
}

/**
 * Dashboard panel: the fee earner's open obligations (action items) and outstanding
 * undertakings, most urgent first. Undertakings are in the default view on purpose:
 * a missed undertaking is a conduct matter, so it must not sit behind a tab only.
 */
export function ObligationsUndertakingsPanel() {
  const [, setLocation] = useLocation();
  const [view, setView] = useState<View>("urgent");

  const { data: actions, isLoading: actionsLoading } = useQuery<WithCase<ActionItem>[]>({
    queryKey: ["/api/action-items/all"],
  });
  const { data: undertakings, isLoading: undertakingsLoading } = useQuery<WithCase<Undertaking>[]>({
    queryKey: ["/api/undertakings/mine"],
  });

  const { data: toConfirm, isLoading: toConfirmLoading } = useQuery<ToConfirm[]>({
    queryKey: ["/api/undertakings/to-confirm"],
  });

  const { obligationRows, undertakingRows } = useMemo(() => {
    const matterName = (r: { caseTitle?: string; clientName?: string }) =>
      r.caseTitle || r.clientName || "Matter";
    const obligationRows: Row[] = (actions ?? [])
      .filter((a) => !a.completed && a.status !== "rejected")
      .map((a) => ({
        key: `o-${a.id}`,
        kind: "obligation",
        text: a.description,
        caseId: a.caseId,
        matter: matterName(a),
        due: a.dueDate ? new Date(a.dueDate) : null,
      }));
    const undertakingRows: Row[] = (undertakings ?? []).map((u) => ({
      key: `u-${u.id}`,
      kind: "undertaking",
      text: u.wording,
      caseId: u.caseId,
      matter: matterName(u),
      due: u.deadline ? new Date(u.deadline) : null,
    }));
    // Waiting to be confirmed: listed with the register so none is missed.
    (Array.isArray(toConfirm) ? toConfirm : []).forEach((u, i) => {
      const due = u.deadline ? new Date(u.deadline) : null;
      undertakingRows.push({
        key: `c-${u.caseId}-${i}`,
        kind: "undertaking",
        text: u.wording,
        caseId: u.caseId,
        matter: matterName(u),
        due: due && !Number.isNaN(due.getTime()) ? due : null,
        toConfirm: true,
      });
    });
    return { obligationRows, undertakingRows };
  }, [actions, undertakings, toConfirm]);

  const rows = useMemo(() => {
    if (view === "undertakings") return [...undertakingRows].sort(byDeadline);
    if (view === "obligations") return [...obligationRows].sort(byDeadline);
    // Most urgent: anything with a date, closest first. Undated obligations are left to
    // My actions; undated undertakings are counted in the footer so none is lost.
    // Undertakings waiting to be confirmed lead, dated or not: one missed is a conduct matter.
    const waiting = undertakingRows.filter((r) => r.toConfirm);
    const dated = [...undertakingRows.filter((r) => !r.toConfirm), ...obligationRows].filter((r) => r.due).sort(byDeadline);
    return [...waiting, ...dated];
  }, [view, obligationRows, undertakingRows]);

  const undatedUndertakings = undertakingRows.filter((r) => !r.due && !r.toConfirm).length;
  const loading = actionsLoading || undertakingsLoading || toConfirmLoading;
  const shown = rows.slice(0, SHOWN);

  const openRow = (r: Row) =>
    setLocation(`/case/${r.caseId}?section=${r.kind === "undertaking" ? "undertakings" : "obligations"}`);

  return (
    <Card data-testid="card-obligations-undertakings">
      <CardHeader>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <CardTitle className="flex items-center gap-2 text-lg">
            <ListChecks className="w-5 h-5" />
            Obligations and undertakings
          </CardTitle>
          <Tabs value={view} onValueChange={(v) => setView(v as View)}>
            <TabsList>
              <TabsTrigger value="urgent" data-testid="tab-urgent">Most urgent</TabsTrigger>
              <TabsTrigger value="undertakings" data-testid="tab-undertakings">
                Undertakings
                <span className="ml-1.5 font-mono text-[11px] text-[var(--ln-label)]">{undertakingRows.length}</span>
              </TabsTrigger>
              <TabsTrigger value="obligations" data-testid="tab-obligations">
                Obligations
                <span className="ml-1.5 font-mono text-[11px] text-[var(--ln-label)]">{obligationRows.length}</span>
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="space-y-3">
            {[0, 1, 2].map((i) => <Skeleton key={i} className="h-10 w-full" />)}
          </div>
        ) : shown.length === 0 ? (
          <p className="py-6 text-center text-sm text-[var(--ln-text)]" data-testid="text-obligations-empty">
            {view === "undertakings"
              ? "No outstanding undertakings on your matters."
              : view === "obligations"
                ? "No open obligations on your matters."
                : "Nothing with a deadline on your matters."}
          </p>
        ) : (
          <ul>
            {shown.map((r) => (
              <li key={r.key} className="border-t border-[var(--ln-hair-soft)] first:border-t-0">
                <button
                  type="button"
                  onClick={() => openRow(r)}
                  className="w-full flex items-center gap-3.5 py-2.5 text-left hover:bg-[rgba(176,138,69,0.06)] rounded-md px-1 -mx-1"
                  data-testid={`row-${r.key}`}
                >
                  <span className="w-[88px] flex-shrink-0 font-mono text-xs tabular-nums">
                    {r.toConfirm && !r.due ? (
                      <span className="text-[#8A5A12] font-medium uppercase tracking-[0.06em] text-[11px]">To confirm</span>
                    ) : (
                      <DueLabel due={r.due} />
                    )}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm truncate">{r.text}</span>
                    <span className="block text-xs text-[var(--ln-text)] truncate">
                      {r.kind === "undertaking" ? (
                        <span className="text-[#9C6B43] font-medium">{r.toConfirm ? "Undertaking to confirm" : "Undertaking"}</span>
                      ) : (
                        "Obligation"
                      )}
                      {" · "}
                      {r.matter}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-3 flex items-center justify-between gap-3 text-[13px] text-[var(--ln-text)]">
          <span data-testid="text-undated-undertakings">
            {undatedUndertakings > 0 && view !== "obligations"
              ? undatedUndertakings === 1
                ? "1 undertaking has no date set"
                : `${undatedUndertakings} undertakings have no date set`
              : rows.length > SHOWN
                ? `${rows.length - SHOWN} more`
                : ""}
          </span>
          <button
            type="button"
            onClick={() => setLocation("/my-actions")}
            className="text-[var(--ln-label)] border-b border-[rgba(176,138,69,0.35)] hover:text-foreground"
            data-testid="link-see-all-obligations"
          >
            See all obligations
          </button>
        </div>
      </CardContent>
    </Card>
  );
}
