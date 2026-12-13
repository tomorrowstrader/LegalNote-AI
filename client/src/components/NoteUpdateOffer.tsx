import { useMutation, useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiRequest, getApiErrorMessage, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

type NoteUpdates = { updates: Array<{ sessionId: string; documentId: string }> };

const UPDATE_REASON =
  "LegalNote went back into this meeting after this note was made and recorded the rest of it. Produce the note from the whole meeting, keeping the fee earner's changes.";

/**
 * LegalNote went back into a meeting after its note was edited or adopted. That note is
 * never changed on its own; this offers an updated version made from the whole meeting.
 */
export function NoteUpdateOffer({ caseId, disabled }: { caseId: string; disabled?: boolean }) {
  const { toast } = useToast();
  const { data } = useQuery<NoteUpdates>({ queryKey: [`/api/cases/${caseId}/note-updates`] });

  const produce = useMutation({
    mutationFn: (documentId: string) =>
      apiRequest("POST", `/api/cases/${caseId}/documents/${documentId}/produce-version`, {
        reason: UPDATE_REASON,
        useLatestRecording: true,
      }),
    onSuccess: () => {
      toast({
        title: "Producing the updated note",
        description: "It is added as a further version. The version on file now stays as it is.",
        duration: 5000,
      });
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}`] });
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}/processing-status`] });
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}/documents`] });
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}/note-updates`] });
    },
    onError: (error: unknown) => {
      toast({
        title: "Couldn't produce the updated note",
        description: getApiErrorMessage(error, "Please try again in a moment."),
        variant: "destructive",
      });
    },
  });

  const updates = data?.updates ?? [];
  if (updates.length === 0) return null;
  return (
    <div className="space-y-3">
      {updates.map((u) => (
        <div
          key={u.documentId}
          className="p-4 rounded-md border border-border bg-muted/40 space-y-3"
          data-testid={`note-update-offer-${u.documentId}`}
        >
          <div>
            <p className="text-sm font-semibold text-foreground">LegalNote recorded more of this meeting</p>
            <p className="text-sm text-muted-foreground mt-0.5">
              It went back in after this note was edited or adopted, so the note hasn't changed. Produce an updated
              version from the whole meeting if you want one.
            </p>
          </div>
          <Button
            size="sm"
            onClick={() => produce.mutate(u.documentId)}
            disabled={disabled || produce.isPending}
            data-testid={`button-produce-updated-note-${u.documentId}`}
          >
            {produce.isPending ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : null}
            Produce an updated version
          </Button>
        </div>
      ))}
    </div>
  );
}
