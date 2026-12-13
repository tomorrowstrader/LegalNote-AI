import { autoLeaveReason } from "@shared/liveBotLifecycle";
import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { ExternalLink, Loader2, Video, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import MeetingToMatterProcessingOverlay, {
  type ProcessingStep,
} from "@/components/MeetingToMatterProcessingOverlay";
import RecordingControlCenter, {
  ControlCenterActionButton,
} from "@/components/RecordingControlCenter";
import { useLiveBotSession, type LiveBotPhase } from "@/contexts/LiveBotSessionContext";
import { useMeetingNotesPopout } from "@/hooks/useMeetingNotesPopout";
import { InMeetingConsentPanel } from "@/components/InMeetingConsentPanel";
import { MeetingStrip } from "@/components/MeetingStrip";
import { PipPortal } from "@/components/ConsentPip";
import {
  closeMeetingStrip,
  openMeetingStripOnTop,
  openMeetingStripWindow,
  stripOpensInTab,
  meetingStripPath,
  useMeetingStripOwner,
  useMeetingStripWindow,
} from "@/lib/meetingStrip";
import { alertLegalNoteAdmitted, alertLegalNoteWaiting } from "@/lib/meetingAlerts";
import { setLiveMeetingActive, showMeetingNotice, useMeetingNotice, useMeetingStatusNotices } from "@/lib/meetingNotices";
import { createProcessingStepTimer } from "@/lib/processingStepTimer";
import {
  flushMeetingNotesToCase,
  hasMeetingNotesDraft,
  liveBotDraftKey,
} from "@/lib/meetingNotesDraft";
import { useToast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";

function phaseLabel(phase: LiveBotPhase): string {
  switch (phase) {
    case "waiting":
      return "Waiting to join";
    case "joining":
      return "Joining call";
    case "recording":
      return "In meeting";
    case "ended":
      return "Call ended";
    case "processing":
      return "Producing notes";
    case "complete":
      return "Documents ready";
    case "awaiting_assignment":
      return "Assign recording";
    case "error":
      return "Meeting not captured";
    default:
      return "Live meeting";
  }
}

function phaseToProcessingStep(phase: LiveBotPhase): ProcessingStep {
  if (phase === "complete") return "complete";
  if (phase === "processing") return "processing";
  if (phase === "ended") return "uploading";
  return "saving";
}

function formatSlimElapsed(total: number): string {
  const s = Math.max(0, Math.floor(total));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}

function phaseTone(phase: LiveBotPhase): "recording" | "live" | "processing" {
  if (phase === "recording") return "recording";
  if (phase === "ended" || phase === "processing") return "processing";
  return "live";
}

/**
 * Global bottom-right status for live LegalNote video bots.
 * Survives closing LiveBotModal and drives Meeting to Matter when the call ends.
 * Hosts the in-meeting notes capture panel while the bot is live.
 */
export function LiveBotSessionIndicator() {
  const {
    session,
    phase,
    botStatus,
    consentConfirmed,
    elapsedSeconds,
    waitRemainingLabel,
    panelOpen,
    setPanelOpen,
    liveBotModalOpen,
    clearSession,
    cancelSession,
    stopSession,
    cancelling,
    stopping,
    errorMessage,
    subCode,
  } = useLiveBotSession();
  // LegalNote left by itself (long silence, everyone gone): say so in the end dialog.
  const leftReason = autoLeaveReason(subCode);
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [processingStep, setProcessingStep] = useState<ProcessingStep>("saving");
  const [didToastEnd, setDidToastEnd] = useState(false);
  const flushedRef = useRef<string | null>(null);
  const stripWindow = useMeetingStripWindow();
  // The strip may be showing the pen for an in-person meeting instead; leave that one alone.
  const stripIsBot = useMeetingStripOwner() === "bot";
  const autoMinimizedRef = useRef<string | null>(null);

  const notesActive =
    !!session &&
    (phase === "joining" || phase === "waiting" || phase === "recording");

  // One short line at the top of the panel for what LegalNote is doing in the meeting.
  const notice = useMeetingNotice();
  useMeetingStatusNotices({ active: notesActive, botStatus, consentConfirmed });
  // While the meeting is live, app pop-ups move clear of the meeting's floating video.
  useEffect(() => {
    setLiveMeetingActive(notesActive);
  }, [notesActive]);
  useEffect(() => () => setLiveMeetingActive(false), []);

  const draftKey = session ? liveBotDraftKey(session.importId) : null;
  const {
    popoutOpen,
    focusPopout,
    closePopout,
  } = useMeetingNotesPopout(draftKey, {
    active: notesActive,
    caseTitle: session?.caseTitle,
    liveLabel: phase === "recording" ? "Recording" : phaseLabel(phase),
    elapsedSeconds,
  });

  // On-top strip on Chrome and Edge; an ordinary window at the screen's right edge elsewhere.
  const handleOpenStrip = () => {
    if (!session) return;
    // A phone can't show two windows side by side: open the notes in this tab, with a way back.
    if (stripOpensInTab()) {
      setLocation(meetingStripPath(session.importId, session.caseTitle));
      return;
    }
    void openMeetingStripOnTop().then((ok) => {
      if (ok) return;
      if (!openMeetingStripWindow(session.importId, session.caseTitle)) {
        toast({
          title: "Couldn't open the LegalNote strip",
          description: "Allow pop-ups for LegalNote, then try again.",
          variant: "destructive",
        });
      }
    });
  };

  // Close the strip once the meeting is over: only after it was live, never a strip opened
  // just before LegalNote's session starts (that closed it at once and lost the meeting).
  const wasActiveRef = useRef(false);
  useEffect(() => {
    if (notesActive) {
      wasActiveRef.current = true;
      return;
    }
    if (wasActiveRef.current && stripWindow && stripIsBot) {
      wasActiveRef.current = false;
      closeMeetingStrip();
    }
  }, [notesActive, stripWindow, stripIsBot]);

  const docked = notesActive && !!stripWindow && stripIsBot;

  const showFloating =
    !!session &&
    !liveBotModalOpen &&
    (phase === "joining" ||
      phase === "waiting" ||
      phase === "recording" ||
      phase === "ended" ||
      phase === "processing");

  const showEndDialog =
    !!session &&
    panelOpen &&
    (phase === "ended" ||
      phase === "processing" ||
      phase === "awaiting_assignment" ||
      phase === "error");

  // Auto-minimize the blocking "Call ended" overlay so users can keep working;
  // production often takes 1–2+ minutes. Status pill remains bottom-right.
  useEffect(() => {
    if (!session) return;
    if (!(phase === "ended" || phase === "processing")) return;
    if (!panelOpen) return;
    if (autoMinimizedRef.current === session.importId) return;

    const timer = window.setTimeout(() => {
      autoMinimizedRef.current = session.importId;
      // The corner panel carries the progress; a pop-up comes only when the note is ready.
      setPanelOpen(false);
    }, 20_000);

    return () => window.clearTimeout(timer);
  }, [session, phase, panelOpen, setPanelOpen, toast]);

  useEffect(() => {
    if (!session) autoMinimizedRef.current = null;
  }, [session?.importId]);

  const consentInMeeting = !!session && session.consentMode !== "pre_confirmed";
  const waitingToBeAdmitted = !!session && phase === "waiting" && botStatus === "in_waiting_room";

  // Wherever the solicitor is, tell them when LegalNote needs admitting and when it's in.
  useEffect(() => {
    if (!session) return;
    if (waitingToBeAdmitted) alertLegalNoteWaiting({ importId: session.importId });
  }, [session?.importId, waitingToBeAdmitted]);
  useEffect(() => {
    if (!session || !consentInMeeting || consentConfirmed || phase !== "recording") return;
    alertLegalNoteAdmitted({ importId: session.importId });
  }, [session?.importId, consentInMeeting, consentConfirmed, phase]);

  // Flush solicitor notes into the matter Notes section when the call ends
  useEffect(() => {
    if (!session?.importId) return;
    const terminal =
      phase === "ended" ||
      phase === "processing" ||
      phase === "complete";
    if (!terminal || !session.caseId) return;
    if (flushedRef.current === session.importId) return;
    flushedRef.current = session.importId;

    void (async () => {
      try {
        const flushed = await flushMeetingNotesToCase({
          caseId: session.caseId!,
          draftKey: liveBotDraftKey(session.importId),
          caseTitle: session.caseTitle,
        });
        if (flushed) showMeetingNotice("Typed notes saved to the matter", { key: "notes-saved", tone: "done" });
      } catch {
        flushedRef.current = null;
        toast({
          title: "Could not save meeting notes",
          description: "Your draft is still stored locally. Open the matter and try adding a note.",
          variant: "destructive",
          duration: 7000,
        });
      }
    })();
  }, [phase, session?.importId, session?.caseId, session?.caseTitle, toast]);

  useEffect(() => {
    if (!session) flushedRef.current = null;
  }, [session?.importId]);

  useEffect(() => {
    if (!session) return;
    if (phase === "ended" || phase === "processing" || phase === "complete") {
      const advance = createProcessingStepTimer(setProcessingStep, 1500);
      const target = phaseToProcessingStep(phase);
      void (async () => {
        if (target === "uploading") {
          setProcessingStep("saving");
          await advance("uploading");
        } else if (target === "processing") {
          setProcessingStep("uploading");
          await advance("processing");
        } else if (target === "complete") {
          setProcessingStep("processing");
          await advance("complete");
        }
      })();
    }
  }, [phase, session?.importId]);

  useEffect(() => {
    if (!session || didToastEnd) return;
    // Never toast "Call ended" for abandoned / cancelled failures
    if (phase === "error") {
      setDidToastEnd(true);
      toast({
        title: "Meeting not captured",
        description:
          errorMessage ||
          "LegalNote could not join or record this meeting. No attendance note was produced.",
        duration: 7000,
        variant: "destructive",
      });
      return;
    }
    // While the note is being made the corner panel says so. The one pop-up is for the
    // finished note, with the way to it; then the panel goes.
    if (phase === "complete") {
      setDidToastEnd(true);
      const caseId = session.caseId;
      toast({
        variant: "success",
        title: "Attendance note ready",
        description: session.caseTitle ? `For ${session.caseTitle}.` : "It is on the matter, ready to review.",
        duration: 10000,
        ...(caseId
          ? {
              action: (
                <ToastAction altText="View the matter" onClick={() => setLocation(`/case/${caseId}`)}>
                  View matter
                </ToastAction>
              ),
            }
          : {}),
      });
      clearSession();
    }
  }, [phase, session, didToastEnd, toast, errorMessage, clearSession, setLocation]);

  useEffect(() => {
    if (!session) setDidToastEnd(false);
  }, [session?.importId]);

  if (!session || !draftKey) return null;

  const pendingNotesHint =
    phase === "awaiting_assignment" && hasMeetingNotesDraft(draftKey)
      ? " Your typed meeting notes will be added when you assign the recording."
      : "";

  const showTimer =
    phase === "joining" || phase === "waiting" || phase === "recording";

  const waitSubtitle =
    (phase === "waiting" || phase === "joining") && waitRemainingLabel
      ? `Auto-leaves in ${waitRemainingLabel} if not admitted`
      : null;

  const handleCancel = async () => {
    const result = await cancelSession();
    if (result.success) {
      toast({
        title: result.errorMessage?.startsWith("This meeting had already ended") ? "Meeting already ended" : "LegalNote cancelled",
        description: result.errorMessage || "LegalNote left the meeting. No attendance note will be produced.",
        duration: 5000,
      });
    } else {
      toast({
        title: "Could not cancel",
        description: result.errorMessage || "Please try again.",
        variant: "destructive",
      });
    }
  };

  const handleStop = async () => {
    const result = await stopSession();
    if (result.success) {
      showMeetingNotice("LegalNote left the call", { key: "stopped", tone: "done" });
    } else {
      toast({
        title: "Could not stop",
        description: result.errorMessage || "Please try again.",
        variant: "destructive",
      });
    }
  };

  const leaveBusy = cancelling || stopping;

  return (
    <>
      {/* With the notes window open over the call (bottom right of the screen), the controls move
          to a slim bar at the bottom centre so they are never under it. */}
      {showFloating && !showEndDialog && docked && (
        <>
          <PipPortal pipWindow={stripWindow!}>
            <MeetingStrip importId={session.importId} caseTitle={session.caseTitle} />
          </PipPortal>
          <div
            className="fixed bottom-4 left-1/2 z-[60] -translate-x-1/2 animate-in fade-in-0 slide-in-from-bottom-2 duration-200"
            data-testid="live-bot-slim-bar"
          >
            <div className="flex items-center gap-3 rounded-full border border-border bg-card py-1.5 pl-4 pr-1.5 shadow-[0_12px_40px_-18px_rgba(15,18,28,0.55)]">
              <span className={`h-2 w-2 shrink-0 rounded-full ${phase === "recording" ? "bg-[#C42A1C] animate-pulse" : "bg-amber-500"}`} aria-hidden="true" />
              <span className="text-sm font-medium">{phase === "recording" ? "Recording" : phaseLabel(phase)}</span>
              {showTimer && (
                <span className="font-mono text-sm font-semibold tabular-nums text-foreground/80" data-testid="text-slim-bar-duration">
                  {formatSlimElapsed(elapsedSeconds)}
                </span>
              )}
              <span className="hidden max-w-[16rem] truncate text-sm text-muted-foreground sm:inline">{session.caseTitle || "Video meeting"}</span>
              <button
                type="button"
                onClick={closeMeetingStrip}
                className="rounded-full px-3 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                data-testid="button-close-meeting-strip"
              >
                Bring notes back here
              </button>
              {phase === "recording" ? (
                <button
                  type="button"
                  disabled={leaveBusy}
                  onClick={() => void handleStop()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#A8322D] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#93291F] disabled:opacity-60"
                  data-testid="button-stop-live-bot"
                >
                  {stopping ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  {stopping ? "Stopping…" : "Stop LegalNote"}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={leaveBusy}
                  onClick={() => void handleCancel()}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border px-4 py-1.5 text-xs font-semibold hover:bg-muted disabled:opacity-60"
                  data-testid="button-cancel-live-bot"
                >
                  {cancelling ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  {cancelling ? "Cancelling…" : "Cancel LegalNote"}
                </button>
              )}
            </div>
          </div>
        </>
      )}
      {showFloating && !showEndDialog && !docked && (
        <RecordingControlCenter
          tone={phaseTone(phase)}
          statusLabel={phase === "recording" ? "Recording" : phaseLabel(phase)}
          title={session.caseTitle || "Video meeting"}
          subtitle={
            phase === "ended" || phase === "processing"
              ? "Meeting to Matter in progress"
              : waitSubtitle ||
                (session.caseTitle ? "Live meeting capture" : "Unassigned meeting")
          }
          elapsedSeconds={showTimer ? elapsedSeconds : undefined}
          icon="video"
          safeguards={{
            protected:
              phase === "recording" || phase === "joining" || phase === "waiting",
          }}
          // Mid-call the solicitor needs the screen: shrink to the chip once consent is
          // settled, or once the strip beside the meeting is carrying it.
          collapseWhen={
            phase === "recording" && (consentConfirmed || !consentInMeeting || (!!stripWindow && stripIsBot))
          }
          // Chrome and Edge put the meeting's own floating video (Meet, Teams on the web) at the
          // bottom right of the screen, over anything there, and on a laptop it reaches well up
          // the right side. Start on the left, where the consent script and buttons stay in view;
          // the solicitor can drag it to any corner and it stays there for the next meeting.
          defaultCorner="top-left"
          placementKey="video-meeting-v2"
          // Once the call is over nothing is in the way: back to the bottom right, without
          // changing where the solicitor keeps it during calls.
          cornerOverride={phase === "ended" || phase === "processing" ? "bottom-right" : null}
          notice={notice}
          data-testid="live-bot-session-indicator"
          actions={
            notesActive ? (
              phase === "recording" ? (
                <ControlCenterActionButton
                  variant="destructive"
                  disabled={leaveBusy}
                  onClick={() => void handleStop()}
                  data-testid="button-stop-live-bot"
                >
                  {stopping ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Stopping…
                    </>
                  ) : (
                    "Stop LegalNote"
                  )}
                </ControlCenterActionButton>
              ) : (
                <ControlCenterActionButton
                  variant="outline"
                  disabled={leaveBusy}
                  onClick={() => void handleCancel()}
                  data-testid="button-cancel-live-bot"
                >
                  {cancelling ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Cancelling…
                    </>
                  ) : (
                    "Cancel LegalNote"
                  )}
                </ControlCenterActionButton>
              )
            ) : (
              <ControlCenterActionButton
                variant="outline"
                onClick={() => setPanelOpen(true)}
                data-testid="button-open-live-bot-panel"
              >
                {phase === "ended" || phase === "processing" ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    View progress
                  </>
                ) : (
                  "Open status"
                )}
              </ControlCenterActionButton>
            )
          }
        >
          {/* The strip beside the meeting: status, consent, and flags for the moments that matter. */}
          {notesActive && stripWindow && stripIsBot && (
            <PipPortal pipWindow={stripWindow}>
              <MeetingStrip importId={session.importId} caseTitle={session.caseTitle} />
            </PipPortal>
          )}
          {notesActive && stripWindow && stripIsBot ? (
            <div className="space-y-2 px-4 pb-4" data-testid="live-bot-strip-open">
              <p className="text-xs leading-relaxed text-muted-foreground">
                Your notes window is open over the call: pen, typed notes, consent and flags.
              </p>
              <ControlCenterActionButton variant="outline" onClick={closeMeetingStrip} data-testid="button-close-meeting-strip">
                Bring it back here
              </ControlCenterActionButton>
            </div>
          ) : (
            notesActive && (
              <div className="flex flex-col gap-3 px-4 pb-4">
                {/* Consent comes first while it is still needed: it is the one thing the
                    solicitor must do now. Once given, it shrinks and the notes lead. */}
                {consentInMeeting && (
                  <div className={consentConfirmed ? "order-last" : undefined} data-testid="live-bot-consent-step">
                    <InMeetingConsentPanel
                      key={session.importId}
                      importId={session.importId}
                      caseId={session.caseId}
                      compact
                      pipMode
                      quietWhileWaiting
                    />
                  </div>
                )}
                <ControlCenterActionButton
                  variant="outline"
                  onClick={handleOpenStrip}
                  data-testid="button-open-meeting-strip"
                >
                  Write or type notes beside the meeting
                </ControlCenterActionButton>
              </div>
            )
          )}
          {notesActive && popoutOpen && (
            <div
              className="space-y-2.5 px-4 pb-4 pt-1"
              data-testid="meeting-notes-popout-dock"
            >
              <p className="text-xs leading-relaxed text-muted-foreground">
                Meeting notes are open in a separate window - keep it beside your video call.
                Drafts stay in sync and save when the call ends.
              </p>
              <div className="flex flex-col gap-2">
                <ControlCenterActionButton
                  variant="outline"
                  onClick={focusPopout}
                  data-testid="button-focus-meeting-notes-popout"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Focus notes window
                </ControlCenterActionButton>
                <ControlCenterActionButton
                  variant="outline"
                  onClick={closePopout}
                  data-testid="button-dock-meeting-notes-inline"
                >
                  Dock notes here
                </ControlCenterActionButton>
              </div>
            </div>
          )}
        </RecordingControlCenter>
      )}

      <Dialog
        open={showEndDialog}
        onOpenChange={(open) => {
          setPanelOpen(open);
          if (!open && (phase === "complete" || phase === "error" || phase === "awaiting_assignment")) {
            if (phase === "complete" || phase === "error") clearSession();
          }
        }}
      >
        <DialogContent className="max-w-md" data-testid="dialog-live-bot-meeting-to-matter">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Video className="w-5 h-5" />
              {phase === "complete"
                ? "Attendance note ready"
                : phase === "awaiting_assignment"
                  ? "Recording saved"
                  : phase === "error"
                    ? "Meeting not captured"
                    : "Call ended"}
            </DialogTitle>
            <DialogDescription>
              {session.caseTitle
                ? `Matter: ${session.caseTitle}`
                : phase === "error"
                  ? "LegalNote could not capture this meeting."
                  : "LegalNote captured this meeting and is producing your documents."}
            </DialogDescription>
          </DialogHeader>

          {leftReason && phase !== "error" && (
            <p
              className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs leading-relaxed text-amber-900 dark:text-amber-200"
              data-testid="text-live-bot-left-reason"
            >
              {leftReason}
            </p>
          )}

          {(phase === "ended" || phase === "processing" || phase === "complete") && (
            <MeetingToMatterProcessingOverlay processingStep={processingStep} variant="live_bot" />
          )}

          {phase === "awaiting_assignment" && (
            <div className="flex flex-col items-center gap-3 py-4 text-center">
              <CheckCircle2 className="w-10 h-10 text-green-600" />
              <p className="text-sm text-muted-foreground">
                The recording is saved. Assign it to a matter from the dashboard to produce the attendance note.
                {pendingNotesHint}
              </p>
              <Button
                onClick={() => {
                  clearSession();
                  setLocation("/");
                }}
                data-testid="button-live-bot-go-dashboard"
              >
                Go to dashboard
              </Button>
            </div>
          )}

          {phase === "error" && (
            <div className="space-y-3 py-2">
              <p className="text-sm text-muted-foreground">
                {errorMessage ||
                  "Something went wrong while joining or processing this call. Check the matter page or try again."}
              </p>
              <Button
                variant="outline"
                className="w-full"
                onClick={() => clearSession()}
                data-testid="button-dismiss-live-bot-error"
              >
                Dismiss
              </Button>
            </div>
          )}

          {phase === "complete" && (
            <div className="flex flex-col gap-2 pt-2">
              {session.caseId ? (
                <Button
                  onClick={() => {
                    const caseId = session.caseId!;
                    clearSession();
                    setLocation(`/case/${caseId}`);
                  }}
                  data-testid="button-live-bot-view-matter"
                >
                  View matter
                </Button>
              ) : (
                <Button onClick={() => clearSession()}>Done</Button>
              )}
            </div>
          )}

          {(phase === "ended" || phase === "processing") && (
            <div className="space-y-2 pt-1">
              <Button
                variant="outline"
                className="w-full"
                onClick={() => setPanelOpen(false)}
                data-testid="button-live-bot-minimize-progress"
              >
                Continue in background
              </Button>
              <p className="text-center text-xs text-muted-foreground px-1">
                This usually takes a couple of minutes. The dialog closes automatically so you can keep working - watch the status pill at the bottom of the screen.
              </p>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
