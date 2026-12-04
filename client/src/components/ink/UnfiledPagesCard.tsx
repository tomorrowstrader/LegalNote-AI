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
import { INK_EVIDENCE_LABELS, INK_SOURCE_LABELS, struckParts } from "@shared/ink";
import { RECORDING_TYPE_LABELS, type Case, type RecordingType } from "@shared/schema";

const UNFILED_KEY = ["/api/ink/unfiled"];
const FILE_TYPES: RecordingType[] = ["file_note", "court_hearing", "police_station", "full_meeting", "telephone_call"];

function FilePageDialog({ page, onClose }: { page: InkPageView; onClose: () => void }) {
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
      onClose();
      toast({ title: "Page filed", description: "It is on the matter as its own session, under Handwritten." });
      setLocation(`/case/${caseId}?sessionId=${filed.meetingSessionId}&tab=handwritten`);
    },
    onError: (error) => toast({ title: "Not filed", description: getApiErrorMessage(error, "Please try again."), variant: "destructive" }),
  });

  return (
    <Dialog open onOpenChange={(next) => !next && !file.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg" data-testid="dialog-file-ink">
        <DialogHeader>
          <DialogTitle>File this page</DialogTitle>
          <DialogDescription>
            {page.firstWrittenAt ? `Written ${format(new Date(page.firstWrittenAt), "d MMM yyyy 'at' HH:mm")}. ` : ""}
            It becomes a new session on the matter, kept exactly as written.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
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

const plainFirstLine = (page: InkPageView) =>
  page.lines[0] ? struckParts(page.lines[0].text).map((p) => p.text).join("") : "";

/** "Written 14:52–14:57 during 'Smith completion call'": the meeting the pen pages fall in, to confirm. */
function suggestionText(page: InkPageView): string | null {
  const s = page.suggestedTarget;
  if (!s) return null;
  const from = page.firstWrittenAt ? format(new Date(page.firstWrittenAt), "HH:mm") : null;
  const to = page.lastWrittenAt ? format(new Date(page.lastWrittenAt), "HH:mm") : null;
  const when = from ? `Written ${from}${to && to !== from ? `–${to}` : ""}` : "Written";
  return s.afterEnd ? `${when}, just after '${s.title}' ended` : `${when} during '${s.title}'`;
}

/** One click to file a pen page to the meeting it was written in. */
function useFileToSuggestion() {
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  return useMutation({
    mutationFn: async (page: InkPageView) => {
      const s = page.suggestedTarget!;
      const body =
        s.kind === "import"
          ? { meetingImportId: s.id }
          : s.kind === "session"
            ? { caseId: s.caseId, meetingSessionId: s.id }
            : { caseId: s.caseId, sessionTitle: s.title };
      return inkApi.file(page.id, body);
    },
    onSuccess: (filed) => {
      queryClient.invalidateQueries({ queryKey: UNFILED_KEY });
      queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0] ?? "").includes("/ink") });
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
              <img src={`/api/ink/pages/${page.id}/image`} alt="" className="w-12 h-16 object-cover rounded border border-border bg-white" loading="lazy" />
            ) : (
              <div className="w-12 h-16 rounded border border-dashed border-border" />
            )}
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium truncate">{plainFirstLine(page) || INK_SOURCE_LABELS[page.source]}</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {page.firstWrittenAt ? `Written ${format(new Date(page.firstWrittenAt), "d MMM yyyy, HH:mm")} · ` : `Added ${format(new Date(page.createdAt), "d MMM yyyy, HH:mm")} · `}
                {page.evidence ? INK_EVIDENCE_LABELS[page.evidence] : ""}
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
