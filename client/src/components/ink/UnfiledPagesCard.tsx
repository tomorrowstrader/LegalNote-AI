import { useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { Loader2, PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { getApiErrorMessage, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { inkApi, type InkPageView } from "@/lib/ink";
import { INK_EVIDENCE_LABELS, INK_EVIDENCE_SHORT, INK_SOURCE_LABELS, struckParts } from "@shared/ink";
import { RECORDING_TYPE_LABELS, type Case, type RecordingType } from "@shared/schema";

export const UNFILED_KEY = ["/api/ink/unfiled"];

/** Filed pages are turned into text on arrival when they have none yet; the drawing is kept. */
export function convertOnArrival(filed: InkPageView) {
  if (filed.status !== "closed" || filed.corrected) return;
  if (filed.recognitionStatus !== "not_run" && filed.recognitionStatus !== "failed") return;
  void inkApi.convertToText(filed).catch(() => {
    // The page is filed either way; Convert to text stays on it in the matter's Notes.
  });
}
const FILE_TYPES: RecordingType[] = ["file_note", "court_hearing", "police_station", "full_meeting", "telephone_call"];

export function FilePageDialog({ page, onClose }: { page: InkPageView; onClose: () => void }) {
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const { data: cases } = useQuery<Case[]>({ queryKey: ["/api/cases"] });
  const [caseId, setCaseId] = useState("");
  const [type, setType] = useState<RecordingType>("file_note");
  const [title, setTitle] = useState("");
  const open = useMemo(() => (Array.isArray(cases) ? cases.filter((c: any) => c.status !== "archived") : []), [cases]);

  const file = useMutation({
    mutationFn: () => inkApi.file(page.id, { caseId, recordingType: type, sessionTitle: title || undefined }),
    onSuccess: (filed) => {
      queryClient.invalidateQueries({ queryKey: UNFILED_KEY });
      queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0] ?? "").startsWith(`/api/cases/${caseId}`) });
      convertOnArrival(filed);
      onClose();
      toast({ title: "Page filed", description: "It is in the matter's Notes, turned into text, with the drawing kept." });
      setLocation(`/case/${caseId}?section=notes`);
    },
    onError: (error) => toast({ title: "Not filed", description: getApiErrorMessage(error, "Please try again."), variant: "destructive" }),
  });

  return (
    <Dialog open onOpenChange={(next) => !next && !file.isPending && onClose()}>
      <DialogContent className={page.hasImage ? "sm:max-w-4xl" : "sm:max-w-lg"} data-testid="dialog-file-ink">
        <DialogHeader>
          <DialogTitle>{plainFirstLine(page) || "Handwritten page"}</DialogTitle>
          <DialogDescription>
            {page.firstWrittenAt ? `Written ${format(new Date(page.firstWrittenAt), "d MMM yyyy 'at' HH:mm")}. ` : ""}
            Read it, then file it. It becomes a new session on the matter, kept exactly as written.
          </DialogDescription>
        </DialogHeader>
        <div className={page.hasImage ? "grid gap-6 py-2 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]" : "py-2"}>
        {page.hasImage && (
          <a
            href={`/api/ink/pages/${page.id}/image`}
            target="_blank"
            rel="noreferrer"
            className="block max-h-[62vh] overflow-auto rounded-xl border border-[var(--ln-hair-soft)] bg-white"
            title="Open the page full size in a new tab"
            data-testid="img-ink-page-large"
          >
            <img src={`/api/ink/pages/${page.id}/image`} alt="Handwritten page" className="w-full h-auto" />
          </a>
        )}
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="ink-matter">Matter</Label>
            <Select value={caseId} onValueChange={setCaseId}>
              <SelectTrigger id="ink-matter" data-testid="select-ink-matter"><SelectValue placeholder="Choose a matter" /></SelectTrigger>
              <SelectContent>
                {open.map((c: any) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.title}
                    {c.matterReference ? ` (${c.matterReference})` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ink-type">What it records</Label>
            <Select value={type} onValueChange={(v) => setType(v as RecordingType)}>
              <SelectTrigger id="ink-type"><SelectValue /></SelectTrigger>
              <SelectContent>
                {FILE_TYPES.map((t) => <SelectItem key={t} value={t}>{RECORDING_TYPE_LABELS[t]}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ink-title">Title (optional)</Label>
            <Input id="ink-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Handwritten notes" maxLength={200} />
          </div>
        </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={file.isPending}>Cancel</Button>
          <Button onClick={() => file.mutate()} disabled={!caseId || file.isPending} data-testid="button-confirm-file-ink">
            {file.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : "File page"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export const plainFirstLine = (page: InkPageView) =>
  page.lines[0] ? struckParts(page.lines[0].text).map((p) => p.text).join("") : "";

/** "Written 14:52 to 14:57 during 'Smith completion call'": the meeting the pen pages fall in, to confirm. */
export function suggestionText(page: InkPageView): string | null {
  const s = page.suggestedTarget;
  if (!s) return null;
  const from = page.firstWrittenAt ? format(new Date(page.firstWrittenAt), "HH:mm") : null;
  const to = page.lastWrittenAt ? format(new Date(page.lastWrittenAt), "HH:mm") : null;
  const when = from ? `Written ${from}${to && to !== from ? ` to ${to}` : ""}` : "Written";
  return s.afterEnd ? `${when}, just after '${s.title}' ended` : `${when} during '${s.title}'`;
}

/** One click to file a pen page to the meeting it was written in. */
export function useFileToSuggestion() {
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  return useMutation({
    mutationFn: (page: InkPageView) => inkApi.file(page.id, { useSuggestion: true }),
    onSuccess: (filed) => {
      queryClient.invalidateQueries({ queryKey: UNFILED_KEY });
      queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0] ?? "").includes("/ink") });
      convertOnArrival(filed);
      toast({ title: "Page filed", description: "It is with the meeting it was written in, under Handwritten." });
      if (filed.caseId && filed.meetingSessionId) setLocation(`/case/${filed.caseId}?sessionId=${filed.meetingSessionId}&tab=handwritten`);
    },
    onError: (error) =>
      toast({
        title: "Not filed",
        description: getApiErrorMessage(error, "The page is still in Unfiled pages. Try again, or choose the matter yourself."),
        variant: "destructive",
      }),
  });
}

/** Handwritten pages written away from a matter (court, a police station, a photo), waiting to be filed. */
export function UnfiledPagesCard() {
  const [filing, setFiling] = useState<InkPageView | null>(null);
  const { data } = useQuery<InkPageView[] | null>({ queryKey: UNFILED_KEY });
  const pages = Array.isArray(data) ? data : [];
  const fileToSuggestion = useFileToSuggestion();
  if (pages.length === 0) return null;

  return (
    <div className="mb-6 border border-amber-500/30 bg-amber-500/5 rounded-lg overflow-hidden" data-testid="card-unfiled-pages">
      <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-amber-500/20">
        <p className="text-sm font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-2">
          <PenLine className="w-4 h-4" />
          {pages.length} handwritten page{pages.length !== 1 ? "s" : ""} to file
        </p>
        <Link href="/write" className="text-xs text-muted-foreground hover:underline">Write another</Link>
      </div>
      <div className="divide-y divide-amber-500/10">
        {pages.map((page) => (
          <div key={page.id} className="flex flex-wrap items-center gap-3 px-4 py-3" data-testid={`row-unfiled-${page.id}`}>
            {page.hasImage ? (
              <button type="button" onClick={() => setFiling(page)} aria-label="View this page" className="rounded transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <img src={`/api/ink/pages/${page.id}/image`} alt="" className="w-12 h-16 object-cover rounded border border-border bg-white" loading="lazy" />
              </button>
            ) : (
              <div className="w-12 h-16 rounded border border-dashed border-border" />
            )}
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium truncate">{plainFirstLine(page) || INK_SOURCE_LABELS[page.source]}</p>
              <p className="text-xs text-muted-foreground mt-0.5" title={page.evidence ? INK_EVIDENCE_LABELS[page.evidence] : undefined}>
                {page.firstWrittenAt ? `Written ${format(new Date(page.firstWrittenAt), "d MMM yyyy, HH:mm")} · ` : `Added ${format(new Date(page.createdAt), "d MMM yyyy, HH:mm")} · `}
                {page.evidence ? INK_EVIDENCE_SHORT[page.evidence] : ""}
              </p>
              {suggestionText(page) && (
                <p className="text-xs text-foreground/80 mt-0.5" data-testid={`text-ink-suggestion-${page.id}`}>
                  {suggestionText(page)}
                  {page.suggestedTarget?.caseId ? "" : ". That meeting has no matter yet, so choose one."}
                </p>
              )}
            </div>
            {page.suggestedTarget?.caseId && (
              <Button
                size="sm"
                onClick={() => fileToSuggestion.mutate(page)}
                disabled={page.status === "open" || fileToSuggestion.isPending}
                data-testid={`button-file-ink-suggested-${page.id}`}
              >
                {fileToSuggestion.isPending && fileToSuggestion.variables?.id === page.id ? <Loader2 className="w-4 h-4 animate-spin" /> : "File to this meeting"}
              </Button>
            )}
            {page.hasImage && (
              <Button size="sm" variant="ghost" onClick={() => setFiling(page)} data-testid={`button-view-ink-${page.id}`}>
                View
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={() => setFiling(page)} disabled={page.status === "open"} data-testid={`button-file-ink-${page.id}`}>
              {page.suggestedTarget ? "Somewhere else" : "File to matter"}
            </Button>
          </div>
        ))}
      </div>
      {filing && <FilePageDialog key={filing.id} page={filing} onClose={() => setFiling(null)} />}
    </div>
  );
}
