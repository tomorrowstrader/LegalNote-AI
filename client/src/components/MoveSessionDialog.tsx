import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Loader2 } from "lucide-react";
import type { Case, Client, PracticeArea } from "@shared/schema";
import { PRACTICE_AREAS, PRACTICE_AREA_LABELS } from "@shared/schema";
import { CAPTURE_CONFLICT_DEFERRAL_NOTE, isClientMatterKind, MATTER_KIND_LABELS, type MatterKind } from "@shared/matterKinds";
import { recordingTypesForMatterKind } from "@shared/recordingTypes";
import { SESSION_MOVE_REASON_MAX } from "@shared/sessionMove";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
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
  recordingType,
  onClose,
}: {
  sessionId: string;
  caseId: string;
  sessionLabel: string;
  /** The meeting's type: a non-client matter only holds internal meetings and file notes. */
  recordingType?: string | null;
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
  const [newKind, setNewKind] = useState<MatterKind>("client");
  const [newExternal, setNewExternal] = useState(false);
  const newIsClient = isClientMatterKind(newKind);
  const { data: cases = [] } = useQuery<Case[]>({ queryKey: ["/api/cases"] });
  const choices = useMemo(() => cases.filter((c) => c.id !== caseId && !c.archived), [cases, caseId]);
  const target = choices.find((c) => c.id === targetId);
  const needsPracticeArea = mode === "existing" && !!target && isClientMatterKind(target.matterKind) && !target.practiceArea;
  const reasonReady = reason.trim().length >= 3;
  const newClientName = (newClient?.name ?? clientQuery).trim();
  // Said before anything is opened, so a refused move never leaves an empty matter behind.
  const kindFits = (kind: string | null | undefined) => !recordingType || recordingTypesForMatterKind(kind).includes(recordingType);
  const destinationKind = mode === "new" ? newKind : target?.matterKind;
  const typeMismatch = (mode === "new" || !!target) && !kindFits(destinationKind)
    ? "A non-client matter only holds internal meetings and file notes. Change this meeting's type first, or choose a client matter."
    : null;
  const ready = !typeMismatch && (mode === "new"
    ? !!newTitle.trim() && reasonReady && (!newIsClient || (!!newClientName && !!newPracticeArea))
    : !!target && reasonReady && (!needsPracticeArea || !!practiceArea));

  /** Opens the new matter the way Quick Record does: the client is found or added, conflict check deferred. */
  const openNewMatter = async (): Promise<Case> => {
    if (!newIsClient) {
      // A non-client matter: no client, practice area or conflict check. A contact is optional.
      const created = await apiRequest<Case>("POST", "/api/cases", {
        title: newTitle.trim(),
        matterKind: newKind,
        clientId: newClient?.id,
        hasExternalAttendees: newExternal,
        status: "pending",
        priority: "normal",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/cases"] });
      return created;
    }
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
              createHint="A client matter or a non-client meeting. A new client is added, then the meeting moves to it."
              onCreateNew={(query) => {
                setTyped(query);
                setClientQuery(query);
                setNewClient(null);
                setNewKind(recordingType === "internal_meeting" ? "internal" : "client");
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
              <RadioGroup
                value={newKind}
                onValueChange={(v) => {
                  setNewKind(v as MatterKind);
                  if (isClientMatterKind(v)) setNewExternal(false);
                }}
                className="flex flex-col gap-2 sm:flex-row sm:gap-4"
              >
                {(Object.entries(MATTER_KIND_LABELS) as [MatterKind, string][]).map(([value, label]) => (
                  <div key={value} className="flex items-center gap-2">
                    <RadioGroupItem value={value} id={`move-matter-kind-${value}`} data-testid={`radio-move-matter-kind-${value}`} />
                    <Label htmlFor={`move-matter-kind-${value}`} className="cursor-pointer font-normal">{label}</Label>
                  </div>
                ))}
              </RadioGroup>
              <div className="space-y-1.5">
                <Label htmlFor="move-new-client">{newIsClient ? "Client" : "Link a contact (optional)"}</Label>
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
                  placeholder={newIsClient ? "Search existing clients or type a new name" : "Search or add a person to find this meeting again later"}
                  data-testid="input-move-new-client"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="move-new-title">{newIsClient ? "Matter title" : "Meeting title"}</Label>
                <Input
                  id="move-new-title"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder={newIsClient ? "e.g. Purchase of 12 High Street" : "e.g. Partners meeting, Q3 planning"}
                  data-testid="input-move-new-title"
                />
              </div>
              {newIsClient ? (<>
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
              </>) : (
                <div className="flex items-start gap-2">
                  <Checkbox
                    id="move-new-external"
                    checked={newExternal}
                    onCheckedChange={(checked) => setNewExternal(checked === true)}
                    data-testid="checkbox-move-new-external"
                  />
                  <Label htmlFor="move-new-external" className="cursor-pointer font-normal text-sm leading-snug">
                    External attendees present (outside the firm)
                  </Label>
                </div>
              )}
            </div>
          )}
          {typeMismatch && (
            <p className="text-xs text-destructive" data-testid="text-move-type-mismatch">{typeMismatch}</p>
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
