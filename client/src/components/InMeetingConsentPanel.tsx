import { useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Check, CheckCircle2, Loader2, Mic, PictureInPicture2, Shield, X } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { consentScriptWording } from "@shared/consent";
import { alertLegalNoteAdmitted } from "@/lib/meetingAlerts";
import { PipPortal, useConsentPip } from "@/components/ConsentPip";
import { useLiveImport } from "@/hooks/useLiveImport";

type ImportPoll = {
  id: string;
  botStatus: string | null;
  consentMode?: string;
  consentConfirmed?: boolean;
  consentScript?: string | null;
  consentScriptStartedAt?: string | null;
  consentConfirmedAt?: string | null;
  preConsentEmailId?: string | null;
  status: string;
};

function formatElapsed(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}:${String(sec).padStart(2, "0")}`;
}

/** When consent was confirmed, by the server's clock: a fixed time that never drifts. */
function confirmedAtLabel(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

type InMeetingConsentPanelProps = {
  importId: string;
  caseId?: string | null;
  poll?: boolean;
  onConsentConfirmed?: () => void;
  compact?: boolean;
  /** Rendered inside the always-on-top window: no nested window button. */
  pipMode?: boolean;
  /** The website look, for the meeting strip (styles in meetingStrip.css, under .lns). */
  branded?: boolean;
};

export function InMeetingConsentPanel({
  importId,
  caseId,
  poll = true,
  onConsentConfirmed,
  compact = false,
  pipMode = false,
  branded = false,
}: InMeetingConsentPanelProps) {
  const pip = useConsentPip();
  const [scriptStarted, setScriptStarted] = useState(false);
  const [recordingElapsed, setRecordingElapsed] = useState(0);
  const [consentObtained, setConsentObtained] = useState(false);
  const [consentRecordedElapsed, setConsentRecordedElapsed] = useState<number | null>(null);
  const [importData, setImportData] = useState<ImportPoll | null>(null);
  // Set when the bot was sent: the participant notice when the client is not in the meeting.
  const isParticipant = importData?.consentScript === "participant";
  const recordingStartedAtRef = useRef<number | null>(null);

  const { data: polled } = useLiveImport<ImportPoll>(importId, poll);
  useEffect(() => {
    if (!polled) return;
    setImportData(polled);
    if (polled.consentConfirmed) setConsentObtained(true);
    if (polled.consentScriptStartedAt) setScriptStarted(true);
    const recording = polled.botStatus === "in_call_recording" || polled.botStatus === "in_call";
    if (recording && recordingStartedAtRef.current == null) {
      recordingStartedAtRef.current = Date.now();
    }
  }, [polled]);

  useEffect(() => {
    if (recordingStartedAtRef.current == null) return;
    const id = window.setInterval(() => {
      setRecordingElapsed(
        Math.floor((Date.now() - recordingStartedAtRef.current!) / 1000),
      );
    }, 1000);
    return () => window.clearInterval(id);
  }, [importData?.botStatus]);

  const isRecording =
    importData?.botStatus === "in_call_recording" || importData?.botStatus === "in_call";

  const showPanel =
    !consentObtained &&
    !importData?.consentConfirmed &&
    (importData?.consentMode ?? "in_meeting") === "in_meeting" &&
    isRecording;

  // The solicitor is looking at Zoom or Teams: tell them the moment LegalNote is in.
  useEffect(() => {
    if (pipMode || !showPanel || !importId) return;
    alertLegalNoteAdmitted({ importId, participantNotice: isParticipant });
  }, [pipMode, showPanel, importId, isParticipant]);

  // Once consent is recorded, show it in the small window briefly, then close it.
  const consentDone = consentObtained || !!importData?.consentConfirmed;
  useEffect(() => {
    if (!consentDone || !pip.pipWindow) return;
    const id = window.setTimeout(pip.close, 4000);
    return () => window.clearTimeout(id);
  }, [consentDone, pip.pipWindow, pip.close]);

  const scriptStartMutation = useMutation({
    mutationFn: async () =>
      apiRequest("POST", `/api/recall/import/${importId}/consent-script-started`),
    onSuccess: () => setScriptStarted(true),
  });

  const consentMutation = useMutation({
    mutationFn: async (consented: boolean) => {
      if (consented) {
        return apiRequest("PATCH", `/api/recall/import/${importId}/consent`, {
          userConfirmsVerbalConsent: true,
          elapsedSeconds: recordingElapsed,
          consentSource: "in_meeting_live_panel",
        });
      }
      return apiRequest("POST", `/api/recall/import/${importId}/consent-decline`, {
        elapsedSeconds: recordingElapsed,
      });
    },
    onSuccess: (_data, consented) => {
      if (consented) {
        setConsentObtained(true);
        setConsentRecordedElapsed(recordingElapsed);
        // Fetch the server's time of the press straight away.
        queryClient.invalidateQueries({ queryKey: ["/api/recall/import", importId] });
        if (caseId) {
          queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}/live-import`] });
        }
        queryClient.invalidateQueries({ queryKey: ["/api/scheduled-meetings"] });
        onConsentConfirmed?.();
      }
    },
  });

  if (pip.pipWindow && !pipMode) {
    return (
      <>
        <PipPortal pipWindow={pip.pipWindow}>
          <InMeetingConsentPanel importId={importId} caseId={caseId} compact pipMode onConsentConfirmed={onConsentConfirmed} />
        </PipPortal>
        <div className="flex items-center justify-between gap-2 p-3 border border-amber-500/50 bg-amber-500/5 rounded-md">
          <p className="text-xs text-muted-foreground">The consent card is on top of your meeting window.</p>
          <Button size="sm" variant="outline" onClick={pip.close} data-testid="button-consent-pip-close">
            Bring it back here
          </Button>
        </div>
      </>
    );
  }

  // Once confirmed the time is fixed: the server's time of the press, else the timer's
  // value at the press. Never the running timer, which would keep counting.
  const confirmedAt = confirmedAtLabel(importData?.consentConfirmedAt);
  const consentDoneLabel = importData?.preConsentEmailId && !confirmedAt && consentRecordedElapsed == null
    ? "Consent given by email."
    : confirmedAt
    ? `Verbal consent confirmed at ${confirmedAt}.`
    : consentRecordedElapsed != null
      ? `Verbal consent confirmed ${formatElapsed(consentRecordedElapsed)} into the recording.`
      : "Verbal consent confirmed.";

  if ((consentObtained || importData?.consentConfirmed) && branded) {
    return (
      <div className="lns-wg lns-done" data-testid="alert-consent-recorded">
        <span className="lns-done-mark"><Check /></span>
        <div>
          <b>Consent recorded</b>
          <p className="lns-sm">{consentDoneLabel}</p>
        </div>
      </div>
    );
  }

  if (consentObtained || importData?.consentConfirmed) {
    return (
      <div
        className="flex items-center gap-2 p-3 bg-green-500/10 border border-green-500/30 rounded-md"
        data-testid="alert-consent-recorded"
      >
        <CheckCircle2 className="w-4 h-4 text-green-600 shrink-0" />
        <div>
          <p className="text-sm font-medium text-green-700 dark:text-green-300">Consent recorded</p>
          <p className="text-xs text-muted-foreground">{consentDoneLabel}</p>
        </div>
      </div>
    );
  }

  if (!showPanel) {
    if (branded) return null; // The strip shows its own waiting message.
    if (importData && !isRecording && importData.status === "live" && !importData.consentConfirmed) {
      return (
        <p className="text-xs text-muted-foreground">
          Waiting for LegalNote to be admitted. You&apos;ll get an alert when it&apos;s in, so you can read
          the consent script before anything else.
        </p>
      );
    }
    return null;
  }

  const keepOnTopButton =
    !pipMode && pip.supported ? (
      <Button
        size="sm"
        variant="ghost"
        className="h-7 px-2 text-xs gap-1"
        onClick={() => void pip.open()}
        data-testid="button-consent-pip-open"
      >
        <PictureInPicture2 className="w-3.5 h-3.5" />
        Keep on top of meeting
      </Button>
    ) : null;

  const who = isParticipant ? "participant" : "client";

  if (branded && !scriptStarted) {
    return (
      <div className="lns-paper lns-consent" data-testid="card-in-meeting-consent">
        <p className="lns-cap">Consent first</p>
        <p className="lns-disp">
          LegalNote is in. <span className="lns-gilt">{isParticipant ? "Give the notice" : "Ask for consent"}</span>
        </p>
        <p className="lns-sm">Press as you start reading, so LegalNote knows where consent begins.</p>
        <button
          type="button"
          className="lns-btn lns-btn-esp lns-btn-block"
          disabled={scriptStartMutation.isPending}
          onClick={() => scriptStartMutation.mutate()}
          data-testid="button-start-consent-script"
        >
          {scriptStartMutation.isPending ? <Loader2 className="lns-spin" /> : <Mic />}
          {isParticipant ? "Start participant notice" : "Start consent script"}
        </button>
        {scriptStartMutation.isError && (
          <p className="lns-msg" data-error="1">Couldn&apos;t mark the start. Read the script anyway, then confirm below.</p>
        )}
      </div>
    );
  }

  if (branded) {
    return (
      <div className="lns-paper lns-consent" data-testid="card-in-meeting-consent">
        <p className="lns-cap">{isParticipant ? "Read to attendees" : "Read to the client"}</p>
        <blockquote className="lns-script">&ldquo;{consentScriptWording(who).text}&rdquo;</blockquote>
        <p className="lns-sm">
          <span className="lns-mono">{formatElapsed(recordingElapsed)}</span> &middot;{" "}
          {isParticipant ? "their answers are" : "their answer is"} captured on the recording.
        </p>
        <div className="lns-btn-row">
          <button
            type="button"
            className="lns-btn lns-btn-cream"
            disabled={consentMutation.isPending}
            onClick={() => consentMutation.mutate(false)}
            data-testid="button-client-declined"
          >
            <X />
            Declined
          </button>
          <button
            type="button"
            className="lns-btn lns-btn-esp"
            disabled={consentMutation.isPending}
            onClick={() => consentMutation.mutate(true)}
            data-testid="button-client-consented"
          >
            {consentMutation.isPending ? <Loader2 className="lns-spin" /> : <Check />}
            {isParticipant ? "Everyone agreed" : "Consented"}
          </button>
        </div>
      </div>
    );
  }

  if (!scriptStarted) {
    return (
      <div
        className={`border-2 border-amber-500/50 bg-amber-500/5 rounded-md space-y-3 ${
          compact ? "p-3" : "p-4"
        }`}
        data-testid="card-in-meeting-consent"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-amber-600 shrink-0" />
            <p className="text-sm font-semibold text-amber-700 dark:text-amber-300">
              LegalNote is in. {isParticipant ? "Give the participant notice" : "Ask for consent"} first.
            </p>
          </div>
          {keepOnTopButton}
        </div>
        <p className="text-xs text-muted-foreground">
          Press this as you start reading, so LegalNote knows where consent begins.
        </p>
        <Button
          className="w-full gap-2"
          size={compact ? "sm" : "default"}
          disabled={scriptStartMutation.isPending}
          onClick={() => scriptStartMutation.mutate()}
          data-testid="button-start-consent-script"
        >
          {scriptStartMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mic className="w-4 h-4" />}
          {isParticipant ? "Start participant notice" : "Start consent script"}
        </Button>
        {scriptStartMutation.isError && (
          <p className="text-xs text-destructive">Couldn&apos;t mark the start. Read the script anyway, then confirm below.</p>
        )}
      </div>
    );
  }

  return (
    <div
      className={`border-2 border-amber-500/50 bg-amber-500/5 rounded-md space-y-3 ${
        compact ? "p-3" : "p-4"
      }`}
      data-testid="card-in-meeting-consent"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <Shield className="w-4 h-4 text-amber-600 shrink-0" />
          <p className="text-sm font-semibold text-amber-700 dark:text-amber-300">
            {isParticipant ? "Read participant notice to attendees now" : "Read consent script to client now"}
          </p>
        </div>
        {keepOnTopButton}
      </div>
      <div className="bg-background rounded-md p-3 border border-border">
        <p className="text-xs font-medium text-muted-foreground mb-1.5">
          {isParticipant ? "READ TO ATTENDEES:" : "READ TO CLIENT:"}
        </p>
        <p className="text-sm leading-relaxed italic">&quot;{consentScriptWording(isParticipant ? "participant" : "client").text}&quot;</p>
      </div>
      <p className="text-xs text-muted-foreground">
        Recording time: {formatElapsed(recordingElapsed)} -{" "}
        {isParticipant ? "attendees' verbal responses are" : "client's verbal response is"} captured
        on the recording.
      </p>
      <div className="flex gap-2">
        <Button
          variant="outline"
          className="flex-1 gap-2"
          size={compact ? "sm" : "default"}
          disabled={consentMutation.isPending}
          onClick={() => consentMutation.mutate(false)}
          data-testid="button-client-declined"
        >
          <X className="w-4 h-4" />
          {isParticipant ? "Declined" : "Client Declined"}
        </Button>
        <Button
          className="flex-1 gap-2"
          size={compact ? "sm" : "default"}
          disabled={consentMutation.isPending}
          onClick={() => consentMutation.mutate(true)}
          data-testid="button-client-consented"
        >
          {consentMutation.isPending ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Check className="w-4 h-4" />
          )}
          {isParticipant ? "Everyone agreed" : "Client Consented"}
        </Button>
      </div>
    </div>
  );
}
