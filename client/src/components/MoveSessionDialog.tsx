import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Loader2 } from "lucide-react";
import type { Case, Client, PracticeArea } from "@shared/schema";
import { PRACTICE_AREAS, PRACTICE_AREA_LABELS } from "@shared/schema";
import { CAPTURE_CONFLICT_DEFERRAL_NOTE, isClientMatterKind } from "@shared/matterKinds";
import { SESSION_MOVE_REASON_MAX } from "@shared/sessionMove";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MatterSearchPicker } from "@/components/MatterSearchPicker";
import ClientNameAutocomplete from "@/components/ClientNameAutocomplete";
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
  // A matter that is not on LegalNote yet, for a client who may not be either.
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [typed, setTyped] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newClient, setNewClient] = useState<Client | null>(null);
  const [clientQuery, setClientQuery] = useState("");
  const [newPracticeArea, setNewPracticeArea] = useState<PracticeArea | "">("");
  const { data: cases = [] } = useQuery<Case[]>({ queryKey: ["/api/cases"] });
  const choices = useMemo(() => cases.filter((c) => c.id !== caseId && !c.archived), [cases, caseId]);
  const target = choices.find((c) => c.id === targetId);
  const needsPracticeArea = mode === "existing" && !!target && isClientMatterKind(target.matterKind) && !target.practiceArea;
  const reasonReady = reason.trim().length >= 3;
  const newClientName = (newClient?.name ?? clientQuery).trim();
  const ready = mode === "new"
    ? !!newTitle.trim() && !!newClientName && !!newPracticeArea && reasonReady
    : !!target && reasonReady && (!needsPracticeArea || !!practiceArea);

  /** Opens the new matter the way Quick Record does: the client is found or added, conflict check deferred. */
  const openNewMatter = async (): Promise<Case> => {
    let client = newClient;
    if (!client) {
      const matches = await apiRequest<Client[]>("GET", `/api/clients/search?q=${encodeURIComponent(newClientName)}`);
      client = matches.find((c) => c.name.toLowerCase() === newClientName.toLowerCase()) ?? null;
      if (!client) client = await apiRequest<Client>("POST", "/api/clients", { name: newClientName });
      queryClient.invalidateQueries({ queryKey: ["/api/clients"] });
    }
    const created = await apiRequest<Case>("POST", "/api/cases", {
      title: newTitle.trim(),
      clientId: client.id,
      clientName: client.name,
      matterKind: "client",
      practiceArea: newPracticeArea,
      status: "pending",
      priority: "normal",
      conflictCheckCompleted: false,
      conflictCheckNote: CAPTURE_CONFLICT_DEFERRAL_NOTE,
    });
    queryClient.invalidateQueries({ queryKey: ["/api/cases"] });
    return created;
  };

  const move = useMutation({
    mutationFn: async () => {
      let destination = target ?? null;
      if (mode === "new") {
        destination = await openNewMatter();
        // If the move itself fails, the matter is already open: a retry moves to it, not a second one.
        setTargetId(destination.id);
        setMode("existing");
      }
      const result = await apiRequest<MoveResult>("POST", `/api/sessions/${sessionId}/move`, {
        targetCaseId: destination!.id,
        practiceArea: needsPracticeArea ? practiceArea : undefined,
        reason: reason.trim(),
      });
      return { result, destination: destination! };
    },
    onSuccess: ({ result, destination }) => {
      queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0] ?? "").startsWith("/api/cases") || String(q.queryKey[0] ?? "").startsWith("/api/sessions") });
      onClose();
      toast({
        title: "Meeting moved",
        description: result.consentError
          ?? `It is on ${destination.clientName || destination.title || "the matter"} now, in meeting order. Both matters' audit trails record the move.${result.holdCarried ? " The litigation hold came with it." : ""}`,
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
            {sessionLabel} moves with its recording, transcript, documents, handwriting and consent record.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          {mode === "existing" ? (
            <MatterSearchPicker
              matters={choices}
              value={targetId}
              onChange={setTargetId}
              idPrefix="move"
              label="Move to"
              autoFocus
              createLabel="Not on LegalNote yet? Open a new matter"
              createForLabel={(query) => `New matter for "${query}"`}
              createHint="Adds the client if they are new, then moves the meeting to it."
              onCreateNew={(query) => {
                setTyped(query);
                setClientQuery(query);
                setNewClient(null);
                setMode("new");
              }}
            />
          ) : (
            <div className="space-y-3 rounded-md border border-border p-3" data-testid="move-new-matter">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-medium">New matter</p>
                <button
                  type="button"
                  className="text-xs font-medium text-accent hover:underline"
                  onClick={() => setMode("existing")}
                  disabled={move.isPending}
                  data-testid="button-move-back-to-existing"
                >
                  Back to existing matters
                </button>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="move-new-client">Client</Label>
                <ClientNameAutocomplete
                  id="move-new-client"
                  initialQuery={typed}
                  selectedClient={newClient}
                  onSelect={(client) => {
                    setNewClient(client);
                    setClientQuery(client.name);
                  }}
                  onClear={() => {
                    setNewClient(null);
                    setClientQuery("");
                  }}
                  onQueryChange={setClientQuery}
                  placeholder="Search existing clients or type a new name"
                  data-testid="input-move-new-client"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="move-new-title">Matter title</Label>
                <Input
                  id="move-new-title"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. Purchase of 12 High Street"
                  data-testid="input-move-new-title"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="move-new-practice-area">Practice area</Label>
                <Select value={newPracticeArea || undefined} onValueChange={(v) => setNewPracticeArea(v as PracticeArea)}>
                  <SelectTrigger id="move-new-practice-area" data-testid="select-move-new-practice-area">
                    <SelectValue placeholder="Choose a practice area" />
                  </SelectTrigger>
                  <SelectContent>
                    {PRACTICE_AREAS.map((area) => (
                      <SelectItem key={area} value={area}>{PRACTICE_AREA_LABELS[area]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <p className="text-xs text-muted-foreground">The conflict check is marked to complete before the note is approved.</p>
            </div>
          )}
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
            {move.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : mode === "new" ? "Open matter and move" : "Move meeting"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
