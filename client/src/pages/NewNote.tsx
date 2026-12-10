import { useState, useEffect, useRef } from "react";
import { toTitleCase } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { ToastAction } from "@/components/ui/toast";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import TextNotesModal from "@/components/TextNotesModal";
import CaseTemplatesModal, { CaseTemplate } from "@/components/CaseTemplatesModal";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { ArrowLeft, Mic, LayoutTemplate, CheckCircle2, Shield, UserPlus, X, FolderPlus, FolderOpen } from "lucide-react";
import { useLocation } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import type { Case, Client, MatterKind } from "@shared/schema";
import { RECORDING_TYPE_LABELS, MATTER_KIND_LABELS, type RecordingType } from "@shared/schema";
import { PRACTICE_AREAS, PRACTICE_AREA_LABELS, type PracticeArea } from "@shared/schema";
import { CAPTURE_CONFLICT_DEFERRAL_NOTE, isClientMatterKind, partyLabelForMatterKind, normalizeMatterKind, requiresParticipantConsent } from "@shared/matterKinds";
import { MeetingCastFields } from "@/components/MeetingCastFields";
import { emptyMeetingCast, meetingCastError, meetingCastIsDefault, type MeetingCast } from "@shared/meetingCast";
import {
  defaultRecordingTypeForMatterKind,
  recordingTypesForMatterKind,
} from "@shared/recordingTypes";
import { useNewNoteRecording, type NewNoteRecordingMeta } from "@/contexts/NewNoteRecordingContext";

interface CaseResponse {
  id: string;
  title: string;
  clientName: string;
  matterReference?: string;
  status: string;
  priority: string;
  sourceType: string;
}

interface NewNoteProps {
  /** Prefill add-session mode when opened from Capture with a matter context. */
  initialCaseId?: string | null;
  /** Use Capture branding instead of legacy "New Note" copy. */
  captureBranding?: boolean;
}

