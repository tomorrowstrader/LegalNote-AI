import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { differenceInCalendarDays, format, isThisYear } from "date-fns";
import { Link, useLocation } from "wouter";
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
 * The fee earner's open obligations (action items) and undertakings, including undertakings
 * spotted in meetings and not yet confirmed. Used by the dashboard's Needs attention labels,
 * the open items line on each meeting, and the list shown on a day with no meetings.
 */
export function useObligations() {
  const { data: actions } = useQuery<WithCase<ActionItem>[]>({ queryKey: ["/api/action-items/all"] });
  const { data: undertakings } = useQuery<WithCase<Undertaking>[]>({ queryKey: ["/api/undertakings/mine"] });
  const { data: toConfirm } = useQuery<ToConfirm[]>({ queryKey: ["/api/undertakings/to-confirm"] });

  return useMemo(() => {
    const matterName = (r: { caseTitle?: string; clientName?: string }) => r.caseTitle || r.clientName || "Matter";
    const rows: Row[] = [];
    for (const a of Array.isArray(actions) ? actions : []) {
      if (a.completed || a.status === "rejected") continue;
      rows.push({ key: `o-${a.id}`, kind: "obligation", text: a.description, caseId: a.caseId, matter: matterName(a), due: a.dueDate ? new Date(a.dueDate) : null });
    }
    for (const u of Array.isArray(undertakings) ? undertakings : []) {
      rows.push({ key: `u-${u.id}`, kind: "undertaking", text: u.wording, caseId: u.caseId, matter: matterName(u), due: u.deadline ? new Date(u.deadline) : null });
    }
    (Array.isArray(toConfirm) ? toConfirm : []).forEach((u, i) => {
      const due = u.deadline ? new Date(u.deadline) : null;
      rows.push({
        key: `c-${u.caseId}-${i}`,
        kind: "undertaking",
        text: u.wording,
        caseId: u.caseId,
        matter: matterName(u),
        due: due && !Number.isNaN(due.getTime()) ? due : null,
        toConfirm: true,
      });
    });
    const today = new Date();
    const daysTo = (d: Date) => differenceInCalendarDays(d, today);
    const toConfirmRows = rows.filter((r) => r.toConfirm);
    const undertakingsOverdue = rows.filter((r) => r.kind === "undertaking" && !r.toConfirm && r.due && daysTo(r.due) < 0);
    const obligationsDueToday = rows.filter((r) => r.kind === "obligation" && r.due && daysTo(r.due) === 0);
    const obligationsOverdue = rows.filter((r) => r.kind === "obligation" && r.due && daysTo(r.due) < 0);
    const openByCase = new Map<string, number>();
    for (const r of rows) openByCase.set(r.caseId, (openByCase.get(r.caseId) ?? 0) + 1);
    // Most pressing first: undertakings to confirm, then anything dated, closest first.
    const urgent = [...toConfirmRows, ...rows.filter((r) => !r.toConfirm && r.due).sort(byDeadline)];
    return { rows, urgent, toConfirmRows, undertakingsOverdue, obligationsDueToday, obligationsOverdue, openByCase };
  }, [actions, undertakings, toConfirm]);
}

/** On a meeting: how many obligations and undertakings are still open on its matter. */
export function MeetingOpenItems({ caseId }: { caseId: string | null | undefined }) {
  const { openByCase } = useObligations();
  const n = caseId ? openByCase.get(caseId) ?? 0 : 0;
  if (!caseId || n === 0) return null;
  return (
    <Link
      href={`/case/${caseId}?section=obligations`}
      className="text-xs text-[var(--ln-label)] border-b border-[rgba(176,138,69,0.35)] hover:text-foreground"
      data-testid={`link-open-items-${caseId}`}
    >
      {n === 1 ? "1 open item on this matter" : `${n} open items on this matter`}
    </Link>
  );
}

/** For a day with no meetings: what is due on the fee earner's matters instead. */
export function DueOnYourMatters({ limit = 5 }: { limit?: number }) {
  const { urgent } = useObligations();
  const [, setLocation] = useLocation();
  if (urgent.length === 0) return null;
  const shown = urgent.slice(0, limit);
  return (
    <div className="text-left" data-testid="due-on-your-matters">
      <p className="ln-cap mb-1">Due on your matters</p>
      <ul>
        {shown.map((r) => (
          <li key={r.key} className="border-t border-[var(--ln-hair-soft)] first:border-t-0">
            <button
              type="button"
              onClick={() => setLocation(`/case/${r.caseId}?section=${r.kind === "undertaking" ? "undertakings" : "obligations"}`)}
              className="w-full flex items-center gap-3.5 py-2 text-left hover:bg-[rgba(176,138,69,0.06)] rounded-md px-1 -mx-1"
              data-testid={`due-row-${r.key}`}
            >
              <span className="w-[88px] flex-shrink-0 font-mono text-xs tabular-nums">
                {r.toConfirm && !r.due ? (
                  <span className="text-[#8A5A12] font-medium uppercase tracking-[0.06em] text-[11px]">To confirm</span>
                ) : (
                  <DueLabel due={r.due} />
                )}
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-sm text-foreground truncate">{r.text}</span>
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
      {urgent.length > limit && (
        <button
          type="button"
          onClick={() => setLocation("/my-actions")}
          className="mt-2 text-xs text-[var(--ln-label)] border-b border-[rgba(176,138,69,0.35)] hover:text-foreground"
        >
          {urgent.length - limit} more
        </button>
      )}
    </div>
  );
}
