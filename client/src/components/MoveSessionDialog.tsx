import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Loader2 } from "lucide-react";
import type { Case, PracticeArea } from "@shared/schema";
import { PRACTICE_AREAS, PRACTICE_AREA_LABELS } from "@shared/schema";
import { isClientMatterKind } from "@shared/matterKinds";
import { SESSION_MOVE_REASON_MAX } from "@shared/sessionMove";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MatterSearchPicker } from "@/components/MatterSearchPicker";
import { apiRequest, getApiErrorMessage, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

interface MoveResult {
  toCaseId: string;
  sessionId: string;
  holdCarried: boolean;
  consentCarried: number;
  consentError: string | null;
}

/** Moves a filed meeting, with everything tied to it, to the matter it belongs to. */
export function MoveSessionDialog({
  sessionId,
  caseId,
  sessionLabel,
  onClose,
}: {
  sessionId: string;
  caseId: string;
  sessionLabel: string;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const [targetId, setTargetId] = useState("");
  const [practiceArea, setPracticeArea] = useState<PracticeArea | "">("");
  const [reason, setReason] = useState("");
  const { data: cases = [] } = useQuery<Case[]>({ queryKey: ["/api/cases"] });
  const choices = useMemo(() => cases.filter((c) => c.id !== caseId && !c.archived), [cases, caseId]);
  const target = choices.find((c) => c.id === targetId);
  const needsPracticeArea = !!target && isClientMatterKind(target.matterKind) && !target.practiceArea;
  const ready = !!target && reason.trim().length >= 3 && (!needsPracticeArea || !!practiceArea);

  const move = useMutation({
    mutationFn: () =>
      apiRequest<MoveResult>("POST", `/api/sessions/${sessionId}/move`, {
        targetCaseId: targetId,
        practiceArea: needsPracticeArea ? practiceArea : undefined,
        reason: reason.trim(),
      }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0] ?? "").startsWith("/api/cases") || String(q.queryKey[0] ?? "").startsWith("/api/sessions") });
      onClose();
      toast({
        title: "Meeting moved",
        description: result.consentError
          ?? `It is on ${target?.clientName || target?.title || "the matter"} now, in meeting order. Both matters' audit trails record the move.${result.holdCarried ? " The litigation hold came with it." : ""}`,
        variant: result.consentError ? "destructive" : undefined,
        duration: 9000,
      });
      setLocation(`/case/${result.toCaseId}?sessionId=${result.sessionId}`);
    },
    onError: (error) =>
      toast({ title: "Not moved", description: getApiErrorMessage(error, "Nothing was moved. Try again."), variant: "destructive" }),
  });

  return (
    <Dialog open onOpenChange={(open) => !open && !move.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg" data-testid="dialog-move-session">
        <DialogHeader>
          <DialogTitle>Move to another matter</DialogTitle>
          <DialogDescription>
            {sessionLabel} moves with its recording, transcript, documents, handwriting and consent record. Documents keep their wording, so check any client name or file reference in them.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <MatterSearchPicker matters={choices} value={targetId} onChange={setTargetId} idPrefix="move" label="Move to" autoFocus />
          {needsPracticeArea && (
            <div className="space-y-1.5">
              <Label htmlFor="move-practice-area">Practice area</Label>
              <Select value={practiceArea || undefined} onValueChange={(v) => setPracticeArea(v as PracticeArea)}>
                <SelectTrigger id="move-practice-area" data-testid="select-move-practice-area">
                  <SelectValue placeholder="This matter needs a practice area" />
                </SelectTrigger>
                <SelectContent>
                  {PRACTICE_AREAS.map((area) => (
                    <SelectItem key={area} value={area}>{PRACTICE_AREA_LABELS[area]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="move-reason">Why is it moving?</Label>
            <Textarea
              id="move-reason"
              value={reason}
              maxLength={SESSION_MOVE_REASON_MAX}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Filed on the wrong matter"
              rows={2}
              data-testid="input-move-reason"
            />
            <p className="text-xs text-muted-foreground">Recorded on both matters' audit trails.</p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={move.isPending}>Cancel</Button>
          <Button onClick={() => move.mutate()} disabled={!ready || move.isPending} data-testid="button-confirm-move-session">
            {move.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Move meeting"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
