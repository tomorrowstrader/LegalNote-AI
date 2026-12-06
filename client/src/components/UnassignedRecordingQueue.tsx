import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { CalendarCheck, CheckCircle2, Loader2, PlusCircle, Trash2, Video } from "lucide-react";
import type { Case, Client, PracticeArea } from "@shared/schema";
import { PRACTICE_AREAS, PRACTICE_AREA_LABELS } from "@shared/schema";
import { isClientMatterKind, MATTER_KIND_LABELS, type MatterKind } from "@shared/matterKinds";
import {
  defaultRecordingTypeForMatterKind,
  recordingTypesForMatterKind,
} from "@shared/recordingTypes";
import {
  formatRecordingClock,
  matterChoiceLabel,
  platformLabel,
  recordingListenHints,
  sameCallCount,
  type AssignableRecording,
} from "@shared/assignableRecording";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { flushLiveBotNotesOnAssign } from "@/lib/meetingNotesDraft";
import { ImportAudioScrubber } from "@/components/ImportAudioScrubber";
import ClientNameAutocomplete from "@/components/ClientNameAutocomplete";

const RECORDING_TYPE_LABELS: Record<string, string> = {
  full_meeting: "Client Meeting",
  telephone_call: "Telephone Call",
  file_note: "File Note",
  court_hearing: "Court Hearing",
  police_station: "Police Station",
  internal_meeting: "Internal Meeting",
};

interface UnassignedRecordingQueueProps {
  recordings: AssignableRecording[];
  initialId?: string | null;
  onNotNow: () => void;
  onFinished?: () => void;
}