export default function NewNote({ initialCaseId = null, captureBranding = false }: NewNoteProps) {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { user } = useAuth();
  const {
    isActive: sessionActive,
    isRecording,
    countdown,
    startCountdown,
    cancelCountdown,
  } = useNewNoteRecording();
  
  const [caseTitle, setCaseTitle] = useState("");
  const [clientName, setClientName] = useState("");
  const [matterRef, setMatterRef] = useState("");
  const [showTextNotesModal, setShowTextNotesModal] = useState(false);
  const [showTemplatesModal, setShowTemplatesModal] = useState(false);
  const [activeTemplate, setActiveTemplate] = useState<CaseTemplate | null>(null);
  const [pendingTemplate, setPendingTemplate] = useState<CaseTemplate | null>(null);
  const [checklistAcknowledged, setChecklistAcknowledged] = useState(false);
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [clientSearchQuery, setClientSearchQuery] = useState("");
  const [showClientDropdown, setShowClientDropdown] = useState(false);
  const clientSearchRef = useRef<HTMLDivElement>(null);
  const [noteMode, setNoteMode] = useState<"new_matter" | "add_session">(
    initialCaseId ? "add_session" : "new_matter",
  );
  const [selectedCaseId, setSelectedCaseId] = useState<string>(initialCaseId || "");
  const [recordingType, setRecordingType] = useState<RecordingType>("full_meeting");
  const [matterKind, setMatterKind] = useState<MatterKind>("client");
  const [hasExternalAttendees, setHasExternalAttendees] = useState(false);
  const [caseSearchQuery, setCaseSearchQuery] = useState("");
  const [showCaseDropdown, setShowCaseDropdown] = useState(false);
  const caseSearchRef = useRef<HTMLDivElement>(null);
  const [practiceArea, setPracticeArea] = useState<PracticeArea | "">("");
  const [conflictCheckCompleted, setConflictCheckCompleted] = useState(false);
  // Unanswered until the fee earner chooses, so it is never skipped by default.
  const [instructionStatus, setInstructionStatus] = useState<"enquiry" | "instructed" | null>(null);
  const [conflictCheckNote, setConflictCheckNote] = useState("");
  const [costsEstimate, setCostsEstimate] = useState("");
  const [sessionLabel, setSessionLabel] = useState("");
  const [meetingCast, setMeetingCast] = useState<MeetingCast>(emptyMeetingCast());
  // Keep local form disabled while global New Note recording is active
  const recordingLocked = sessionActive;

  useEffect(() => {
    if (!initialCaseId) return;
    setNoteMode("add_session");
    setSelectedCaseId(initialCaseId);
  }, [initialCaseId]);

  const { data: clientSearchResults = [] } = useQuery<Client[]>({
    queryKey: [`/api/clients/search?q=${encodeURIComponent(clientSearchQuery)}`],
    enabled: clientSearchQuery.trim().length >= 2 && !selectedClient,
  });

  const { data: existingCases = [] } = useQuery<Case[]>({
    queryKey: ["/api/cases"],
  });

  const filteredCases = existingCases
    .filter((c) => c.status !== "withdrawn")
    .filter((c) => {
      if (!caseSearchQuery.trim()) return true;
      const q = caseSearchQuery.toLowerCase();
      return (
        c.title.toLowerCase().includes(q) ||
        (c.clientName && c.clientName.toLowerCase().includes(q)) ||
        (c.matterReference && c.matterReference.toLowerCase().includes(q))
      );
    });

  const effectiveMatterKind: MatterKind =
    noteMode === "add_session"
      ? normalizeMatterKind(existingCases.find((c) => c.id === selectedCaseId)?.matterKind)
      : matterKind;
  const isClientMatter = isClientMatterKind(effectiveMatterKind);
  const selectedExistingCase = noteMode === "add_session"
    ? existingCases.find((c) => c.id === selectedCaseId)
    : undefined;
  // Asked for a new client matter, and for a session on a matter still marked
  // as an enquiry. A matter already instructed is remembered and never asked.
  const existingMatterIsEnquiry = noteMode === "add_session"
    && isClientMatter
    && (selectedExistingCase as { instructionStatus?: string } | undefined)?.instructionStatus === "enquiry";
  const askInstruction = (noteMode === "new_matter" && isClientMatter) || existingMatterIsEnquiry;
  useEffect(() => {
    setInstructionStatus(null);
  }, [noteMode, selectedCaseId]);
  const instructionMissing = askInstruction && instructionStatus === null;
  const effectiveHasExternalAttendees = noteMode === "add_session"
    ? !!(selectedExistingCase as { hasExternalAttendees?: boolean } | undefined)?.hasExternalAttendees
    : hasExternalAttendees;
  const needsParticipantConsent = requiresParticipantConsent(
    effectiveMatterKind,
    effectiveHasExternalAttendees,
    recordingType,
  );
  const allowedRecordingTypes = recordingTypesForMatterKind(effectiveMatterKind);

  useEffect(() => {
    if (!allowedRecordingTypes.includes(recordingType)) {
      setRecordingType(defaultRecordingTypeForMatterKind(effectiveMatterKind) as RecordingType);
    }
  }, [allowedRecordingTypes, recordingType, effectiveMatterKind]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (clientSearchRef.current && !clientSearchRef.current.contains(e.target as Node)) {
        setShowClientDropdown(false);
      }
      if (caseSearchRef.current && !caseSearchRef.current.contains(e.target as Node)) {
        setShowCaseDropdown(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleClientSelect = (client: Client) => {
    setSelectedClient(client);
    setClientName(client.name);
    setShowClientDropdown(false);
    setClientSearchQuery("");
  };

  const handleClearClient = () => {
    setSelectedClient(null);
    setClientName("");
    setClientSearchQuery("");
  };

  const handleClientInputChange = (value: string) => {
    setClientSearchQuery(value);
    setClientName(value);
    setSelectedClient(null);
    setShowClientDropdown(value.trim().length >= 2);
  };

  const createClientMutation = useMutation({
    mutationFn: async (name: string) => {
      return await apiRequest<Client>("POST", "/api/clients", { name });
    },
    onSuccess: (client) => {
      queryClient.invalidateQueries({ queryKey: ["/api/clients"] });
      handleClientSelect(client);
      toast({
        title: "Client created",
        description: `${client.name} has been added to your client registry.`,
        duration: 4000,
      });
    },
  });

  const initiateRecording = () => {
    if (noteMode === "new_matter") {
      if (!caseTitle.trim()) {
        toast({
          title: "Missing information",
          description: "Please enter a case title",
          variant: "destructive",
        });
        return;
      }
      if (isClientMatter && !selectedClient) {
        toast({
          title: "Missing information",
          description: "Please select or create a client",
          variant: "destructive",
        });
        return;
      }
      if (isClientMatter && !practiceArea) {
        toast({
          title: "Practice area required",
          description: "Please select a practice area for this matter",
          variant: "destructive",
        });
        return;
      }
    } else {
      if (!selectedCaseId) {
        toast({
          title: "Missing information",
          description: "Please select an existing matter",
          variant: "destructive",
        });
        return;
      }
    }

    if (instructionMissing) {
      toast({
        title: "Has the firm been instructed?",
        description: "Choose Not yet or Yes, instructed, so the note is written the right way.",
        variant: "destructive",
      });
      document.querySelector('[data-testid="instruction-status-field"]')?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }

    const castError = meetingCastError(meetingCast);
    if (castError) {
      toast({
        title: "Who was in this meeting",
        description: castError,
        variant: "destructive",
      });
      return;
    }

    const selectedCase = existingCases.find((c) => c.id === selectedCaseId);
    const partyName = isClientMatter
      ? selectedClient?.name
      : (selectedClient?.name ?? partyLabelForMatterKind(matterKind));
    const meta: NewNoteRecordingMeta = {
      noteMode,
      caseTitle: noteMode === "add_session" ? (selectedCase?.title || "Session") : caseTitle.trim(),
      clientId: selectedClient?.id,
      clientName: noteMode === "add_session" ? selectedCase?.clientName : partyName,
      clientAmlRiskLevel: selectedClient?.amlRiskLevel,
      matterKind: noteMode === "add_session"
        ? (selectedCase?.matterKind as MatterKind | undefined) || "client"
        : matterKind,
      hasExternalAttendees: noteMode === "add_session"
        ? !!(selectedCase as { hasExternalAttendees?: boolean } | undefined)?.hasExternalAttendees
        : !isClientMatter && hasExternalAttendees,
      matterRef: matterRef || undefined,
      practiceArea: isClientMatter ? practiceArea : "",
      conflictCheckCompleted: isClientMatter ? conflictCheckCompleted : false,
      conflictCheckNote: isClientMatter
        ? (conflictCheckCompleted ? undefined : (conflictCheckNote.trim() || CAPTURE_CONFLICT_DEFERRAL_NOTE))
        : undefined,
      costsEstimate: isClientMatter ? (costsEstimate || undefined) : undefined,
      instructionStatus: isClientMatter ? (instructionStatus ?? "enquiry") : "instructed",
      instructionsTaken: existingMatterIsEnquiry ? instructionStatus === "instructed" : undefined,
      templateId: activeTemplate?.id || undefined,
      selectedCaseId: noteMode === "add_session" ? selectedCaseId : undefined,
      recordingType,
      sessionLabel: sessionLabel || undefined,
      meetingCast: meetingCastIsDefault(meetingCast) ? undefined : meetingCast,
      displayTitle:
        noteMode === "add_session"
          ? selectedCase?.title || "Existing matter"
          : caseTitle.trim() || "New Note",
      displaySubtitle:
        noteMode === "add_session"
          ? selectedCase?.clientName || "Adding session"
          : selectedClient?.name
            ? `Recording for ${selectedClient.name}`
            : isClientMatter
              ? "New matter recording"
              : MATTER_KIND_LABELS[matterKind],
    };

    startCountdown(meta);
  };

  const handleOpenMatter = async () => {
    if (isClientMatter && !selectedClient) {
      toast({
        title: "Client required",
        description: "Please select or create a client",
        variant: "destructive",
      });
      return;
    }
    if (!caseTitle.trim()) {
      toast({
        title: "Case title required",
        description: "Please enter a case title",
        variant: "destructive",
      });
      return;
    }
    if (isClientMatter && !practiceArea) {
      toast({
        title: "Practice area required",
        description: "Please select a practice area for this matter",
        variant: "destructive",
      });
      return;
    }
    if (instructionMissing) {
      toast({
        title: "Has the firm been instructed?",
        description: "Choose Not yet or Yes, instructed, so the note is written the right way.",
        variant: "destructive",
      });
      return;
    }
    try {
      const caseResult = await apiRequest<CaseResponse>("POST", "/api/cases", {
        title: caseTitle,
        matterKind,
        hasExternalAttendees: !isClientMatter && hasExternalAttendees,
        clientName: isClientMatter
          ? selectedClient!.name
          : (selectedClient?.name ?? partyLabelForMatterKind(matterKind)),
        clientId: selectedClient?.id,
        matterReference: matterRef || undefined,
        sourceType: "text",
        status: "pending",
        priority: "normal",
        templateId: activeTemplate?.id || undefined,
        practiceArea: isClientMatter ? (practiceArea || undefined) : undefined,
        conflictCheckCompleted: isClientMatter ? conflictCheckCompleted : false,
        conflictCheckNote: isClientMatter
          ? (conflictCheckCompleted ? undefined : (conflictCheckNote.trim() || CAPTURE_CONFLICT_DEFERRAL_NOTE))
          : undefined,
        costsEstimate: isClientMatter ? (costsEstimate || undefined) : undefined,
        instructionStatus: isClientMatter ? (instructionStatus ?? "enquiry") : "instructed",
      });

      queryClient.invalidateQueries({
        predicate: (query) => {
          const key = query.queryKey[0] as string;
          return key?.startsWith("/api/cases");
        },
      });

      toast({
        title: "Matter opened",
        description: "The matter has been created. You can now join with LegalNote or add recordings later.",
        duration: 5000,
      });

      setLocation(`/case/${caseResult.id}`);
    } catch (error: any) {
      toast({
        title: "Error creating matter",
        description: error.message || "Something went wrong",
        variant: "destructive",
        duration: 8000,
      });
    }
  };

  const saveTextNotes = async (data: { caseTitle: string; clientName: string; matterRef: string; notes: string }) => {
    console.log('Saving text-based case:', { contentLength: data.notes?.length ?? 0 });
    
    if (!user?.id) {
      toast({
        title: "Authentication required",
        description: "Please log in to create a case",
        variant: "destructive",
      });
      return;
    }

    let clientForCase = selectedClient;
    if (noteMode === "new_matter" && isClientMatter) {
      if (!clientForCase && data.clientName.trim()) {
        try {
          clientForCase = await apiRequest<Client>("POST", "/api/clients", { name: data.clientName.trim() });
          queryClient.invalidateQueries({ queryKey: ["/api/clients"] });
        } catch (err: any) {
          toast({
            title: "Failed to create client",
            description: err.message || "Could not create client record",
            variant: "destructive",
          });
          return;
        }
      }

      if (!clientForCase) {
        toast({
          title: "Client required",
          description: "Please enter a client name",
          variant: "destructive",
        });
        return;
      }
    }

    if (noteMode === "add_session" && !selectedCaseId) {
      toast({
        title: "Matter required",
        description: "Please select an existing matter to add a session",
        variant: "destructive",
      });
      return;
    }

    if (isClientMatter && !practiceArea) {
      toast({
        title: "Practice area required",
        description: "Please select a practice area for this matter",
        variant: "destructive",
      });
      return;
    }
    if (instructionMissing) {
      toast({
        title: "Has the firm been instructed?",
        description: "Choose Not yet or Yes, instructed, so the note is written the right way.",
        variant: "destructive",
      });
      return;
    }

    const createTextCase = async () => {
      let targetCaseId: string;

      if (noteMode === "add_session" && selectedCaseId) {
        targetCaseId = selectedCaseId;
      } else {
        const caseResult = await apiRequest<CaseResponse>("POST", "/api/cases", {
          title: data.caseTitle,
          matterKind,
          clientName: isClientMatter
            ? clientForCase!.name
            : (clientForCase?.name ?? partyLabelForMatterKind(matterKind)),
          clientId: clientForCase?.id,
          matterReference: data.matterRef || undefined,
          sourceType: "text",
          status: "pending",
          priority: "normal",
          notes: data.notes,
          templateId: activeTemplate?.id || undefined,
          practiceArea: isClientMatter ? (practiceArea || undefined) : undefined,
          conflictCheckCompleted: isClientMatter ? conflictCheckCompleted : false,
          conflictCheckNote: isClientMatter
            ? (conflictCheckCompleted ? undefined : (conflictCheckNote.trim() || CAPTURE_CONFLICT_DEFERRAL_NOTE))
            : undefined,
          costsEstimate: isClientMatter ? (costsEstimate || undefined) : undefined,
          instructionStatus: isClientMatter ? (instructionStatus ?? "enquiry") : "instructed",
        });
        targetCaseId = caseResult.id;
      }

      await apiRequest("POST", `/api/cases/${targetCaseId}/sessions`, {
        recordingType,
        sessionTitle: sessionLabel.trim() || undefined,
        instructionsTaken: existingMatterIsEnquiry ? instructionStatus === "instructed" : undefined,
      });

      queryClient.invalidateQueries({ 
        predicate: (query) => {
          const key = query.queryKey[0] as string;
          return key?.startsWith("/api/cases");
        }
      });

      toast({
        title: noteMode === "add_session" ? "Session added successfully" : "Case created successfully",
        description: noteMode === "add_session" ? "A new session has been added." : "Your text-based case has been saved.",
        duration: 6000,
        action: (
          <ToastAction 
            altText="View case" 
            onClick={() => setLocation(`/case/${targetCaseId}`)}
            data-testid="button-toast-view-case"
          >
            View Case
          </ToastAction>
        ),
      });

      setShowTextNotesModal(false);
      setLocation(`/case/${targetCaseId}`);
    };

    createTextCase().catch((error: any) => {
      toast({
        title: "Error creating case",
        description: error.message || "Something went wrong",
        variant: "destructive",
        duration: 8000,
      });
    });
  };

  const handleTemplateSelect = (template: CaseTemplate) => {
    setShowTemplatesModal(false);
    if (template.preMeetingChecklist && template.preMeetingChecklist.length > 0) {
      setPendingTemplate(template);
      setChecklistAcknowledged(false);
    } else {
      applyTemplate(template);
    }
  };

  const applyTemplate = (template: CaseTemplate) => {
    setActiveTemplate(template);
    setChecklistAcknowledged(true);
    setPendingTemplate(null);
    if (!caseTitle.trim()) {
      setCaseTitle(template.name);
    }
  };

  return (
    <div className={captureBranding ? undefined : "min-h-screen bg-background"}>
      <div className={`max-w-4xl mx-auto px-6 lg:px-8 ${captureBranding ? "pb-8" : "py-8"}`}>
        {!captureBranding && (
          <Button
            variant="ghost"
            onClick={() => setLocation('/')}
            className="mb-6 gap-2"
            data-testid="button-back"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Dashboard
          </Button>
        )}

        <div className="space-y-6">
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div>
              <h1 className="text-3xl font-semibold text-foreground">
                {captureBranding ? "Record in person" : "Create New Note"}
              </h1>
              <p className="text-sm text-muted-foreground mt-1">
                {captureBranding
                  ? "Prepare matter or session details, then start recording. Consent is captured first."
                  : "Record the meeting. Consent is captured first, then Meeting to Matter produces the note."}
              </p>
            </div>
            <Button
              variant="outline"
              onClick={() => setShowTemplatesModal(true)}
              disabled={recordingLocked}
              className="gap-2 shrink-0"
              data-testid="button-use-template"
            >
              <LayoutTemplate className="w-4 h-4" />
              Use Template
            </Button>
          </div>

          {activeTemplate && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 px-3 py-2 rounded-md bg-accent/10 border border-accent/30">
                <LayoutTemplate className="w-4 h-4 text-accent shrink-0" />
                <span className="text-sm text-foreground font-medium">Template: {activeTemplate.name}</span>
                <Badge variant="secondary" className="text-xs">{activeTemplate.practiceArea}</Badge>
                <Button
                  variant="ghost"
                  size="sm"
                  className="ml-auto h-6 text-xs text-muted-foreground"
                  onClick={() => { setActiveTemplate(null); setChecklistAcknowledged(false); }}
                >
                  Remove
                </Button>
              </div>

              {checklistAcknowledged && activeTemplate.preMeetingChecklist && activeTemplate.preMeetingChecklist.length > 0 && (
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-green-600" />
                      Pre-Meeting Checklist: Reviewed
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-xs text-muted-foreground mb-3">
                      Cover these points during the meeting:
                    </p>
                    <ul className="space-y-2">
                      {activeTemplate.preMeetingChecklist.map((item, index) => (
                        <li key={index} className="text-xs text-muted-foreground flex items-start gap-2">
                          <span className="text-accent/60 font-medium shrink-0">{index + 1}.</span>
                          {item}
                        </li>
                      ))}
                    </ul>
                  </CardContent>
                </Card>
              )}
            </div>
          )}

          <Card>
            <CardHeader>
              <CardTitle>What are you recording?</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <RadioGroup
                value={noteMode}
                onValueChange={(v) => setNoteMode(v as "new_matter" | "add_session")}
                className="flex flex-col gap-3 sm:flex-row sm:gap-6"
                disabled={recordingLocked}
              >
                <div className="flex items-center gap-2">
                  <RadioGroupItem value="new_matter" id="mode-new" data-testid="radio-new-matter" />
                  <Label htmlFor="mode-new" className="flex items-center gap-1.5 cursor-pointer">
                    <FolderPlus className="w-4 h-4" />
                    New matter
                  </Label>
                </div>
                <div className="flex items-center gap-2">
                  <RadioGroupItem value="add_session" id="mode-add" data-testid="radio-add-session" />
                  <Label htmlFor="mode-add" className="flex items-center gap-1.5 cursor-pointer">
                    <FolderOpen className="w-4 h-4" />
                    Add to an existing matter
                  </Label>
                </div>
              </RadioGroup>

              <div className="space-y-2">
                <Label id="recording-type-label">Type of meeting</Label>
                <div
                  className="flex flex-wrap gap-2"
                  role="radiogroup"
                  aria-labelledby="recording-type-label"
                  data-testid="select-recording-type"
                >
                  {(Object.entries(RECORDING_TYPE_LABELS) as [RecordingType, string][])
                    .filter(([value]) => allowedRecordingTypes.includes(value))
                    .map(([value, label]) => {
                      const selected = recordingType === value;
                      return (
                        <button
                          key={value}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          disabled={recordingLocked}
                          onClick={() => setRecordingType(value)}
                          className={`rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition ${
                            selected
                              ? "border-[#2E221B] bg-[#2E221B] text-[#F6EBDD] dark:border-[#D9B870] dark:bg-[#D9B870] dark:text-[#2E221B]"
                              : "border-[var(--ln-hair-soft)] bg-[rgba(255,253,248,.7)] text-[var(--ln-text)] hover:border-[rgba(176,138,69,.55)] dark:bg-white/5"
                          }`}
                          data-testid={`option-recording-type-${value}`}
                        >
                          {label}
                        </button>
                      );
                    })}
                </div>
              </div>
              {askInstruction && (
                <fieldset
                  className={`rounded-[18px] border p-4 transition-colors ${
                    instructionMissing
                      ? "border-[rgba(176,138,69,.55)] bg-[rgba(176,138,69,.07)]"
                      : "border-[var(--ln-hair-soft)] bg-transparent"
                  }`}
                  data-testid="instruction-status-field"
                  disabled={recordingLocked}
                >
                  <legend className="sr-only">Has the firm been instructed?</legend>
                  <p className="ln-display text-[19px] leading-snug text-foreground">
                    {existingMatterIsEnquiry ? "Has the firm been instructed since?" : "Has the firm been instructed?"}
                  </p>
                  <p className="mt-1 text-[13px] text-[var(--ln-text)]">
                    {existingMatterIsEnquiry
                      ? "This matter is still an enquiry. Once you say yes, LegalNote remembers it for this matter."
                      : "This decides how the note is written. LegalNote remembers the answer for this matter."}
                  </p>
                  <div className="mt-3 grid gap-2.5 sm:grid-cols-2" role="radiogroup" aria-label="Has the firm been instructed?">
                    {([
                      {
                        value: "enquiry" as const,
                        title: "Not yet",
                        body: "An enquiry or initial call. The note calls them the prospective client, any advice is recorded as preliminary, and no client letter is produced.",
                        testId: "radio-instruction-enquiry",
                      },
                      {
                        value: "instructed" as const,
                        title: "Yes, instructed",
                        body: "The note and the client care letter are produced in the usual way.",
                        testId: "radio-instruction-instructed",
                      },
                    ]).map((opt) => {
                      const selected = instructionStatus === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          onClick={() => setInstructionStatus(opt.value)}
                          disabled={recordingLocked}
                          className={`flex flex-col gap-1 rounded-[14px] border p-3.5 text-left transition ${
                            selected
                              ? "border-[#B08A45] bg-[#FFFDF8] shadow-[0_0_0_3px_rgba(176,138,69,.18)] dark:bg-white/10"
                              : "border-[var(--ln-hair-soft)] bg-[rgba(255,253,248,.6)] hover:border-[rgba(176,138,69,.5)] dark:bg-white/5"
                          }`}
                          data-testid={opt.testId}
                        >
                          <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                            <span
                              className={`grid h-4 w-4 place-items-center rounded-full border ${
                                selected ? "border-[#B08A45] bg-[#B08A45]" : "border-[rgba(122,92,66,.5)]"
                              }`}
                              aria-hidden="true"
                            >
                              {selected && <span className="h-1.5 w-1.5 rounded-full bg-[#FFFDF8]" />}
                            </span>
                            {opt.title}
                          </span>
                          <span className="text-[12.5px] leading-snug text-[var(--ln-text)]">{opt.body}</span>
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              )}
              {noteMode === "add_session" && isClientMatter && selectedExistingCase && !existingMatterIsEnquiry && (
                <p className="text-[13px] text-[var(--ln-text)]" data-testid="instruction-status-remembered">
                  <CheckCircle2 className="mr-1.5 inline h-3.5 w-3.5 text-green-700" aria-hidden="true" />
                  Instructed on this matter. LegalNote remembers this, so there is nothing to answer.
                </p>
              )}
              <MeetingCastFields
                value={meetingCast}
                onChange={setMeetingCast}
                matterClientName={
                  noteMode === "add_session"
                    ? existingCases.find((item) => item.id === selectedCaseId)?.clientName
                    : selectedClient?.name
                }
                disabled={recordingLocked}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{noteMode === "add_session" ? "Select Existing Matter" : "Case Details"}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {noteMode === "add_session" ? (
                <div className="space-y-2">
                  <Label htmlFor="existing-case">Existing Matter <span className="text-accent">*</span></Label>
                  <div ref={caseSearchRef} className="relative">
                    {selectedCaseId ? (
                      <div className="flex items-center gap-2 p-2 border rounded-md bg-muted/30">
                        <span className="text-sm font-medium flex-1 truncate" data-testid="text-selected-case">
                          {(() => {
                            const c = existingCases.find(c => c.id === selectedCaseId);
                            return c ? `${c.title} · ${c.clientName}${c.matterReference ? ` (${c.matterReference})` : ""}` : selectedCaseId;
                          })()}
                        </span>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => { setSelectedCaseId(""); setCaseSearchQuery(""); }}
                          disabled={recordingLocked}
                          data-testid="button-clear-case"
                        >
                          <X className="w-4 h-4" />
                        </Button>
                      </div>
                    ) : (
                      <Input
                        id="existing-case"
                        placeholder="Search existing matters by title, client or reference..."
                        value={caseSearchQuery}
                        onChange={(e) => { setCaseSearchQuery(e.target.value); setShowCaseDropdown(true); }}
                        onFocus={() => setShowCaseDropdown(true)}
                        disabled={recordingLocked}
                        data-testid="input-case-search"
                      />
                    )}
                    {showCaseDropdown && !selectedCaseId && (
                      <div className="absolute z-50 top-full left-0 right-0 mt-1 border rounded-md bg-popover shadow-md max-h-48 overflow-y-auto" data-testid="dropdown-case-search">
                        {filteredCases.length > 0 ? (
                          filteredCases.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              className="w-full text-left px-3 py-2 text-sm hover-elevate flex items-center justify-between gap-2"
                              onClick={() => { setSelectedCaseId(c.id); setShowCaseDropdown(false); setCaseSearchQuery(""); }}
                              data-testid={`option-case-${c.id}`}
                            >
                              <span className="truncate">{c.title} · {c.clientName}{c.matterReference ? ` (${c.matterReference})` : ""}</span>
                              <Badge variant="secondary" className="text-xs shrink-0">{toTitleCase(c.status)}</Badge>
                            </button>
                          ))
                        ) : (
                          <div className="px-3 py-2 text-sm text-muted-foreground">No matching matters</div>
                        )}
                      </div>
                    )}
                  </div>
                  {selectedCaseId && (
                    <p className="text-xs text-muted-foreground">
                      A new session will be added to this matter with the selected recording type.
                    </p>
                  )}
                </div>
              ) : null}

              {/* Session label - shown for both modes */}
              <div className="space-y-2">
                <Label htmlFor="session-label">Session Label <span className="text-muted-foreground text-xs">(optional)</span></Label>
                <Input
                  id="session-label"
                  placeholder="e.g. Bail hearing, Manchester Crown Court"
                  value={sessionLabel}
                  onChange={(e) => setSessionLabel(e.target.value)}
                  disabled={recordingLocked}
                  data-testid="input-session-label"
                />
              </div>

              {noteMode === "new_matter" ? (
                <>
                  <div className="space-y-2">
                    <Label>Matter type</Label>
                    <RadioGroup
                      value={matterKind}
                      onValueChange={(v) => {
                        const next = v as MatterKind;
                        setMatterKind(next);
                        setRecordingType(defaultRecordingTypeForMatterKind(next) as RecordingType);
                        if (!isClientMatterKind(next)) {
                          setPracticeArea("");
                          setConflictCheckCompleted(false);
                          setConflictCheckNote("");
                          setCostsEstimate("");
                        } else {
                          setHasExternalAttendees(false);
                        }
                      }}
                      className="flex flex-col gap-2 sm:flex-row sm:gap-4"
                      disabled={recordingLocked}
                    >
                      {(Object.entries(MATTER_KIND_LABELS) as [MatterKind, string][]).map(([value, label]) => (
                        <div key={value} className="flex items-center gap-2">
                          <RadioGroupItem value={value} id={`matter-kind-${value}`} data-testid={`radio-matter-kind-${value}`} />
                          <Label htmlFor={`matter-kind-${value}`} className="cursor-pointer font-normal">
                            {label}
                          </Label>
                        </div>
                      ))}
                    </RadioGroup>
                    {!isClientMatter && (
                      <>
                        <p className="text-xs text-muted-foreground">
                          No client registry entry, conflict check, or client letter - minutes and action points only.
                        </p>
                        <div className="flex items-start gap-2 pt-1">
                          <Checkbox
                            id="external-attendees"
                            checked={hasExternalAttendees}
                            onCheckedChange={(checked) => setHasExternalAttendees(checked === true)}
                            disabled={recordingLocked}
                            data-testid="checkbox-external-attendees"
                          />
                          <Label htmlFor="external-attendees" className="cursor-pointer font-normal text-sm leading-snug">
                            External attendees present (outside the firm)
                            <span className="block text-xs text-muted-foreground mt-0.5">
                              e.g. chambers, vendors, BD - captures a short participant recording notice
                            </span>
                          </Label>
                        </div>
                      </>
                    )}
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="case-title">
                      {isClientMatter ? "Case Title" : "Meeting title"} <span className="text-accent">*</span>
                    </Label>
                    <Input
                      id="case-title"
                      placeholder={isClientMatter ? "e.g., Estate Planning Consultation" : hasExternalAttendees ? "e.g., Penn Chamber - app introduction" : "e.g., Partners meeting - Q3 planning"}
                      value={caseTitle}
                      onChange={(e) => setCaseTitle(e.target.value)}
                      disabled={recordingLocked}
                      data-testid="input-case-title"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="client-name">
                      {isClientMatter ? <>Client Name <span className="text-accent">*</span></> : "Link a contact (optional)"}
                    </Label>
                    <div ref={clientSearchRef} className="relative">
                      {selectedClient ? (
                        <div className="flex items-center gap-2 p-2 border rounded-md bg-muted/30">
                          <span className="text-sm font-medium flex-1 truncate" data-testid="text-selected-client">
                            {selectedClient.name}
                          </span>
                          {selectedClient.amlRiskLevel && (
                            <Badge variant={selectedClient.amlRiskLevel === "high" ? "destructive" : selectedClient.amlRiskLevel === "medium" ? "secondary" : "outline"} className="text-xs shrink-0">
                              <Shield className="w-3 h-3 mr-1" />
                              {selectedClient.amlRiskLevel.toUpperCase()}
                            </Badge>
                          )}
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={handleClearClient}
                            disabled={recordingLocked}
                            data-testid="button-clear-client"
                          >
                            <X className="w-4 h-4" />
                          </Button>
                        </div>
                      ) : (
                        <Input
                          id="client-name"
                          placeholder={isClientMatter ? "Search existing clients or type a new name..." : "Search or add a person to find this meeting again later"}
                          value={clientName}
                          onChange={(e) => handleClientInputChange(e.target.value)}
                          onFocus={() => { if (clientSearchQuery.trim().length >= 2) setShowClientDropdown(true); }}
                          disabled={recordingLocked}
                          data-testid="input-client-name"
                        />
                      )}
                      {showClientDropdown && !selectedClient && (
                        <div className="absolute z-50 top-full left-0 right-0 mt-1 border rounded-md bg-popover shadow-md max-h-48 overflow-y-auto" data-testid="dropdown-client-search">
                          {clientSearchResults.length > 0 ? (
                            clientSearchResults.map((c) => (
                              <button
                                key={c.id}
                                type="button"
                                className="w-full text-left px-3 py-2 text-sm hover-elevate flex items-center justify-between gap-2"
                                onClick={() => handleClientSelect(c)}
                                data-testid={`option-client-${c.id}`}
                              >
                                <span className="truncate">{c.name}</span>
                                {c.amlRiskLevel && (
                                  <Badge variant={c.amlRiskLevel === "high" ? "destructive" : c.amlRiskLevel === "medium" ? "secondary" : "outline"} className="text-xs shrink-0">
                                    {c.amlRiskLevel.toUpperCase()}
                                  </Badge>
                                )}
                              </button>
                            ))
                          ) : (
                            <div className="px-3 py-2 text-sm text-muted-foreground">No matching clients</div>
                          )}
                          {clientName.trim().length >= 2 && (
                            <button
                              type="button"
                              className="w-full text-left px-3 py-2 text-sm hover-elevate flex items-center gap-2 border-t"
                              onClick={() => createClientMutation.mutate(clientName.trim())}
                              disabled={createClientMutation.isPending}
                              data-testid="button-create-client-inline"
                            >
                              <UserPlus className="w-4 h-4" />
                              <span>{createClientMutation.isPending ? "Creating..." : `Create "${clientName.trim()}" as new client`}</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                    {selectedClient?.amlRiskLevel && (
                      <Alert className="mt-2 border-amber-300 bg-amber-50 dark:bg-amber-950/20 dark:border-amber-700" data-testid="alert-client-risk-continuity">
                        <Shield className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                        <AlertDescription className="text-xs text-amber-800 dark:text-amber-200">
                          This client is assessed as <span className="font-semibold">{selectedClient.amlRiskLevel.toUpperCase()} risk</span> on their profile. The matter's AML risk is set separately.{" "}
                          <a
                            href={`/clients/${selectedClient.id}`}
                            className="underline font-medium text-amber-700 dark:text-amber-300"
                            data-testid="link-review-prior-aml"
                          >
                            View client profile
                          </a>
                        </AlertDescription>
                      </Alert>
                    )}
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="matter-ref">Matter Reference (Optional)</Label>
                    <Input
                      id="matter-ref"
                      placeholder="e.g., MAT-2025-001"
                      value={matterRef}
                      onChange={(e) => setMatterRef(e.target.value)}
                      disabled={recordingLocked}
                      data-testid="input-matter-ref"
                    />
                  </div>
                  {isClientMatter && (
                  <>
                  <div className="space-y-2">
                    <Label htmlFor="practice-area">Practice Area <span className="text-red-500">*</span></Label>
                    <Select
                      value={practiceArea}
                      onValueChange={(val) => setPracticeArea(val as PracticeArea)}
                      disabled={recordingLocked}
                    >
                      <SelectTrigger id="practice-area" data-testid="select-practice-area">
                        <SelectValue placeholder="Select practice area..." />
                      </SelectTrigger>
                      <SelectContent>
                        {PRACTICE_AREAS.map((pa) => (
                          <SelectItem key={pa} value={pa} data-testid={`option-practice-area-${pa}`}>
                            {PRACTICE_AREA_LABELS[pa]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="costs-estimate">Costs Estimate (Optional)</Label>
                    <Input
                      id="costs-estimate"
                      placeholder="e.g., £1,500 to £3,000 plus VAT and disbursements"
                      value={costsEstimate}
                      onChange={(e) => setCostsEstimate(e.target.value)}
                      disabled={recordingLocked}
                      data-testid="input-costs-estimate"
                    />
                    <p className="text-xs text-muted-foreground">
                      Used in the client care letter.
                    </p>
                  </div>
                  </>
                  )}
                </>
              ) : null}
            </CardContent>
          </Card>

          {noteMode === "new_matter" && isClientMatter && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Shield className="w-5 h-5" />
                Conflict of Interest Check
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-start gap-3">
                <Checkbox
                  id="conflict-check"
                  checked={conflictCheckCompleted}
                  onCheckedChange={(checked) => {
                    setConflictCheckCompleted(checked === true);
                    if (checked) setConflictCheckNote("");
                  }}
                  disabled={recordingLocked}
                  data-testid="checkbox-conflict-check"
                />
                <div className="space-y-1">
                  <Label htmlFor="conflict-check" className="text-sm font-medium cursor-pointer">
                    I confirm that a conflict of interest check has been completed for this matter
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    SRA compliance requires a conflict check before accepting new instructions. This confirmation is recorded in the audit trail.
                  </p>
                </div>
              </div>
              {!conflictCheckCompleted && (
                <div className="space-y-2 pl-7">
                  <Label htmlFor="conflict-note" className="text-xs text-amber-600 dark:text-amber-400">
                    If deferring the conflict check, provide a reason:
                  </Label>
                  <Textarea
                    id="conflict-note"
                    placeholder="e.g., Conflict check to be completed by compliance team before first meeting"
                    value={conflictCheckNote}
                    onChange={(e) => setConflictCheckNote(e.target.value)}
                    disabled={recordingLocked}
                    className="text-sm"
                    data-testid="input-conflict-note"
                  />
                </div>
              )}
            </CardContent>
          </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>
                {isClientMatter || needsParticipantConsent
                  ? "Audio Recording with Consent Capture"
                  : "Audio Recording"}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="p-4 bg-muted rounded-md space-y-3">
                <p className="text-sm text-muted-foreground">
                  {isClientMatter && !needsParticipantConsent
                    ? "The recording will begin with a 3-second countdown in the bottom-right control center. You will then read the consent disclaimer to your client, and they will verbally confirm their consent on the recording. You can navigate away - the recording stays manageable from the control center."
                    : needsParticipantConsent
                      ? "The recording will begin with a 3-second countdown in the bottom-right control center. You will then read a short participant recording notice to attendees and confirm their agreement on the recording."
                      : "The recording will begin with a 3-second countdown in the bottom-right control center. Client consent capture is not required for firm-only non-client meetings. You can navigate away - the recording stays manageable from the control center."}
                </p>
              </div>

              {sessionActive ? (
                <div className="flex flex-col items-center gap-3 p-6 bg-destructive/10 rounded-md border border-destructive/20">
                  <div className="flex items-center gap-2">
                    <div className="w-3 h-3 bg-destructive rounded-full animate-pulse" />
                    <span className="text-sm font-medium">
                      {countdown !== null
                        ? "Starting in the control center…"
                        : isRecording
                          ? "Recording in progress"
                          : "Processing your recording…"}
                    </span>
                  </div>
                  <p className="text-sm text-muted-foreground text-center max-w-md">
                    Use the bottom-right control center to stop, confirm, or monitor progress.
                    It stays available if you leave this page.
                  </p>
                  {countdown !== null && (
                    <Button
                      variant="outline"
                      onClick={cancelCountdown}
                      data-testid="button-cancel-countdown"
                    >
                      Cancel start
                    </Button>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <Button
                    onClick={initiateRecording}
                    className="w-full gap-2"
                    size="lg"
                    data-testid="button-start-recording"
                  >
                    <Mic className="w-5 h-5" />
                    {isClientMatter || needsParticipantConsent
                      ? "Start Recording with Consent Capture"
                      : "Start Recording"}
                  </Button>
                  {noteMode === "new_matter" && (
                    <Button
                      variant="outline"
                      onClick={handleOpenMatter}
                      className="w-full gap-2"
                      size="lg"
                      data-testid="button-open-matter"
                    >
                      <FolderOpen className="w-5 h-5" />
                      Open Matter without Recording
                    </Button>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <TextNotesModal
        open={showTextNotesModal}
        onClose={() => setShowTextNotesModal(false)}
        onSave={saveTextNotes}
      />

      <CaseTemplatesModal
        open={showTemplatesModal}
        onOpenChange={setShowTemplatesModal}
        onSelect={handleTemplateSelect}
      />

      <AlertDialog
        open={!!pendingTemplate}
        onOpenChange={(open) => { if (!open) setPendingTemplate(null); }}
      >
        <AlertDialogContent data-testid="dialog-pre-meeting-checklist">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-accent" />
              Pre-Meeting Checklist
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div>
                <p className="mb-3">
                  Review these points before starting the recording. Ensure you cover each item during the meeting:
                </p>
                <ul className="space-y-2">
                  {pendingTemplate?.preMeetingChecklist?.map((item, index) => (
                    <li key={index} className="text-sm flex items-start gap-2">
                      <span className="text-accent font-medium shrink-0">{index + 1}.</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => setPendingTemplate(null)}
              data-testid="button-checklist-cancel"
            >
              Go Back
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => { if (pendingTemplate) applyTemplate(pendingTemplate); }}
              data-testid="button-checklist-acknowledge"
            >
              I've Reviewed This. Proceed
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
