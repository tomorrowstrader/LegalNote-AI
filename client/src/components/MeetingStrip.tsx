import { useEffect, useState } from "react";
import { FileText, Gavel, ListTodo, Loader2, Undo2, Lightbulb, PenLine } from "lucide-react";
import "./meetingStrip.css";
import { useLiveImport } from "@/hooks/useLiveImport";
import { apiRequest, getApiErrorMessage } from "@/lib/queryClient";
import { InMeetingConsentPanel } from "@/components/InMeetingConsentPanel";
import { StripPen } from "@/components/ink/StripPen";
import { usePen } from "@/lib/penSession";
import {
  MARKED_MOMENT_LABELS,
  parseMarkedMoments,
  type MarkedMoment,
  type MarkedMomentKind,
} from "@shared/markedMoments";

type ImportPoll = {
  id: string;
  status: string;
  botStatus: string | null;
  consentMode?: string;
  consentConfirmed?: boolean;
  markedMoments?: unknown;
};

const FLAGS: Array<{ kind: MarkedMomentKind; icon: typeof Gavel }> = [
  { kind: "undertaking", icon: Gavel },
  { kind: "instructions", icon: FileText },
  { kind: "action", icon: ListTodo },
  { kind: "key_fact", icon: Lightbulb },
];

function statusFor(imp: ImportPoll | null): { label: string; tone: "wait" | "rec" | "done" } {
  if (!imp) return { label: "Connecting…", tone: "wait" };
  if (imp.status !== "live") return { label: "Meeting finished", tone: "done" };
  switch (imp.botStatus) {
    case "in_waiting_room":
      return { label: "Waiting to be admitted", tone: "wait" };
    case "in_call_recording":
    case "recording_permission_allowed":
      return { label: "Recording", tone: "rec" };
    case "in_call_not_recording":
      return { label: "In the meeting", tone: "wait" };
    default:
      return { label: "Joining…", tone: "wait" };
  }
}

function clockTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

/**
 * The slim LegalNote strip that sits beside the meeting: status, the consent
 * step, four buttons to flag the moments that matter, and an optional note.
 * Flags are stamped by the server and used when the attendance note is written.
 */