export function UnassignedRecordingQueue({
  recordings,
  initialId,
  onNotNow,
  onFinished,
}: UnassignedRecordingQueueProps) {
  const { toast } = useToast();
  const finishedRef = useRef(false);
  const [doneIds, setDoneIds] = useState<Set<string>>(() => new Set());
  const [cursorId, setCursorId] = useState<string | null>(initialId ?? recordings[0]?.id ?? null);
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [caseId, setCaseId] = useState("");
  const [recordingType, setRecordingType] = useState("full_meeting");
  const [newTitle, setNewTitle] = useState("");
  const [newMatterKind, setNewMatterKind] = useState<MatterKind>("client");
  const [newHasExternalAttendees, setNewHasExternalAttendees] = useState(false);
  const [newClientObj, setNewClientObj] = useState<Client | null>(null);
  const [newPracticeArea, setNewPracticeArea] = useState<PracticeArea | "">("");
  const [existingPracticeArea, setExistingPracticeArea] = useState<PracticeArea | "">("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteReason, setDeleteReason] = useState("");
  // Shown at the top after a recording is filed or deleted, so the move to the next one is obvious.
  const [notice, setNotice] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const firstShownRef = useRef<string | null>(null);

  const { data: cases = [] } = useQuery<Case[]>({
    queryKey: ["/api/cases"],
  });

  const visible = useMemo(
    () => recordings.filter((recording) => !doneIds.has(recording.id)),
    [recordings, doneIds],
  );

  const index = Math.max(0, visible.findIndex((recording) => recording.id === cursorId));
  const current = visible[index] ?? visible[0];
  // Progress counts every recording in this run, so it never resets after a delete.
  const total = recordings.length;
  const handled = recordings.filter((recording) => doneIds.has(recording.id)).length;
  const position = Math.min(total, handled + index + 1);
  const remainingAfterThis = Math.max(0, visible.length - 1);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // When the next recording opens, bring the top of the modal back into view.
  useEffect(() => {
    if (!current) return;
    if (firstShownRef.current === null) {
      firstShownRef.current = current.id;
      return;
    }
    const scroller = rootRef.current?.closest('[role="dialog"]') as HTMLElement | null;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    scroller?.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
  }, [current?.id]);

  useEffect(() => {
    if (visible.length === 0 && recordings.length > 0 && !finishedRef.current) {
      finishedRef.current = true;
      onFinished?.();
    }
  }, [visible.length, recordings.length, onFinished]);

  useEffect(() => {
    if (!initialId) return;
    if (recordings.some((recording) => recording.id === initialId && !doneIds.has(initialId))) {
      setCursorId(initialId);
    }
    // Only jump when the caller opens a specific recording.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialId]);

  useEffect(() => {
    if (!current) return;
    setConfirmDelete(false);
    setDeleteReason("");
    setMode("existing");
    setNewTitle("");
    setNewMatterKind("client");
    setNewHasExternalAttendees(false);
    setNewClientObj(null);
    setNewPracticeArea("");
    setExistingPracticeArea("");
    setCaseId(current.suggestedMatter?.caseId ?? "");
    setRecordingType("full_meeting");
  }, [current?.id]);

  useEffect(() => {
    if (!caseId) return;
    const matter = cases.find((item) => item.id === caseId);
    if (!matter) return;
    setRecordingType((prev) => {
      const allowed = recordingTypesForMatterKind(matter.matterKind);
      if (allowed.includes(prev)) return prev;
      return defaultRecordingTypeForMatterKind(matter.matterKind);
    });
  }, [caseId, cases, current?.id]);

  const recentMatters = useMemo(
    () =>
      [...cases]
        .filter((item) => !item.archived)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .slice(0, 5),
    [cases],
  );

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["/api/recall/imports/unassigned"] });
    queryClient.invalidateQueries({ queryKey: ["/api/recall/imports/incomplete"] });
    queryClient.invalidateQueries({ queryKey: ["/api/cases"] });
  };

  const assignMutation = useMutation({
    mutationFn: async (payload: {
      importId: string;
      caseId?: string;
      recordingType: string;
      createCase?: boolean;
      caseData?: {
        title: string;
        matterKind?: MatterKind;
        clientId?: string;
        clientName?: string;
        practiceArea?: string;
        hasExternalAttendees?: boolean;
      };
      practiceArea?: string;
    }) =>
      apiRequest<{ success: boolean; caseId: string; importId: string }>(
        "POST",
        `/api/recall/import/${payload.importId}/assign`,
        {
          caseId: payload.caseId,
          recordingType: payload.recordingType,
          createCase: payload.createCase,
          caseData: payload.caseData,
          practiceArea: payload.practiceArea,
        },
      ),
    onSuccess: async (data, variables) => {
      if (data?.caseId && data?.importId) {
        try {
          await flushLiveBotNotesOnAssign(data.importId, data.caseId, variables.caseData?.title);
        } catch {
          // Draft stays on this device if the flush fails.
        }
      }
      invalidate();
      setDoneIds((prev) => new Set(prev).add(variables.importId));
      const left = remainingAfterThis;
      if (left > 0) setNotice(`Filed. LegalNote is producing the attendance note. ${left} more to check.`);
      toast({
        title: "Recording assigned",
        description:
          left > 0
            ? `LegalNote is producing the attendance note. ${left} more ${left === 1 ? "recording" : "recordings"} to check.`
            : "LegalNote is producing the attendance note.",
        duration: 4000,
      });
    },
    onError: (err: Error) => {
      toast({
        title: "Assignment failed",
        description: err?.message || "Could not assign the recording. Please try again.",
        variant: "destructive",
        duration: 4000,
      });
    },
  });

  const discardMutation = useMutation({
    mutationFn: async (payload: { importId: string; reason: string }) =>
      apiRequest("POST", `/api/recall/import/${payload.importId}/discard`, { reason: payload.reason }),
    onSuccess: (_data, payload) => {
      invalidate();
      setDoneIds((prev) => new Set(prev).add(payload.importId));
      setConfirmDelete(false);
      setDeleteReason("");
      const left = remainingAfterThis;
      if (left > 0) setNotice(`Deleted. ${left} more to check.`);
      toast({
        title: "Recording deleted",
        description:
          left > 0
            ? `The stored audio has been permanently deleted. ${left} more ${left === 1 ? "recording" : "recordings"} to check.`
            : total > 1
              ? "The stored audio has been permanently deleted. All recordings are checked."
              : "The stored audio has been permanently deleted.",
        duration: 4000,
      });
    },
    onError: () => {
      toast({
        title: "Could not delete",
        description: "The recording is still saved. Please try again.",
        variant: "destructive",
        duration: 4000,
      });
    },
  });

  if (!current) return null;

  const when = current.meetingStartTime || current.createdAt;
  const durationLabel = formatRecordingClock(current.durationSeconds);
  const title = current.meetingTitle?.trim() || `${platformLabel(current.meetingPlatform)} call`;
  const hints = recordingListenHints(current);
  const reconnects = sameCallCount(current, recordings);
  if (reconnects > 1) {
    hints.push("This call was recorded more than once - usually a reconnect. Keep the one with the conversation and delete the others.");
  }
  const selectedCase = cases.find((item) => item.id === caseId);
  const activeMatterKind: MatterKind = mode === "new" ? newMatterKind : (selectedCase?.matterKind as MatterKind | undefined) ?? "client";
  const isNewMatterClient = isClientMatterKind(newMatterKind);
  const typeOptions = recordingTypesForMatterKind(activeMatterKind);
  const suggestedLabel = current.suggestedMatter
    ? matterChoiceLabel(current.suggestedMatter.title, current.suggestedMatter.clientName)
    : null;
  const assignLabel = mode === "new"
    ? isNewMatterClient
      ? "Create matter & process"
      : "Log meeting & process"
    : suggestedLabel && caseId === current.suggestedMatter?.caseId
      ? `Assign to ${suggestedLabel}`
      : selectedCase
        ? `Assign to ${matterChoiceLabel(selectedCase.title, selectedCase.clientName)}`
        : "Assign & process";
  const selectedNeedsPracticeArea = !!selectedCase
    && isClientMatterKind(selectedCase.matterKind)
    && !selectedCase.practiceArea;
  const canAssign = mode === "existing"
    ? !!caseId && (!selectedNeedsPracticeArea || !!existingPracticeArea)
    : !!newTitle.trim() && (!isNewMatterClient || (!!newClientObj && !!newPracticeArea));
  const deleteReasonReady = deleteReason.trim().length >= 3;
  const busy = assignMutation.isPending || discardMutation.isPending;

  const assign = () => {
    if (!canAssign || busy) return;
    if (mode === "existing") {
      assignMutation.mutate({
        importId: current.id,
        caseId,
        recordingType,
        practiceArea: selectedNeedsPracticeArea ? existingPracticeArea : undefined,
      });
      return;
    }
    assignMutation.mutate({
      importId: current.id,
      recordingType,
      createCase: true,
      caseData: isNewMatterClient
        ? {
            title: newTitle.trim(),
            matterKind: newMatterKind,
            clientId: newClientObj?.id,
            clientName: newClientObj?.name ?? "",
            practiceArea: newPracticeArea,
          }
        : {
            title: newTitle.trim(),
            matterKind: newMatterKind,
            clientId: newClientObj?.id,
            hasExternalAttendees: newHasExternalAttendees,
          },
    });
  };

  return (
    <div ref={rootRef} className="space-y-4" data-testid="unassigned-recording-queue">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2 pr-6">
          <Video className="h-5 w-5" />
          Check this recording
        </DialogTitle>
        <DialogDescription>
          Listen through it, then file it on a matter or delete it. Empty joins and reconnects are usually silence.
        </DialogDescription>
      </DialogHeader>

      {total > 1 && (
        <div className="space-y-2" data-testid="recording-queue-progress">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-[#8A6A3B] dark:text-[#E6C987]" aria-live="polite">
              Recording {position} of {total}
            </p>
            <p className="text-xs text-muted-foreground">
              {visible.length === 1 ? "Last one" : `${visible.length} left to check`}
            </p>
          </div>
          <div className="flex gap-1.5" aria-hidden="true">
            {recordings.map((recording) => {
              const isDone = doneIds.has(recording.id);
              const isCurrent = recording.id === current.id;
              return (
                <span
                  key={recording.id}
                  className={`h-1.5 flex-1 rounded-full transition-colors duration-300 ${
                    isCurrent ? "bg-[#B08A45]" : isDone ? "bg-[#B08A45]/45" : "bg-[#B08A45]/15"
                  }`}
                />
              );
            })}
          </div>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-md border border-[#B08A45]/30 bg-[#B08A45]/10 px-3 py-2 text-sm text-foreground animate-in fade-in slide-in-from-top-1 duration-300"
          data-testid="recording-queue-notice"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#8A6A3B]" />
          <span>{notice} Here is the next one.</span>
        </div>
      )}

      <div key={current.id} className="space-y-4 animate-in fade-in slide-in-from-right-4 duration-300">

      <div className="space-y-1">
        <p className="text-sm font-medium">{title}</p>
        <p className="text-xs text-muted-foreground">
          {when ? format(new Date(when), "d MMM yyyy, HH:mm") : "Time unknown"}
          {durationLabel ? ` · ${durationLabel}` : ""}
          {" · "}
          {platformLabel(current.meetingPlatform)}
        </p>
        {current.participantNames.length > 0 ? (
          <p className="text-xs text-muted-foreground">On the call: {current.participantNames.join(", ")}</p>
        ) : current.participantCount > 0 ? (
          <p className="text-xs text-muted-foreground">
            {current.participantCount} {current.participantCount === 1 ? "person" : "people"} detected
          </p>
        ) : null}
      </div>

      {hints.length > 0 && (
        <ul className="space-y-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2">
          {hints.map((hint) => (
            <li key={hint} className="text-xs text-amber-800 dark:text-amber-200">{hint}</li>
          ))}
        </ul>
      )}

      <div className="space-y-1.5">
        <p className="text-xs font-medium text-foreground">Listen</p>
        {current.hasAudio ? (
          <ImportAudioScrubber
            key={current.id}
            importId={current.id}
            knownDurationSeconds={current.durationSeconds}
          />
        ) : (
          <p className="text-xs text-muted-foreground">
            No audio was stored for this attempt. If the other person never joined, delete it.
          </p>
        )}
      </div>

      {current.suggestedMatter && (
        <button
          type="button"
          className={`flex w-full items-start gap-2 rounded-md border px-3 py-2 text-left ${
            caseId === current.suggestedMatter.caseId && mode === "existing"
              ? "border-primary bg-primary/5"
              : "border-border"
          }`}
          onClick={() => {
            setMode("existing");
            setCaseId(current.suggestedMatter!.caseId);
          }}
          data-testid="button-suggested-matter"
        >
          <CalendarCheck className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            <span className="block text-sm font-medium">{suggestedLabel}</span>
            <span className="block text-xs text-muted-foreground">Matched from your calendar. Change it below if this attempt belongs elsewhere.</span>
          </span>
        </button>
      )}

      {recentMatters.length > 0 && (
        <div className="space-y-1.5">
          <Label htmlFor="queue-recent-matter">Recent matters</Label>
          <Select
            value={mode === "existing" && recentMatters.some((matter) => matter.id === caseId) ? caseId : undefined}
            onValueChange={(id) => {
              setMode("existing");
              setCaseId(id);
            }}
          >
            <SelectTrigger id="queue-recent-matter" data-testid="select-recent-matter">
              <SelectValue placeholder="Choose a recent matter" />
            </SelectTrigger>
            <SelectContent>
              {recentMatters.map((matter) => (
                <SelectItem key={matter.id} value={matter.id} className="whitespace-normal" data-testid={`option-recent-matter-${matter.id}`}>
                  {matterChoiceLabel(matter.title, matter.clientName)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      <div className="flex rounded-md border overflow-hidden">
        <button
          type="button"
          className={`flex-1 px-3 py-2 text-xs font-medium ${mode === "existing" ? "bg-accent text-accent-foreground" : "text-muted-foreground"}`}
          onClick={() => setMode("existing")}
          data-testid="button-assign-mode-existing"
        >
          Existing matter
        </button>
        <button
          type="button"
          className={`flex-1 px-3 py-2 text-xs font-medium flex items-center justify-center gap-1.5 ${mode === "new" ? "bg-accent text-accent-foreground" : "text-muted-foreground"}`}
          onClick={() => setMode("new")}
          data-testid="button-assign-mode-new"
        >
          <PlusCircle className="h-3.5 w-3.5" />
          New matter
        </button>
      </div>

      {mode === "existing" ? (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="queue-assign-case">Matter</Label>
            <Select value={caseId || undefined} onValueChange={setCaseId}>
              <SelectTrigger id="queue-assign-case" data-testid="select-assign-case">
                <SelectValue placeholder="Search and select a matter..." />
              </SelectTrigger>
              <SelectContent>
                {cases.filter((item) => !item.archived).map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {matterChoiceLabel(item.title, item.clientName)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {selectedNeedsPracticeArea && (
            <div className="space-y-1.5">
              <Label htmlFor="queue-existing-area">Practice area</Label>
              <Select value={existingPracticeArea} onValueChange={(value) => setExistingPracticeArea(value as PracticeArea)}>
                <SelectTrigger id="queue-existing-area" data-testid="select-existing-practice-area">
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
        </div>
      ) : (
        <div className="space-y-3">
          <div className="space-y-2">
            <Label>Matter type</Label>
            <RadioGroup
              value={newMatterKind}
              onValueChange={(value) => {
                const next = value as MatterKind;
                setNewMatterKind(next);
                setRecordingType(defaultRecordingTypeForMatterKind(next));
                if (!isClientMatterKind(next)) {
                  setNewPracticeArea("");
                } else {
                  setNewHasExternalAttendees(false);
                }
              }}
              className="flex flex-col gap-2 sm:flex-row sm:gap-4"
            >
              {(Object.entries(MATTER_KIND_LABELS) as [MatterKind, string][]).map(([value, label]) => (
                <div key={value} className="flex items-center gap-2">
                  <RadioGroupItem value={value} id={`queue-matter-kind-${value}`} data-testid={`radio-matter-kind-${value}`} />
                  <Label htmlFor={`queue-matter-kind-${value}`} className="cursor-pointer font-normal">
                    {label}
                  </Label>
                </div>
              ))}
            </RadioGroup>
            {!isNewMatterClient && (
              <>
                <p className="text-xs text-muted-foreground">
                  No client registry entry, conflict check, or client letter - minutes and action points only.
                </p>
                <div className="flex items-start gap-2 pt-1">
                  <Checkbox
                    id="queue-external-attendees"
                    checked={newHasExternalAttendees}
                    onCheckedChange={(checked) => setNewHasExternalAttendees(checked === true)}
                    data-testid="checkbox-external-attendees"
                  />
                  <Label htmlFor="queue-external-attendees" className="cursor-pointer font-normal text-sm leading-snug">
                    External attendees present (outside the firm)
                    <span className="block text-xs text-muted-foreground mt-0.5">
                      e.g. chambers, vendors, BD - captures a short participant recording notice
                    </span>
                  </Label>
                </div>
              </>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="queue-new-title">{isNewMatterClient ? "Matter title" : "Meeting title"}</Label>
            <Input
              id="queue-new-title"
              value={newTitle}
              onChange={(event) => setNewTitle(event.target.value)}
              placeholder={isNewMatterClient ? "e.g. Smith v Jones - contract dispute" : "e.g. Partners meeting - Q3 planning"}
              data-testid="input-new-matter-title"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="queue-new-client">
              {isNewMatterClient ? "Client name" : "Link a contact (optional)"}
            </Label>
            <ClientNameAutocomplete
              id="queue-new-client"
              selectedClient={newClientObj}
              onSelect={setNewClientObj}
              onClear={() => setNewClientObj(null)}
              placeholder={
                isNewMatterClient
                  ? "e.g. Jane Smith"
                  : "Search or add a person to find this meeting again later"
              }
              data-testid="input-new-matter-client"
            />
          </div>
          {isNewMatterClient && (
            <div className="space-y-1.5">
              <Label htmlFor="queue-new-area">Practice area</Label>
              <Select value={newPracticeArea} onValueChange={(value) => setNewPracticeArea(value as PracticeArea)}>
                <SelectTrigger id="queue-new-area" data-testid="select-new-practice-area">
                  <SelectValue placeholder="Select practice area..." />
                </SelectTrigger>
                <SelectContent>
                  {PRACTICE_AREAS.map((area) => (
                    <SelectItem key={area} value={area}>{PRACTICE_AREA_LABELS[area]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="queue-recording-type">Session type</Label>
        <Select value={recordingType} onValueChange={setRecordingType}>
          <SelectTrigger id="queue-recording-type" data-testid="select-assign-recording-type">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {typeOptions.map((type) => (
              <SelectItem key={type} value={type}>
                {RECORDING_TYPE_LABELS[type] ?? type}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {confirmDelete ? (
        <div className="space-y-2 rounded-md border border-destructive/30 bg-destructive/5 p-3">
          <p className="text-sm">Delete this recording permanently? The audio cannot be recovered.</p>
          <div className="space-y-1.5">
            <Label htmlFor="queue-delete-reason">Reason</Label>
            <Textarea
              id="queue-delete-reason"
              value={deleteReason}
              onChange={(event) => setDeleteReason(event.target.value)}
              placeholder="For example: empty join, the other person never connected"
              rows={2}
              maxLength={500}
              autoFocus
              data-testid="input-delete-recording-reason"
            />
            <p className="text-xs text-muted-foreground">
              This is written to the audit log. The recording was never filed on a matter, so the entry is kept against your account rather than a case file.
            </p>
          </div>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={busy || !deleteReasonReady}
              onClick={() => discardMutation.mutate({ importId: current.id, reason: deleteReason.trim() })}
              data-testid="button-confirm-delete-recording"
            >
              {discardMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Delete recording"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setConfirmDelete(false);
                setDeleteReason("");
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-muted-foreground"
            disabled={busy}
            onClick={() => setConfirmDelete(true)}
            data-testid="button-delete-recording"
          >
            <Trash2 className="mr-1.5 h-3.5 w-3.5" />
            Delete recording
          </Button>
          <div className="flex gap-2">
            {visible.length > 1 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => {
                  const next = visible[(index + 1) % visible.length];
                  if (next) setCursorId(next.id);
                }}
                data-testid="button-skip-recording"
              >
                Skip
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              disabled={!canAssign || busy}
              onClick={assign}
              data-testid="button-assign-confirm"
            >
              {assignMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : assignLabel}
            </Button>
          </div>
        </div>
      )}

      </div>

      <Button
        type="button"
        variant="ghost"
        className="w-full text-muted-foreground"
        onClick={onNotNow}
        data-testid="button-assignment-not-now"
      >
        Not now, leave {visible.length === 1 ? "it" : "them"} on the dashboard
      </Button>
    </div>
  );
}
