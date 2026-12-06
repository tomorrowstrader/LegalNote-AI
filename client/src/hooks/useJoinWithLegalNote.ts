import { createElement, useState } from "react";
import { ToastAction } from "@/components/ui/toast";
import { isServiceCreditMessage, supportEmailLink } from "@shared/botSendGuard";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, getApiErrorMessage, queryClient } from "@/lib/queryClient";
import { askForMeetingAlerts } from "@/lib/meetingAlerts";
import { useLiveBotSessionOptional } from "@/contexts/LiveBotSessionContext";
import { closeMeetingStrip, openMeetingStripOnTop, setPendingMeetingUrl } from "@/lib/meetingStrip";

type JoinableMeeting = {
  id: string;
  title?: string | null;
  caseId?: string | null;
  meetingUrl?: string | null;
};

type DeployResponse = { importId?: string; botId?: string; rejoin?: boolean; message?: string };
type RefusalBody = { message?: string; alreadyActive?: boolean; importId?: string; botId?: string };

/** The JSON body of a refused request ("409: {...}"), if there is one. */
function refusalBody(error: unknown): RefusalBody | null {
  const raw = error instanceof Error ? error.message : "";
  const json = raw.replace(/^\d{3}:\s*/, "");
  try {
    return JSON.parse(json) as RefusalBody;
  } catch {
    return null;
  }
}

/**
 * One click from a meeting card or the meeting prompt: open the meeting and send
 * LegalNote in. The meeting opens first, inside the click, so pop-up blockers
 * allow it; the bot is sent while the meeting loads. Consent is taken in the
 * meeting. If a bot is already joining, waiting or in, the app follows that one
 * instead of sending another.
 */
export function useJoinWithLegalNote() {
  const { toast } = useToast();
  const liveBot = useLiveBotSessionOptional();
  const [pending, setPending] = useState(false);

  const follow = (meeting: JoinableMeeting, importId?: string, botId?: string) => {
    if (!liveBot || !importId || !botId) return;
    if (liveBot.session?.botId === botId) return;
    liveBot.startSession({
      importId,
      botId,
      caseId: meeting.caseId ?? null,
      caseTitle: meeting.title ?? null,
      meetingUrl: meeting.meetingUrl ?? "",
      consentMode: "in_meeting",
    });
  };

  /**
   * Call straight from the click handler. `meetingUrl` is the link to open now;
   * pass null when it is still being fetched, and a blank tab is held open for it.
   */
  const join = async (meeting: JoinableMeeting, meetingUrl: string | null, options: { openMeeting?: boolean } = {}) => {
    const openMeeting = options.openMeeting !== false;
    // The strip first: it carries the consent script and the pen, and an on-top window can only
    // open in the click. Then the meeting, before any await, or the browser treats it as an
    // unwanted pop-up. Browsers that allow one window per click block the meeting; the strip
    // then shows an Open the meeting button.
    const stripOpening = openMeetingStripOnTop();
    const meetingTab = openMeeting ? window.open(meetingUrl || "about:blank", "_blank") : null;
    if (openMeeting && !meetingTab && (meetingUrl || meeting.meetingUrl)) {
      const url = meetingUrl || meeting.meetingUrl || null;
      void stripOpening.then((ok) => {
        if (ok) setPendingMeetingUrl(url);
        else if (url) window.open(url, "_blank", "noopener,noreferrer");
      });
    }
    if (openMeeting && meetingTab && meetingUrl) {
      try {
        meetingTab.opener = null;
      } catch {
        // Cross-origin once loaded; nothing to clear.
      }
    }
    void askForMeetingAlerts();
    setPending(true);
    try {
      const data = await apiRequest<DeployResponse>("POST", `/api/scheduled-meetings/${meeting.id}/deploy-bot`);
      follow(meeting, data.importId, data.botId);
      toast({
        title: data.rejoin ? "LegalNote is going back in" : "LegalNote is joining",
        description: data.rejoin
          ? "Admit it if asked. It joins the same note, and consent already given still counts."
          : "Admit it from the waiting room if asked. The consent script will appear here once it's in.",
      });
      if (openMeeting && meetingTab && !meetingUrl && meeting.meetingUrl) {
        meetingTab.location.href = meeting.meetingUrl;
      }
    } catch (error) {
      const body = refusalBody(error);
      if (body?.alreadyActive) {
        // Already on its way in or in the call: follow it, don't send another.
        follow(meeting, body.importId, body.botId);
        toast({ title: "LegalNote is already on its way", description: body.message });
        if (openMeeting && meetingTab && !meetingUrl && meeting.meetingUrl) {
          meetingTab.location.href = meeting.meetingUrl;
        }
      } else {
        if (meetingTab && !meetingUrl) meetingTab.close();
        closeMeetingStrip();
        const message = getApiErrorMessage(error, "Please try again in a moment.");
        toast({
          title: "LegalNote couldn't join",
          description: message,
          variant: "destructive",
          // Out of credit: one click opens a ready-written email to support.
          ...(isServiceCreditMessage(message)
            ? {
                duration: 20000,
                action: createElement(
                  ToastAction,
                  { altText: "Email support", asChild: true },
                  createElement("a", { href: supportEmailLink(meeting.title) }, "Email support"),
                ),
              }
            : {}),
        });
      }
    } finally {
      setPending(false);
      queryClient.invalidateQueries({ queryKey: ["/api/scheduled-meetings"] });
    }
  };

  return { join, pending };
}
