import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { format, formatDistanceToNowStrict, isPast } from "date-fns";
import { ArrowRight, Loader2, MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Case } from "@shared/schema";
import type { CaseSummary } from "@shared/caseSummary";
import { formatDuration } from "@shared/caseSummary";

/**
 * What a fee earner wants to know before opening a matter: when they last met,
 * whether the note is adopted, what is due next and when the audio goes.
 */
export function CaseRowDetails({ caseItem, onMore }: { caseItem: Case; onMore: () => void }) {
  const [, setLocation] = useLocation();
  const { data: summary, isLoading } = useQuery<CaseSummary>({
    queryKey: ["/api/cases", caseItem.id, "summary"],
  });

  const noteLabel = !summary
    ? ""
    : summary.attendanceNote.status === "none"
      ? "No note yet"
      : summary.attendanceNote.status === "approved"
        ? "Adopted"
        : `${summary.attendanceNote.total - summary.attendanceNote.approved} to adopt`;

  const audioLabel = !summary
    ? ""
    : !summary.audio.hasAudio
      ? "No audio"
      : summary.audio.allDeleted
        ? "Deleted"
        : summary.audio.expiresAt
          ? `Deleted in ${formatDistanceToNowStrict(new Date(summary.audio.expiresAt))}`
          : caseItem.litigationHold
            ? "Kept: litigation hold"
            : "Kept";

  return (
    <div
      className="border-t border-[var(--ln-hair-soft)] bg-[#fbf7ef] px-4 py-4 dark:bg-accent/10 animate-in fade-in slide-in-from-top-1 duration-200"
      onClick={(e) => e.stopPropagation()}
      data-testid={`row-details-${caseItem.id}`}
    >
      {isLoading || !summary ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" />Loading</div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_auto]">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
            <Fact label="Last meeting" value={summary.latestMeetingAt ? `${format(new Date(summary.latestMeetingAt), "d MMM")}${summary.latestMeetingTypeLabel ? `, ${summary.latestMeetingTypeLabel}` : ""}` : "None yet"} />
            <Fact label="Attendance note" value={noteLabel} />
            <Fact
              label="Deadline"
              value={caseItem.deadline ? format(new Date(caseItem.deadline), "d MMM yyyy") : "None set"}
              tone={caseItem.deadline && isPast(new Date(caseItem.deadline)) && !caseItem.reviewed ? "alert" : undefined}
            />
            <Fact label="Audio" value={audioLabel} />
          </dl>

          <div className="min-w-0">
            <p className="ln-cap mb-2">Next actions{summary.openActionItems > 3 ? `, 3 of ${summary.openActionItems}` : ""}</p>
            {summary.nextActions.length === 0 ? (
              <p className="text-sm text-[var(--ln-text)]">Nothing open.</p>
            ) : (
              <ul className="space-y-1.5">
                {summary.nextActions.map((a, i) => {
                  const overdue = a.dueDate && isPast(new Date(a.dueDate));
                  return (
                    <li key={i} className="flex items-start gap-2 text-sm">
                      <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${overdue ? "bg-red-500" : "bg-[#B08A45]"}`} aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className="line-clamp-2 text-foreground">{a.description}</span>
                        <span className={`text-xs ${overdue ? "text-red-600 dark:text-red-400" : "text-[var(--ln-text)]"}`}>
                          {[a.dueDate ? `Due ${format(new Date(a.dueDate), "d MMM")}` : "No due date", a.assignee].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
            {summary.totalDurationSeconds ? (
              <p className="mt-3 text-xs text-[var(--ln-text)]">
                {summary.meetingCount} {summary.meetingCount === 1 ? "meeting" : "meetings"}, {formatDuration(summary.totalDurationSeconds)} recorded
              </p>
            ) : null}
          </div>

          <div className="flex flex-row gap-2 lg:flex-col lg:items-stretch">
            <Button size="sm" className="gap-1.5" onClick={() => setLocation(`/case/${caseItem.id}`)} data-testid={`button-open-matter-${caseItem.id}`}>
              Open matter
              <ArrowRight className="w-3.5 h-3.5" />
            </Button>
            <Button size="sm" variant="secondary" className="gap-1.5" onClick={onMore} data-testid={`button-more-matter-${caseItem.id}`}>
              <MoreHorizontal className="w-3.5 h-3.5" />
              Quick actions
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function Fact({ label, value, tone }: { label: string; value: string; tone?: "alert" }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] uppercase tracking-wider text-[var(--ln-text)]">{label}</dt>
      <dd className={`mt-0.5 truncate ${tone === "alert" ? "font-medium text-red-600 dark:text-red-400" : "text-foreground"}`}>{value}</dd>
    </div>
  );
}
