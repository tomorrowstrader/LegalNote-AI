import { useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { FileText, Loader2, PenLine, Play, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { getApiErrorMessage, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { formatAudioSecond, inkApi, type InkPageView } from "@/lib/ink";
import { INK_EVIDENCE_LABELS, INK_EVIDENCE_SHORT, INK_SOURCE_LABELS, struckParts, type InkLine } from "@shared/ink";

export function inkSessionKey(caseId: string, sessionId: string) {
  return [`/api/cases/${caseId}/sessions/${sessionId}/ink`];
}

/** Unsure words underlined within a stretch of text. */
function withUnsure(text: string, uncertain: string[], keyBase: string) {
  const parts: Array<{ text: string; unsure: boolean }> = [];
  let rest = text;
  for (const w of uncertain) {
    const i = rest.indexOf(w);
    if (i < 0) continue;
    if (i > 0) parts.push({ text: rest.slice(0, i), unsure: false });
    parts.push({ text: w, unsure: true });
    rest = rest.slice(i + w.length);
  }
  if (rest) parts.push({ text: rest, unsure: false });
  return parts.map((p, i) =>
    p.unsure ? (
      <span key={`${keyBase}-${i}`} className="underline decoration-wavy decoration-amber-500 underline-offset-4" title="Check this word against the page">
        {p.text}
      </span>
    ) : (
      <span key={`${keyBase}-${i}`}>{p.text}</span>
    ),
  );
}

/**
 * A line as written: crossed-out words shown struck through (kept, never dropped), and unsure
 * words underlined so the fee earner checks them against the page.
 */
function LineText({ line }: { line: InkLine }) {
  return (
    <>
      {struckParts(line.text).map((part, i) =>
        part.struck ? (
          <s key={i} className="text-muted-foreground decoration-1" title="Crossed out on the page. Kept in the record, left out of the note.">
            {withUnsure(part.text, line.uncertain, `s${i}`)}
          </s>
        ) : (
          <span key={i}>{withUnsure(part.text, line.uncertain, `p${i}`)}</span>
        ),
      )}
    </>
  );
}

function PageCard({
  page,
  caseId,
  sessionId,
  onSeek,
}: {
  page: InkPageView;
  caseId: string;
  sessionId: string;
  onSeek?: (ms: number) => void;
}) {
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  const save = useMutation({
    mutationFn: (body: { lines: InkLine[]; includeInNote?: boolean }) => inkApi.saveLines(page.id, body.lines, body.includeInNote),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: inkSessionKey(caseId, sessionId) });
      setEditing(false);
    },
    onError: (error) => toast({ title: "Not saved", description: getApiErrorMessage(error, "Please try again."), variant: "destructive" }),
  });

  const convert = useMutation({
    mutationFn: () => inkApi.convertToText(page),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: inkSessionKey(caseId, sessionId) }),
    onError: (error) => toast({ title: "Not converted", description: getApiErrorMessage(error, "Please try again."), variant: "destructive" }),
  });
  const canConvert =
    page.status === "closed" && page.hasImage && !page.corrected && (page.recognitionStatus === "not_run" || page.recognitionStatus === "failed");

  const startEdit = () => {
    setDraft(page.lines.map((l) => l.text).join("\n"));
    setEditing(true);
  };
  const saveEdit = () => {
    const texts = draft.split("\n").map((t) => t.trim()).filter(Boolean);
    // Keep each line's place on the page; anything the fee earner retyped is no longer "unsure".
    const lines: InkLine[] = texts.map((text, i) => ({
      text,
      uncertain: page.lines[i]?.text === text ? page.lines[i].uncertain : [],
      y: page.lines[i]?.y ?? (texts.length > 1 ? i / (texts.length - 1) : 0),
    }));
    save.mutate({ lines });
  };

  const reading = page.recognitionStatus === "processing";
  const unsureCount = page.lines.reduce((n, l) => n + l.uncertain.length, 0);

  return (
    <div className="grid gap-4 md:grid-cols-2 border border-border rounded-lg p-3" data-testid={`ink-page-${page.id}`}>
      <div className="min-w-0">
        {page.hasImage ? (
          <img
            src={`/api/ink/pages/${page.id}/image`}
            alt={`Handwritten page ${page.pageNumber}, as written`}
            className="w-full rounded border border-border bg-white"
            loading="lazy"
          />
        ) : (
          <div className="aspect-[1/1.41] w-full rounded border border-dashed border-border flex items-center justify-center text-sm text-muted-foreground">
            {page.status === "open" ? "Still being written" : "No picture of this page"}
          </div>
        )}
        <p className="text-xs text-muted-foreground mt-2 flex items-start gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
          <span title={page.evidence ? INK_EVIDENCE_LABELS[page.evidence] : undefined}>
            {INK_SOURCE_LABELS[page.source]}. {page.evidence ? `${INK_EVIDENCE_SHORT[page.evidence]}.` : ""}
            {page.contentHash ? ` Sealed (${page.contentHash.slice(0, 10)}…).` : ""}
          </span>
        </p>
      </div>

      <div className="min-w-0 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-medium">Page {page.pageNumber}</p>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            In the attendance note
            <Switch
              checked={page.includeInNote}
              disabled={save.isPending || page.lines.length === 0}
              onCheckedChange={(checked) => save.mutate({ lines: page.lines, includeInNote: checked })}
              data-testid={`switch-ink-include-${page.id}`}
            />
          </label>
        </div>

        {reading && (
          <p className="text-sm text-muted-foreground flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" /> Reading the page…
          </p>
        )}
        {page.recognitionStatus === "failed" && (
          <p className="text-sm text-destructive">This page could not be read. The original is kept. You can type what it says.</p>
        )}

        {editing ? (
          <div className="space-y-2">
            <Textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={Math.max(6, page.lines.length + 2)} className="text-sm" data-testid={`textarea-ink-${page.id}`} />
            <p className="text-xs text-muted-foreground">One line per line on the page. Words between ~~ and ~~ were crossed out: keep the marks to keep them crossed out. The original writing is never changed.</p>
            <div className="flex gap-2">
              <Button size="sm" onClick={saveEdit} disabled={save.isPending}>
                {save.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : "Save"}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setEditing(false)} disabled={save.isPending}>Cancel</Button>
            </div>
          </div>
        ) : (
          <>
            {page.lines.length > 0 ? (
              <ol className="space-y-1.5 text-sm">
                {page.lines.map((line, i) => (
                  <li key={i} className="flex items-start gap-2">
                    {typeof line.audioSecond === "number" && onSeek ? (
                      <button
                        type="button"
                        className="flex-shrink-0 inline-flex items-center gap-1 text-xs text-primary hover:underline mt-0.5"
                        onClick={() => onSeek(line.audioSecond! * 1000)}
                        title="Play the meeting at this moment"
                      >
                        <Play className="w-3 h-3" />
                        {formatAudioSecond(line.audioSecond)}
                      </button>
                    ) : null}
                    <span className="min-w-0 flex-1"><LineText line={line} /></span>
                    {typeof line.at === "number" && (
                      <time
                        dateTime={new Date(line.at).toISOString()}
                        className="flex-shrink-0 text-xs text-muted-foreground tabular-nums mt-0.5"
                        title={`When this line was started. ${page.evidence ? INK_EVIDENCE_LABELS[page.evidence] : ""}`.trim()}
                        data-testid={`text-ink-line-time-${page.id}-${i}`}
                      >
                        {new Date(line.at).toLocaleTimeString("en-GB")}
                      </time>
                    )}
                  </li>
                ))}
              </ol>
            ) : (
              !reading && page.recognitionStatus !== "failed" && <p className="text-sm text-muted-foreground">No text yet.</p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              {canConvert && (
                <Button size="sm" onClick={() => convert.mutate()} disabled={convert.isPending} data-testid={`button-ink-convert-${page.id}`}>
                  {convert.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
                  <span className="ml-1">{page.recognitionStatus === "failed" ? "Try converting again" : "Convert to text"}</span>
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={startEdit} disabled={reading} data-testid={`button-ink-edit-${page.id}`}>
                {page.lines.length ? "Correct the text" : "Type what it says"}
              </Button>
              {unsureCount > 0 && !page.corrected && (
                <span className="text-xs text-amber-700 dark:text-amber-400">
                  {unsureCount} word{unsureCount === 1 ? "" : "s"} to check
                </span>
              )}
              {page.corrected && <span className="text-xs text-muted-foreground">Checked by you</span>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * The Handwritten tab: each page as written beside what LegalNote read, for the fee earner to
 * check. Pages switched on here inform the attendance note as the fee earner's own words.
 */
export function HandwrittenPanel({
  caseId,
  sessionId,
  hasNote,
  onSeek,
}: {
  caseId: string;
  sessionId: string;
  /** The session already has an attendance note (or recording) of its own. */
  hasNote: boolean;
  onSeek?: (ms: number) => void;
}) {
  const { toast } = useToast();
  const { data } = useQuery<InkPageView[]>({
    queryKey: inkSessionKey(caseId, sessionId),
    refetchInterval: (query) =>
      (query.state.data ?? []).some((p) => p.recognitionStatus === "processing" || p.status === "open") ? 3000 : false,
  });
  const pages = Array.isArray(data) ? data : [];

  const makeNote = useMutation({
    mutationFn: () => inkApi.makeNote(caseId, sessionId),
    onSuccess: () => {
      queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0] ?? "").startsWith(`/api/cases/${caseId}`) });
      toast({ title: "Preparing the note", description: "It is made from your handwriting and appears here when ready." });
    },
    onError: (error) => toast({ title: "The note was not started", description: getApiErrorMessage(error, "Please try again."), variant: "destructive" }),
  });

  const readable = pages.some((p) => p.lines.length > 0);

  return (
    <Card data-testid="panel-handwritten">
      <CardHeader className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2">
            <PenLine className="w-5 h-5" /> Handwritten notes
          </CardTitle>
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" variant="outline">
              <Link href={`/write?caseId=${caseId}&sessionId=${sessionId}`} data-testid="link-ink-write-more">Write a page</Link>
            </Button>
            {!hasNote && (
              <Button size="sm" onClick={() => makeNote.mutate()} disabled={!readable || makeNote.isPending} data-testid="button-ink-make-note">
                {makeNote.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4 mr-1.5" />}
                Make the note from my handwriting
              </Button>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {pages.length === 0 ? (
          <p className="text-sm text-muted-foreground">No handwritten pages for this meeting yet.</p>
        ) : (
          pages.map((p) => <PageCard key={p.id} page={p} caseId={caseId} sessionId={sessionId} onSeek={onSeek} />)
        )}
      </CardContent>
    </Card>
  );
}
