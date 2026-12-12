import { ArrowRight, ListTodo } from "lucide-react";
import { Button } from "@/components/ui/button";

type StripItem = { status: string; meetingSessionId?: string | null };

/**
 * Under a meeting's documents: what that meeting committed people to, and a way
 * straight to them. Says how many still need approving so it is not skipped.
 */
export function MeetingObligationsStrip({
  items,
  meetingId,
  meetingCount,
  hasTranscript,
  noun = "obligation",
  onOpen,
}: {
  items: StripItem[];
  /** The meeting on screen; null on a matter with no meetings (all obligations count). */
  meetingId: string | null;
  meetingCount: number;
  hasTranscript: boolean;
  noun?: "obligation" | "action point";
  onOpen: () => void;
}) {
  const fromMeeting = meetingId ? items.filter((i) => i.meetingSessionId === meetingId) : items;
  const toApprove = fromMeeting.filter((i) => i.status !== "approved").length;
  // Nothing to say until the meeting has a transcript to take them from.
  if (fromMeeting.length === 0 && !hasTranscript) return null;

  const plural = (n: number) => `${n} ${noun}${n === 1 ? "" : "s"}`;
  const where = meetingId && meetingCount > 1 ? "This meeting" : "This matter";
  const message =
    fromMeeting.length === 0
      ? `${where}: no ${noun}s listed yet`
      : toApprove > 0
        ? `${where}: ${plural(fromMeeting.length)}, ${toApprove} to approve`
        : `${where}: ${plural(fromMeeting.length)}, all approved`;
  const action = fromMeeting.length === 0 ? "Find them" : toApprove > 0 ? "Review and approve" : "View";

  return (
    <div
      className="flex items-center justify-between gap-3 flex-wrap rounded-lg border bg-card px-4 py-2.5"
      data-testid="strip-meeting-obligations"
    >
      <div className="flex items-center gap-2 text-sm min-w-0">
        <ListTodo className="w-4 h-4 shrink-0 text-muted-foreground" />
        <span className="truncate" data-testid="text-meeting-obligations">{message}</span>
      </div>
      <Button
        size="sm"
        variant={toApprove > 0 ? "default" : "outline"}
        className="gap-1.5 shrink-0"
        onClick={onOpen}
        data-testid="button-open-meeting-obligations"
      >
        {action}
        <ArrowRight className="w-3.5 h-3.5" />
      </Button>
    </div>
  );
}
