import { useMutation } from "@tanstack/react-query";
import { Link } from "wouter";
import { format } from "date-fns";
import { FileText, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getApiErrorMessage, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { inkApi, type InkPageView } from "@/lib/ink";
import { INK_SOURCE_LABELS, struckParts } from "@shared/ink";

export const matterInkKey = (caseId: string) => [`/api/cases/${caseId}/ink`];

function LineText({ text }: { text: string }) {
  return (
    <>
      {struckParts(text).map((part, i) =>
        part.struck ? (
          <s key={i} title="Crossed out on the page">{part.text}</s>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </>
  );
}

/**
 * One handwritten page in the matter's Notes: its text, and the drawing itself a click away.
 * The page is sealed as written; the text is a reading of it, which the fee earner can correct
 * in the meeting's Handwritten tab.
 */
export function HandwrittenNoteEntry({ page, caseId }: { page: InkPageView; caseId: string }) {
  const { toast } = useToast();
  const convert = useMutation({
    mutationFn: () => inkApi.convertToText(page),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: matterInkKey(caseId) }),
    onError: (error) => toast({ title: "Not converted", description: getApiErrorMessage(error, "Please try again."), variant: "destructive" }),
  });
  const reading = page.recognitionStatus === "processing";
  const canConvert =
    page.status === "closed" && page.hasImage && !page.corrected && (page.recognitionStatus === "not_run" || page.recognitionStatus === "failed");
  const when = page.firstWrittenAt ?? page.createdAt;

  return (
    <article className="border-b border-border/60 pb-5 last:border-0 last:pb-0" data-testid={`note-handwritten-${page.id}`}>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Badge variant="outline" className="text-[10px] h-5 border-[#B08A45]/50 text-[#7A5C42]">Handwritten</Badge>
        <time className="text-xs text-muted-foreground">{format(new Date(when), "d MMM yyyy · HH:mm")}</time>
        <span className="text-xs text-muted-foreground">{INK_SOURCE_LABELS[page.source]}</span>
      </div>
      <div className="flex gap-4">
        <div className="min-w-0 flex-1">
          {page.lines.length > 0 ? (
            <div className="space-y-1 text-sm leading-relaxed text-foreground" data-testid={`text-handwritten-${page.id}`}>
              {page.lines.map((line, i) => (
                <p key={i}>
                  <LineText text={line.text} />
                </p>
              ))}
            </div>
          ) : reading ? (
            <p className="text-sm text-muted-foreground flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" /> Turning the handwriting into text…
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              {page.recognitionStatus === "failed" ? "This page could not be read yet." : "No text yet."}
            </p>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {canConvert && (
              <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={() => convert.mutate()} disabled={convert.isPending} data-testid={`button-note-convert-${page.id}`}>
                {convert.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
                <span className="ml-1">{page.recognitionStatus === "failed" ? "Try again" : "Convert to text"}</span>
              </Button>
            )}
            {page.meetingSessionId && (
              <Link
                href={`/case/${caseId}?sessionId=${page.meetingSessionId}&tab=handwritten`}
                className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
                data-testid={`link-note-handwritten-session-${page.id}`}
              >
                Correct the text or make a note from it
              </Link>
            )}
          </div>
        </div>
        {page.hasImage ? (
          <a
            href={`/api/ink/pages/${page.id}/image`}
            target="_blank"
            rel="noreferrer"
            title="Open the handwriting as written"
            className="flex-shrink-0"
            data-testid={`link-note-drawing-${page.id}`}
          >
            <img
              src={`/api/ink/pages/${page.id}/image`}
              alt="The handwritten page, as written"
              className="w-24 h-32 object-cover object-top rounded border border-border bg-white"
              loading="lazy"
            />
          </a>
        ) : (
          <div className="w-24 h-32 flex-shrink-0 rounded border border-dashed border-border" aria-hidden="true" />
        )}
      </div>
    </article>
  );
}
