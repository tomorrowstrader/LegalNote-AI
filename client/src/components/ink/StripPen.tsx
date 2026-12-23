import { useEffect } from "react";
import { PenLine } from "lucide-react";
import "./ink.css";
import "@/components/meetingStrip.css";
import type { InkTarget } from "@/lib/ink";
import { penIsConnected, penIsUsable, penNeedsPassword, penSession, usePen, usePenTarget, type PenMeetingEnd } from "@/lib/penSession";
import { closeMeetingStrip, usePenStripMeeting, useMeetingStripOwner, useMeetingStripWindow } from "@/lib/meetingStrip";
import { PipPortal } from "@/components/ConsentPip";
import { PenInk } from "./PenInk";
import { PenAttention, PenBattery, PenConnectButton, PenMessages, PenNewNote, PenUnsupported } from "./PenControls";

/**
 * The pen in the meeting strip: the latest lines as they are written, where they go, and anything
 * that needs the fee earner (unlocking, a password, "same meeting?"). While the strip is open,
 * pen writing goes to this meeting.
 */
export function StripPen({ target, label, end }: { target: InkTarget; label: string; end?: PenMeetingEnd }) {
  const pen = usePen();
  usePenTarget(pen.access ? target : null, label, undefined, end);
  if (!pen.access) return null;

  const usable = penIsUsable(pen);
  const attention = pen.phase === "locked" || penNeedsPassword(pen) || !!pen.askSame;

  return (
    <div className={`lnw lnw-inline${usable ? " lnw-fill" : ""}`} data-testid="strip-pen">
      <div className="lnw-row lnw-row-between">
        <p className="lns-disp" style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
          <span className="lns-flag-ic" aria-hidden>
            <PenLine />
          </span>
          LegalNote <span className="lns-gilt">SmartPen</span>
        </p>
        <span className="lnw-sm">
          <span className="lnw-dot" data-state={attention ? "attention" : usable ? "ready" : "off"} aria-hidden />{" "}
          {attention ? "Needs you" : usable ? <PenBattery percent={pen.facts?.battery ?? null} /> : penIsConnected(pen) ? "Connecting" : "Not connected"}
        </span>
      </div>

      {!penIsConnected(pen) && (
        <>
          {pen.supported ? (
            <>
              <PenConnectButton />
              <p className="lnw-sm">No pen list? Use the Pen button at the top of LegalNote.</p>
            </>
          ) : (
            <PenUnsupported />
          )}
        </>
      )}

      <PenAttention />

      {usable && (
        <>
          {/* Your own handwriting, drawn as you write: the latest lines, large enough to read. */}
          <PenInk mode="lines" className="lnw-lines" fill minHeight={140} hint="Write in the notebook. Your handwriting appears here as you write." />
          <p className="lnw-sm" data-testid="strip-pen-into">
            Saving into <strong>{pen.into.unfiled ? "Unfiled pages" : pen.into.label || "this meeting"}</strong> as you write
          </p>
          <PenNewNote />
        </>
      )}
      <PenMessages max={1} problemsOnly />
    </div>
  );
}

/** The strip for an in-person meeting: the meeting's name and the pen, nothing a bot needs. */
function PenMeetingStrip({ meetingId, title, caseTitle, endsAt }: { meetingId: string; title: string; caseTitle: string | null; endsAt: number | null }) {
  return (
    <div className="lns lns-has-pen" data-testid="pen-meeting-strip">
      <div className="lns-top">
      <div className="lns-head">
        <span className="lns-word" role="img" aria-label="LegalNote" />
        <span className="lns-pill" data-tone="wait">
          <i />
          In person
        </span>
      </div>
      <p className="lns-matter" title={title}>
        {title}
      </p>
      {caseTitle && <p className="lns-sm">{caseTitle}</p>}
      </div>
      <div className="lns-penslot">
        <div className="lns-rule" aria-hidden="true">
          <span />
          <i />
          <span />
        </div>
        <StripPen target={{ scheduledMeetingId: meetingId }} label={title} end={{ endsAt }} />
      </div>
      <button type="button" className="lns-btn lns-btn-cream lns-btn-block" onClick={() => void penSession.saveLive().then(closeMeetingStrip)} data-testid="button-pen-strip-finish">
        Finish and close
      </button>
      <p className="lns-foot">Your own notes, kept exactly as written. They never go into a client letter.</p>
    </div>
  );
}

/** Puts the in-person pen strip into the on-top window while it is open. Mounted once in the app. */
export function PenStripHost() {
  const pen = usePen();
  const stripWindow = useMeetingStripWindow();
  const owner = useMeetingStripOwner();
  const meeting = usePenStripMeeting();
  // A pen strip with no pen access (it should not happen) closes rather than sitting empty.
  useEffect(() => {
    if (meeting && stripWindow && owner === "pen" && !pen.access) closeMeetingStrip();
  }, [meeting, stripWindow, owner, pen.access]);
  if (!stripWindow || owner !== "pen" || !meeting) return null;
  return (
    <PipPortal pipWindow={stripWindow}>
      <PenMeetingStrip meetingId={meeting.id} title={meeting.title} caseTitle={meeting.caseTitle} endsAt={meeting.endsAt} />
    </PipPortal>
  );
}
