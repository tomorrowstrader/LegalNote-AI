import { useState } from "react";
import { useLocation } from "wouter";
import { format } from "date-fns";
import { Loader2, Mic, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { INTERRUPTED_RECORDINGS_KEY, useInterruptedRecordings } from "@/hooks/useInterruptedRecordings";
import {
  discardInterruptedRecording,
  friendlyRecoveryError,
  recoverInterruptedRecording,
  type InterruptedRecording,
} from "@/lib/recordingRescue";

export const INTERRUPTED_RECORDINGS_CARD_ID = "card-interrupted-recordings";

function lengthLabel(seconds: number): string {
  if (!seconds) return "";
  const minutes = Math.max(1, Math.round(seconds / 60));
  return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`;
}

/**
 * Recordings that were cut off and could not be recovered automatically. Sits on
 * the dashboard beside the recordings waiting to be filed, and never blocks the screen.
 */
export function InterruptedRecordingsCard() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { data } = useInterruptedRecordings();
  const items = Array.isArray(data) ? data : [];
  const [working, setWorking] = useState<{ id: string; percent: number; status: string } | null>(null);
  const [deleting, setDeleting] = useState<InterruptedRecording | null>(null);
  const [deletePending, setDeletePending] = useState(false);

  const refresh = () => queryClient.invalidateQueries({ queryKey: INTERRUPTED_RECORDINGS_KEY });

  const recover = async (item: InterruptedRecording) => {
    if (working) return;
    setWorking({ id: item.id, percent: 2, status: "Starting…" });
    try {
      const result = await recoverInterruptedRecording(item, (percent, status) =>
        setWorking({ id: item.id, percent, status }),
      );
      queryClient.invalidateQueries({ queryKey: ["/api/cases"] });
      refresh();
      toast({
        title: "Recording recovered",
        description: result.hasConsent
          ? "It's saved to a new matter. Add the client details there."
          : "It's saved to a new matter. Consent wasn't confirmed during this recording.",
      });
      if (result.caseId) setLocation(`/case/${result.caseId}`);
    } catch (error: any) {
      toast({
        title: "The recording wasn't recovered",
        description: friendlyRecoveryError(error?.message),
        variant: "destructive",
      });
      refresh();
    } finally {
      setWorking(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeletePending(true);
    try {
      await discardInterruptedRecording(deleting);
      toast({ title: "Recording deleted" });
      setDeleting(null);
      refresh();
    } catch {
      toast({ title: "The recording wasn't deleted", description: "Try again.", variant: "destructive" });
    } finally {
      setDeletePending(false);
    }
  };

  if (items.length === 0) return null;

  return (
    <div
      id={INTERRUPTED_RECORDINGS_CARD_ID}
      className="mb-6 border border-amber-500/30 bg-amber-500/5 rounded-lg overflow-hidden scroll-mt-24"
      data-testid="card-interrupted-recordings"
    >
      <div className="flex items-center gap-2 px-4 py-3 border-b border-amber-500/20">
        <Mic className="w-4 h-4 text-amber-600 dark:text-amber-400" />
        <p className="text-sm font-semibold text-amber-700 dark:text-amber-300">
          {items.length} interrupted recording{items.length !== 1 ? "s" : ""} to recover
        </p>
      </div>
      <div className="divide-y divide-amber-500/10">
        {items.map((item) => (
          <div key={item.id} className="px-4 py-3" data-testid={`row-interrupted-${item.id}`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-foreground truncate">{item.title || "Recording"}</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Interrupted {format(new Date(item.startedAt), "d MMM yyyy, HH:mm")}
                  {item.durationSeconds ? ` · about ${lengthLabel(item.durationSeconds)}` : ""}
                  {item.deviceOnly && (
                    <span className="text-amber-700 dark:text-amber-300"> · saved on this device only</span>
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2 flex-shrink-0">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => recover(item)}
                  disabled={working !== null}
                  data-testid={`button-recover-interrupted-${item.id}`}
                >
                  {working?.id === item.id ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> : null}
                  Recover to a matter
                </Button>
                <Button
                  size="icon"
                  variant="outline"
                  aria-label="Delete recording"
                  onClick={() => setDeleting(item)}
                  disabled={working?.id === item.id}
                  data-testid={`button-delete-interrupted-${item.id}`}
                >
                  <Trash2 className="w-3.5 h-3.5 text-muted-foreground" />
                </Button>
              </div>
            </div>
            {working?.id === item.id && (
              <div className="mt-2 space-y-1">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="truncate">{working.status}</span>
                  <span className="tabular-nums">{working.percent}%</span>
                </div>
                <Progress value={working.percent} className="h-1.5" />
              </div>
            )}
          </div>
        ))}
      </div>

      <Dialog open={!!deleting} onOpenChange={(next) => !next && !deletePending && setDeleting(null)}>
        <DialogContent className="sm:max-w-md" data-testid="dialog-delete-interrupted">
          <DialogHeader>
            <DialogTitle>Delete this recording?</DialogTitle>
            <DialogDescription>
              The audio is deleted and can't be recovered. Nothing has been filed on a matter.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleting(null)} disabled={deletePending}>
              Keep it
            </Button>
            <Button
              variant="destructive"
              onClick={confirmDelete}
              disabled={deletePending}
              data-testid="button-confirm-delete-interrupted"
            >
              {deletePending ? <Loader2 className="w-4 h-4 animate-spin" /> : "Delete recording"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
