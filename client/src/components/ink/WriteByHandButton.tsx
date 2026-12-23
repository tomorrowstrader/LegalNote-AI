import { useLocation } from "wouter";
import { PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePen } from "@/lib/penSession";
import { openPenStrip } from "@/lib/meetingStrip";

/**
 * On a meeting card, for a fee earner with a pen: the strip beside them becomes the handwriting
 * bar for this meeting (in person, or any meeting). Without an on-top window (not Chrome or Edge),
 * the write page opens instead.
 */
export function WriteByHandButton({ meeting, caseTitle }: { meeting: { id: string; title: string; startTime: string | Date; endTime?: string | Date | null }; caseTitle?: string | null }) {
  const pen = usePen();
  const [, setLocation] = useLocation();
  if (!pen.access) return null;
  return (
    <Button
      size="sm"
      variant="outline"
      onClick={() => {
        // Opening the on-top window must happen in the click itself.
        // With no end time in the calendar, an hour is assumed.
        const end = meeting.endTime ? new Date(meeting.endTime).getTime() : new Date(meeting.startTime).getTime() + 60 * 60_000;
        void openPenStrip({ id: meeting.id, title: meeting.title, caseTitle: caseTitle ?? null, endsAt: Number.isFinite(end) ? end : null }).then((ok) => {
          if (!ok) setLocation(`/write?scheduledMeetingId=${encodeURIComponent(meeting.id)}`);
        });
      }}
      data-testid={`button-write-by-hand-${meeting.id}`}
    >
      <PenLine className="w-3 h-3 mr-1" />
      Write by hand
    </Button>
  );
}
