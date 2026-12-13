import { useMutation, useQuery } from "@tanstack/react-query";
import { AlertCircle, Bot, CheckCircle2, Clock, Loader2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, getApiErrorMessage, queryClient } from "@/lib/queryClient";
import { askForMeetingAlerts } from "@/lib/meetingAlerts";
import { getSafeHttpsMeetingUrl } from "@/lib/meetingUrl";
import { openMeetingStripOnTop } from "@/lib/meetingStrip";
import { useLiveBotSessionOptional } from "@/contexts/LiveBotSessionContext";
import type { ScheduledMeeting } from "@shared/schema";

type ImportState = {
  id: string;
  botStatus: string | null;
  status: string;
  errorMessage?: string | null;
  consentConfirmed?: boolean;
};

export type LiveState = "joining" | "waiting" | "in" | "left" | "processing" | "unknown";

/**
 * LegalNote's progress in this meeting, from its recording record (the meeting's own record
 * does not follow it). One shared, polled query, so the card's badges and this line agree.
 */
export function useMeetingLive(meeting: Pick<ScheduledMeeting, "meetingImportId">): { state: LiveState; consentConfirmed: boolean; imp: ImportState | null } {
  const importId = meeting.meetingImportId;
  const { data } = useQuery<ImportState | null>({
    queryKey: ["meeting-live-import", importId],
    enabled: !!importId,
    refetchInterval: 5000,
    staleTime: 4000,
    queryFn: async () => {
      const res = await fetch(`/api/recall/import/${importId}`, { credentials: "include" });
      if (!res.ok) throw new Error(String(res.status));
      return (await res.json()) as ImportState;
    },
  });
  const imp = importId ? data ?? null : null;
  return { state: liveStateFor(imp), consentConfirmed: !!imp?.consentConfirmed, imp };
}

export function liveStateFor(imp: ImportState | null): LiveState {
  if (!imp) return "unknown";
  if (
    imp.status === "transcribing" ||
    imp.status === "completed" ||
    imp.status === "awaiting_assignment" ||
    // The note is being started; LegalNote is no longer in the call.
    (imp.status === "pending" && ["call_ended", "done", "recording_done"].includes(imp.botStatus || ""))
  ) {
    return "processing";
  }
  if (imp.status === "failed") return "left";
  switch (imp.botStatus) {
    case "joining":
    case "joining_call":
      return "joining";
    case "in_waiting_room":
      return "waiting";
    case "in_call_not_recording":
    case "in_call_recording":
      return "in";
    case "call_ended":
    case "done":
    case "recording_done":
    case "fatal":
    case "left_user_cancelled":
      return "left";
    default:
      return "unknown";
  }
}

/**
 * What LegalNote is doing in this meeting, shown on the dashboard card for the
 * whole meeting, with one button to send it back in if it has left.
 */
export function MeetingBotLiveStatus({ meeting }: { meeting: ScheduledMeeting }) {
  const { toast } = useToast();
  const liveBot = useLiveBotSessionOptional();
  // Keeps the last known state through a failed check (the query keeps its data).
  const { imp } = useMeetingLive(meeting);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["/api/scheduled-meetings"] });

  const sendBackIn = useMutation({
    mutationFn: async () => {
      void askForMeetingAlerts();
      return apiRequest<{ importId?: string; botId?: string; rejoin?: boolean; message?: string }>(
        "POST",
        `/api/scheduled-meetings/${meeting.id}/deploy-bot`,
      );
    },
    onSuccess: (data) => {
      // The floating live indicator follows the new bot.
      if (liveBot && data.importId && data.botId) {
        liveBot.startSession({
          importId: data.importId,
          botId: data.botId,
          caseId: meeting.caseId,
          caseTitle: meeting.title,
          meetingUrl: meeting.meetingUrl,
          consentMode: "in_meeting",
        });
      }
      toast({
        title: data.rejoin ? "LegalNote is going back in" : "LegalNote is joining",
        description: data.rejoin
          ? "Admit it from the waiting room if asked. The note is updated to cover the whole meeting (if you've edited or adopted it, an updated version is offered instead), and consent already given still counts."
          : "Admit it from the waiting room if asked.",
      });
      refresh();
    },
    onError: (error: unknown) => {
      toast({
        title: "LegalNote couldn't go back in",
        description: getApiErrorMessage(error, "Please try again in a moment."),
        variant: "destructive",
      });
      refresh();
    },
  });

  if (!meeting.meetingImportId || !imp) return null;
  const state = liveStateFor(imp);
  const declined = imp.botStatus === "left_consent_declined" || /declined consent/i.test(imp.errorMessage || "");

  const sendBackInButton = (variant: "default" | "outline") => (
    <Button
      size="sm"
      variant={variant}
      onClick={() => {
        // Reopen the meeting for the solicitor in this click (pop-up blockers allow it
        // only here), then send LegalNote back in.
        const url = getSafeHttpsMeetingUrl(meeting.meetingUrl);
        if (url) window.open(url, "_blank", "noopener,noreferrer");
        void openMeetingStripOnTop();
        sendBackIn.mutate();
      }}
      disabled={sendBackIn.isPending}
      data-testid={`button-send-back-in-${meeting.id}`}
    >
      {sendBackIn.isPending ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <RotateCcw className="w-3 h-3 mr-1" />}
      Send LegalNote back in
    </Button>
  );

  // The note is made as soon as LegalNote leaves. Sending it back in updates that note.
  if (state === "processing") {
    return (
      <div className="space-y-2" data-testid={`bot-live-status-${meeting.id}`}>
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <CheckCircle2 className="w-4 h-4 text-green-600 shrink-0" />
          LegalNote has left. The attendance note is being prepared.
        </div>
        {!declined && <div className="flex flex-wrap gap-2">{sendBackInButton("outline")}</div>}
      </div>
    );
  }

  if (state === "left") {
    return (
      <div
        className="rounded-md border border-amber-500/50 bg-amber-500/5 p-3 space-y-2"
        data-testid={`bot-live-status-${meeting.id}`}
      >
        <div className="flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div className="text-sm">
            <p className="font-medium">LegalNote has left the meeting</p>
            {imp.errorMessage && <p className="text-xs text-muted-foreground mt-0.5">{imp.errorMessage}</p>}
          </div>
        </div>
        {!declined && (
          <div className="flex flex-wrap gap-2">
            {sendBackInButton("default")}
          </div>
        )}
      </div>
    );
  }

  const line =
    state === "in"
      ? { icon: <Bot className="w-4 h-4 text-blue-600 shrink-0" />, text: "LegalNote is in the meeting." }
      : state === "waiting"
        ? {
            icon: <Clock className="w-4 h-4 text-amber-600 shrink-0" />,
            text: "LegalNote is in the waiting room. Ask the host to admit it.",
          }
        : state === "joining"
          ? { icon: <Loader2 className="w-4 h-4 animate-spin shrink-0" />, text: "LegalNote is joining…" }
          : null;
  if (!line) return null;
  return (
    <div className="flex items-center gap-2 text-sm text-muted-foreground" data-testid={`bot-live-status-${meeting.id}`}>
      {line.icon}
      {line.text}
    </div>
  );
}
