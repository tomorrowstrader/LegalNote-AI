import { useEffect, useState } from "react";
import { CheckCircle2, Clock, FileText, Gavel, ListTodo, Loader2, Undo2, Lightbulb } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiRequest, getApiErrorMessage } from "@/lib/queryClient";
import { InMeetingConsentPanel } from "@/components/InMeetingConsentPanel";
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

  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      try {
        const res = await fetch(`/api/recall/import/${importId}`, { credentials: "include" });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as ImportPoll;
        if (cancelled) return;
        setImp(data);
        setMoments(parseMarkedMoments(data.markedMoments));
      } catch {
        // Keep the last known state.
      }
    };
    void tick();
    const id = window.setInterval(tick, 3000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [importId]);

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
    <div className="flex h-full min-h-0 flex-col gap-3 text-sm" data-testid="meeting-strip">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold leading-tight">LegalNote</p>
          {caseTitle && <p className="truncate text-xs text-muted-foreground">{caseTitle}</p>}
        </div>
        <span
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
            status.tone === "rec"
              ? "bg-red-500/10 text-red-700 dark:text-red-300"
              : status.tone === "done"
                ? "bg-muted text-muted-foreground"
                : "bg-amber-500/10 text-amber-800 dark:text-amber-300"
          }`}
          data-testid="meeting-strip-status"
        >
          <span className={`h-2 w-2 rounded-full ${status.tone === "rec" ? "bg-red-500 animate-pulse" : status.tone === "done" ? "bg-muted-foreground" : "bg-amber-500"}`} />
          {status.label}
        </span>
      </div>

      {imp?.botStatus === "in_waiting_room" && live && (
        <p className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
          Let LegalNote in from your meeting's waiting room or lobby.
        </p>
      )}

      {live && imp?.consentMode !== "pre_confirmed" && (
        <InMeetingConsentPanel importId={importId} compact pipMode />
      )}

      {live && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">Flag this moment</p>
          <div className="grid grid-cols-2 gap-2">
            {FLAGS.map(({ kind, icon: Icon }) => (
              <Button
                key={kind}
                variant="outline"
                className="h-auto min-h-11 justify-start gap-2 whitespace-normal px-3 py-2 text-left text-xs leading-tight"
                disabled={busy !== null}
                onClick={() => void flag(kind)}
                data-testid={`button-flag-${kind}`}
              >
                {busy === kind ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> : <Icon className="h-4 w-4 shrink-0" />}
                {MARKED_MOMENT_LABELS[kind]}
              </Button>
            ))}
          </div>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (note.trim()) void flag("note", note);
            }}
          >
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Add a quick note (optional)"
              maxLength={500}
              className="h-9 text-xs"
              data-testid="input-strip-note"
            />
            <Button type="submit" size="sm" variant="secondary" disabled={!note.trim() || busy !== null} data-testid="button-strip-note-add">
              Add
            </Button>
          </form>
        </div>
      )}

      {message && (
        <p
          className={`flex items-center gap-1.5 text-xs ${message.error ? "text-destructive" : "text-green-700 dark:text-green-400"}`}
          role="status"
        >
          {!message.error && <CheckCircle2 className="h-3.5 w-3.5" />}
          {message.text}
        </p>
      )}

      {moments.length > 0 && (
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto border-t pt-2" data-testid="meeting-strip-flags">
          <p className="text-xs font-medium text-muted-foreground">Flagged ({moments.length})</p>
          {[...moments].reverse().map((m) => (
            <div key={m.id} className="flex items-start justify-between gap-2 rounded px-1 py-1 text-xs hover:bg-muted/50">
              <div className="min-w-0">
                <span className="inline-flex items-center gap-1 text-muted-foreground">
                  <Clock className="h-3 w-3" />
                  {clockTime(m.at)}
                </span>{" "}
                <span className="font-medium">{MARKED_MOMENT_LABELS[m.kind]}</span>
                {m.text && <p className="truncate text-muted-foreground">{m.text}</p>}
              </div>
              {live && (
                <button
                  type="button"
                  className="shrink-0 rounded p-1 text-muted-foreground hover:text-foreground"
                  onClick={() => void undo(m.id)}
                  aria-label={`Undo ${MARKED_MOMENT_LABELS[m.kind]}`}
                  data-testid={`button-undo-flag-${m.id}`}
                >
                  <Undo2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <p className="mt-auto text-[11px] leading-snug text-muted-foreground">
        Flags help LegalNote record these points accurately in the attendance note. Only what was said is recorded.
      </p>
    </div>
  );
}