export function MeetingStrip({ importId, caseTitle }: { importId: string; caseTitle?: string | null }) {
  const [imp, setImp] = useState<ImportPoll | null>(null);
  const [moments, setMoments] = useState<MarkedMoment[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<MarkedMomentKind | null>(null);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [justFlagged, setJustFlagged] = useState<MarkedMomentKind | null>(null);
  // For a fee earner with a pen, the strip is the handwriting bar: the pen, and a typed note
  // one tap away. No flag buttons: nothing to manage during the meeting.
  const penUser = usePen().access;
  const [typing, setTyping] = useState(false);

  const { data: polled } = useLiveImport<ImportPoll>(importId);
  useEffect(() => {
    if (!polled) return;
    setImp(polled);
    setMoments(parseMarkedMoments(polled.markedMoments));
  }, [polled]);

  useEffect(() => {
    if (!message) return;
    const id = window.setTimeout(() => setMessage(null), 4000);
    return () => window.clearTimeout(id);
  }, [message]);

  const status = statusFor(imp);
  const live = imp?.status === "live";

  const flag = async (kind: MarkedMomentKind, text?: string) => {
    setBusy(kind);
    try {
      const data = await apiRequest<{ moment: MarkedMoment; moments: MarkedMoment[] }>(
        "POST",
        `/api/recall/import/${importId}/moments`,
        { kind, ...(text ? { text } : {}) },
      );
      setMoments(parseMarkedMoments(data.moments));
      setMessage({ text: `${MARKED_MOMENT_LABELS[kind]} flagged at ${clockTime(data.moment.at)}` });
      if (kind === "note") setNote("");
      setJustFlagged(kind);
      window.setTimeout(() => setJustFlagged((k) => (k === kind ? null : k)), 1200);
    } catch (error) {
      setMessage({ text: getApiErrorMessage(error, "Couldn't flag that. Please try again."), error: true });
    } finally {
      setBusy(null);
    }
  };

  const undo = async (id: string) => {
    try {
      const data = await apiRequest<{ moments: MarkedMoment[] }>("DELETE", `/api/recall/import/${importId}/moments/${id}`);
      setMoments(parseMarkedMoments(data.moments));
    } catch (error) {
      setMessage({ text: getApiErrorMessage(error, "Couldn't undo that."), error: true });
    }
  };

  return (
    <div className="lns" data-testid="meeting-strip">
      <div className="lns-head">
        <span className="lns-word" role="img" aria-label="LegalNote" />
        <span className="lns-pill" data-tone={status.tone} data-testid="meeting-strip-status">
          <i />
          {status.label}
        </span>
      </div>
      {caseTitle && (
        <p className="lns-matter" title={caseTitle}>
          {caseTitle}
        </p>
      )}

      {imp?.botStatus === "in_waiting_room" && live && (
        <p className="lns-note">Let LegalNote in from your meeting&apos;s waiting room or lobby.</p>
      )}

      {live && imp?.consentMode !== "pre_confirmed" && (
        <InMeetingConsentPanel importId={importId} compact pipMode branded />
      )}

      {penUser && (
        <>
          <div className="lns-rule" aria-hidden="true">
            <span />
            <i />
            <span />
          </div>
          <StripPen target={{ meetingImportId: importId }} label={caseTitle || "this meeting"} />
        </>
      )}

      {/* With a pen, the handwriting is the solicitor's own marking: no flag buttons to manage. */}
      {live && penUser && (
        typing ? (
          <form
            className="lns-noteform"
            onSubmit={(e) => {
              e.preventDefault();
              if (note.trim()) void flag("note", note);
            }}
          >
            <input
              className="lns-input"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Quick note (optional)"
              maxLength={500}
              data-testid="input-strip-note"
            />
            <button type="submit" className="lns-btn lns-btn-esp" disabled={!note.trim() || busy !== null} data-testid="button-strip-note-add">
              Add
            </button>
          </form>
        ) : (
          <button type="button" className="lns-textlink" onClick={() => setTyping(true)} data-testid="button-strip-type-note">
            Type a note instead
          </button>
        )
      )}

      {live && !penUser && (
        <>
          <div className="lns-rule" aria-hidden="true">
            <span />
            <i />
            <span />
          </div>
          <div>
            <p className="lns-disp">
              Flag <span className="lns-gilt">this moment</span>
            </p>
            <p className="lns-sm">Press as it&apos;s said. The note records it accurately.</p>
          </div>
          <div className="lns-flags">
            {FLAGS.map(({ kind, icon: Icon }) => (
              <button
                key={kind}
                type="button"
                className="lns-flag lns-wg"
                data-just={justFlagged === kind ? "1" : undefined}
                disabled={busy !== null}
                onClick={() => void flag(kind)}
                data-testid={`button-flag-${kind}`}
              >
                <span className="lns-flag-ic">
                  {busy === kind ? <Loader2 className="lns-spin" /> : <Icon />}
                </span>
                {MARKED_MOMENT_LABELS[kind]}
              </button>
            ))}
          </div>
          <a
            className="lns-flag lns-wg"
            href={`/write?importId=${importId}&window=1`}
            target="_blank"
            rel="noopener"
            data-testid="link-strip-write"
          >
            <span className="lns-flag-ic"><PenLine /></span>
            Write by hand
          </a>
          <form
            className="lns-noteform"
            onSubmit={(e) => {
              e.preventDefault();
              if (note.trim()) void flag("note", note);
            }}
          >
            <input
              className="lns-input"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Quick note (optional)"
              maxLength={500}
              data-testid="input-strip-note"
            />
            <button
              type="submit"
              className="lns-btn lns-btn-esp"
              disabled={!note.trim() || busy !== null}
              data-testid="button-strip-note-add"
            >
              Add
            </button>
          </form>
        </>
      )}

      {message && (
        <p className="lns-msg" data-error={message.error ? "1" : undefined} role="status">
          {message.text}
        </p>
      )}

      {imp && !live && !penUser && (
        <a
          className="lns-flag lns-wg"
          href={`/write?importId=${importId}&window=1`}
          target="_blank"
          rel="noopener"
          data-testid="link-strip-write-after"
        >
          <span className="lns-flag-ic"><PenLine /></span>
          Write up by hand
        </a>
      )}

      {moments.length > 0 && (
        <div className="lns-list" data-testid="meeting-strip-flags">
          <p className="lns-cap">Flagged ({moments.length})</p>
          {[...moments].reverse().map((m) => (
            <div key={m.id} className="lns-row">
              <time>{clockTime(m.at)}</time>
              <div>
                <b>{MARKED_MOMENT_LABELS[m.kind]}</b>
                {m.text && <p>{m.text}</p>}
              </div>
              {live && (
                <button
                  type="button"
                  className="lns-undo"
                  onClick={() => void undo(m.id)}
                  aria-label={`Undo ${MARKED_MOMENT_LABELS[m.kind]}`}
                  data-testid={`button-undo-flag-${m.id}`}
                >
                  <Undo2 />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <p className="lns-foot">
        {penUser
          ? "Only what was said is recorded. Your handwriting is kept exactly as written."
          : "Only what was said is recorded. Flags help LegalNote find it."}
      </p>
    </div>
  );
}
