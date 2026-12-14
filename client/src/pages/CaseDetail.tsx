import { useState, useEffect, useRef, type ReactNode } from "react";
import { HandwrittenNoteEntry, matterInkKey } from "@/components/ink/MatterHandwrittenNotes";
import type { InkPageView } from "@/lib/ink";
import { toTitleCase } from "@/lib/utils";
import {
  ArrowLeft, Calendar, User, Shield, Loader2, RefreshCw, Sparkles,
  FileText, MessageSquarePlus, Plus, MoreVertical, AlertCircle, Menu,
  Share2, Eye, Archive, Video, ListChecks, History, CalendarClock,
  ScrollText, Focus, X, Phone, Lock, ArrowRightLeft, Clock, Send,
  ShieldCheck, ChevronRight, ChevronDown, ChevronUp, CheckCircle2, Mic, FileCheck,
  ChevronsLeft, ChevronsRight, Minimize2,
} from "lucide-react";
import { MoveSessionDialog } from "@/components/MoveSessionDialog";
import { useFocusMode } from "@/contexts/FocusModeContext";
import { MeetingCastFields, meetingCastFromUnknown } from "@/components/MeetingCastFields";
import { RecoveredRecordingMoveCard } from "@/components/RecoveredRecordingMoveCard";
import { meetingCastError, type MeetingCast, emptyMeetingCast } from "@shared/meetingCast";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { processingStartStorageKey } from "@/lib/processingEta";
import { buildCapturePath } from "@/lib/capture";
import DocumentViewer from "@/components/DocumentViewer";
import MeetingToMatterProcessingStatusCard from "@/components/MeetingToMatterProcessingStatusCard";
import { findPassageWhenReady } from "@/lib/findPassage";
import { AudioPlayer, type AudioPlayerHandle } from "@/components/AudioPlayer";
import { AuditTrail } from "@/components/AuditTrail";
import { ConsentEvidence } from "@/components/ConsentEvidence";
import CaseTimeline from "@/components/CaseTimeline";
import AddQuickNoteModal from "@/components/AddQuickNoteModal";
import SetPriorityDeadlineModal from "@/components/SetPriorityDeadlineModal";
import ShareLinkModal from "@/components/ShareLinkModal";
import ComplianceThread from "@/components/ComplianceThread";
import AmlTriggerBanner from "@/components/AmlTriggerBanner";
import SharedHistoryViewer from "@/components/SharedHistoryViewer";
import ActiveShareLinks from "@/components/ActiveShareLinks";
import ClientFeedbackPanel from "@/components/ClientFeedbackPanel";
import ActionItemsViewer, { type ObligationItem } from "@/components/ActionItemsViewer";
import { MeetingObligationsStrip } from "@/components/MeetingObligationsStrip";
import PreMeetingBriefing from "@/components/PreMeetingBriefing";
import HandoverModal from "@/components/HandoverModal";
import ExternalDocumentRefs from "@/components/ExternalDocumentRefs";
import TimeEntriesViewer from "@/components/TimeEntriesViewer";
import TimeRecordingModal from "@/components/TimeRecordingModal";
import ClientCareLetterModal from "@/components/ClientCareLetterModal";
import UndertakingsViewer from "@/components/UndertakingsViewer";
import SupervisionSection from "@/components/SupervisionSection";
import LitigationHoldSection from "@/components/LitigationHoldSection";
import { useLocation, useParams, useSearch } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, getApiErrorMessage, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import {
  buildValuePulseCopy,
  valuePulseStorageKey,
} from "@shared/productInsights";
import { useCaseActions } from "@/hooks/useCaseActions";
import { format } from "date-fns";
import { useAuth } from "@/hooks/useAuth";
import type { Case, AudioRecording, ConsentLog, MeetingSession, Transcript, Document, QuickNote } from "@shared/schema";
import { RECORDING_TYPE_LABELS, type RecordingType } from "@shared/schema";
import { recordingTypesForMatterKind } from "@shared/recordingTypes";
import { PRACTICE_AREA_LABELS, PRACTICE_AREAS, type PracticeArea } from "@shared/schema";
import { isClientMatterKind, normalizeMatterKind, requiresParticipantConsent, requiresSealedConsentForProcessing } from "@shared/matterKinds";
import { noteRoleTitle, professionalActionLabel } from "@shared/professionalIdentity";
import { siteOrigin } from "@/lib/siteHost";
import { CONSENT_DISCLAIMER_TEXT, CONSENT_DISCLAIMER_VERSION } from "@shared/consent";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { isFeatureVisible } from "@/lib/features";
import { useFeatureVisibility } from "@/hooks/useFeatureVisibility";
import { DraftTimeEntryBanner } from "@/components/DraftTimeEntryBanner";
import { NoteUpdateOffer } from "@/components/NoteUpdateOffer";
import type { TimeEntry } from "@shared/schema";

const amlComplianceVisible = isFeatureVisible("amlCompliance");
const supervisionVisible = isFeatureVisible("supervision");
const externalReferencesVisible = isFeatureVisible("externalReferences");
const caseHandoverVisible = isFeatureVisible("caseHandover");
const piDefencePackVisible = isFeatureVisible("piDefencePack");

interface SessionTranscript extends Omit<Transcript, 'utterances'> {
  utterances: Array<{ speaker: string; text: string; start: number; end: number }> | null;
}

interface SessionWithDetails extends MeetingSession {
  transcript: SessionTranscript | null;
  documents: Document[];
}

type CaseSection =
  | "documents" | "obligations" | "sessions" | "notes" | "briefing"
  | "time" | "undertakings" | "external-refs" | "linked-calls"
  | "consent" | "compliance" | "litigation-hold" | "activity" | "sharing" | "audit" | "supervision";

const SECTION_LABELS: Record<CaseSection, string> = {
  documents: "Documents",
  obligations: "Obligations",
  sessions: "Meetings on this matter",
  notes: "Notes",
  briefing: "Pre-meeting Briefing",
  time: "Time Recording",
  undertakings: "Undertakings",
  "external-refs": "External References",
  "linked-calls": "Telephone Notes",
  consent: "Consent Evidence",
  compliance: "Compliance Thread",
  "litigation-hold": "Litigation Hold",
  activity: "Activity Timeline",
  sharing: "Sharing History",
  audit: "Audit Trail",
  supervision: "Supervision",
};

/** Short nav labels; page headers still use SECTION_LABELS. */
const NAV_LABELS: Record<CaseSection, string> = {
  documents: "Documents",
  sessions: "Meetings",
  time: "Time",
  notes: "Notes",
  "linked-calls": "Phone notes",
  briefing: "Briefing",
  obligations: "Obligations",
  undertakings: "Undertakings",
  "external-refs": "External refs",
  consent: "Consent",
  compliance: "AML thread",
  supervision: "Supervision",
  "litigation-hold": "Litigation hold",
  activity: "Activity",
  sharing: "Sharing",
  audit: "Audit",
};

function SessionDetails({ sessionId, caseId, onOpenAttendanceNote, litigationHold, litigationHoldReason, matterClientName, matterInstructionStatus, matterKind }: { sessionId: string; caseId: string; onOpenAttendanceNote: () => void; litigationHold?: boolean; litigationHoldReason?: string | null; matterClientName?: string; matterInstructionStatus?: string | null; matterKind?: string | null }) {
  const { toast } = useToast();
  const { data, isLoading } = useQuery<SessionWithDetails>({
    queryKey: ['/api/sessions', sessionId],
  });

  const { data: sessionAudio } = useQuery<{ id: string; filePath: string | null; deletedAt: string | null; expiresAt: string | null; duration?: number | null } | undefined>({
    queryKey: [`/api/audio/by-session/${sessionId}`],
    enabled: !!sessionId,
  });

  const [showMove, setShowMove] = useState(false);
  const [meetingCast, setMeetingCast] = useState<MeetingCast>(emptyMeetingCast());
  useEffect(() => {
    setMeetingCast(meetingCastFromUnknown(data?.meetingCast));
  }, [data?.meetingCast]);

  const saveCastMutation = useMutation({
    mutationFn: async () => {
      const error = meetingCastError(meetingCast);
      if (error) throw new Error(error);
      return apiRequest("PATCH", `/api/sessions/${sessionId}`, { meetingCast });
    },
    onSuccess: () => {
      toast({ title: "Meeting cast saved", description: "The next note produced from this meeting will use it.", duration: 4000 });
      queryClient.invalidateQueries({ queryKey: ["/api/sessions", sessionId] });
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}/sessions`] });
    },
    onError: (error: any) => {
      toast({ title: "Could not save the meeting cast", description: error.message || "Check the names and try again.", variant: "destructive" });
    },
  });

  const [pendingType, setPendingType] = useState<string | null>(null);
  const changeTypeMutation = useMutation({
    // apiRequest already returns the parsed body.
    mutationFn: (recordingType: string) =>
      apiRequest<{ regenerating?: boolean }>("PATCH", `/api/sessions/${sessionId}`, { recordingType }),
    onSuccess: (result) => {
      setPendingType(null);
      toast({
        title: "Meeting type changed",
        description: result?.regenerating
          ? "The note is being produced again for the new type. The earlier version stays on file."
          : "Notes produced from this meeting will use the new type.",
        duration: 5000,
      });
      queryClient.invalidateQueries({ queryKey: ["/api/sessions", sessionId] });
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}/sessions`] });
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}`] });
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}/processing-status`] });
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}/documents`] });
    },
    onError: (error: any) => {
      toast({ title: "Could not change the meeting type", description: getApiErrorMessage(error, "Please try again."), variant: "destructive" });
    },
  });

  const generateDocsMutation = useMutation({
    mutationFn: (instructionsTaken?: boolean) => apiRequest("POST", `/api/cases/${caseId}/process`, {
      sessionId,
      ...(typeof instructionsTaken === "boolean" ? { instructionsTaken } : {}),
    }),
    onSuccess: () => {
      toast({ title: "Producing documents", description: "Meeting to Matter is producing this session’s documents.", duration: 5000 });
      queryClient.setQueryData([`/api/cases/${caseId}`], (old: Case | undefined) =>
        old
          ? {
              ...old,
              status: "processing",
              aiProcessingMetadata: {
                status: "processing",
                progress: 0,
                currentStep: "Queued for processing...",
              },
            }
          : old,
      );
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}`] });
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}/processing-status`] });
      queryClient.invalidateQueries({ queryKey: ['/api/sessions', sessionId] });
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}/documents`] });
    },
    onError: (error: any) => {
      toast({ title: "Failed to produce documents", description: getApiErrorMessage(error, "Please try again."), variant: "destructive", duration: 5000 });
    },
  });

  if (isLoading) {
    return (
      <div className="p-4 flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="w-4 h-4 animate-spin" />
        Loading session details...
      </div>
    );
  }

  if (!data) return null;

  const sessionDocuments = data.documents;
  const activeDocuments = sessionDocuments.filter(d => d.isActive);
  const activeAttendanceNote = activeDocuments.find(d => d.type === 'attendance_note' || d.type === 'meeting_notes');
  const inactiveCount = sessionDocuments.filter(d => !d.isActive).length;
  const sessionIsPending = data.status === "pending" || data.status === "processing";

  return (
    <div className="p-4 space-y-4" data-testid={`session-details-${sessionId}`}>
      {/* Audio */}
      <div className="space-y-1.5" data-testid="audio-player-container">
        <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Audio</p>
        {sessionAudio ? (
          sessionAudio.deletedAt ? (
            <p className="text-xs text-muted-foreground italic" data-testid={`session-audio-deleted-${sessionId}`}>
              Recording securely deleted{sessionAudio.expiresAt ? ` · retained until ${format(new Date(sessionAudio.expiresAt), "d MMM yyyy")}` : ""}
            </p>
          ) : sessionAudio.filePath ? (
            <AudioPlayer
              audioUrl={`/api/audio/${sessionAudio.id}/stream`}
              expiresAt={sessionAudio.expiresAt ? new Date(sessionAudio.expiresAt) : null}
              caseId={caseId}
              audioRecordingId={sessionAudio.id}
              knownDurationSeconds={sessionAudio.duration ?? undefined}
              litigationHold={litigationHold}
              litigationHoldReason={litigationHoldReason}
            />
          ) : (
            <p className="text-xs text-muted-foreground">Audio not yet available.</p>
          )
        ) : (
          <p className="text-xs text-muted-foreground">No audio recording linked to this session.</p>
        )}
      </div>

      {/* Transcript */}
      <div className="space-y-1.5" data-testid="session-transcript-preview">
        <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Transcript</p>
        {sessionIsPending && !data.transcript ? (
          <div className="flex items-center gap-2 text-xs text-muted-foreground" data-testid={`session-transcript-pending-${sessionId}`}>
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            Transcript is being processed…
          </div>
        ) : data.transcript ? (() => {
          const utterances = data.transcript.utterances;
          const hasUtterances = Array.isArray(utterances) && utterances.length > 0;
          return (
            <div className="max-h-48 overflow-y-auto rounded-md bg-muted/30 p-3 text-xs space-y-2" data-testid={`session-transcript-${sessionId}`}>
              {hasUtterances ? utterances!.map((u, i) => (
                <div key={i} className="flex gap-2">
                  <span className="font-semibold text-accent shrink-0 w-16 truncate">{u.speaker}</span>
                  <span className="leading-relaxed text-foreground/80">{u.text}</span>
                </div>
              )) : (
                <p className="leading-relaxed whitespace-pre-wrap text-foreground/80">{data.transcript!.content}</p>
              )}
            </div>
          );
        })() : (
          <p className="text-xs text-muted-foreground">No transcript for this session.</p>
        )}
      </div>

      {(() => {
        const noteAdopted = activeDocuments.some((d) => d.status === "approved");
        const locked = noteAdopted || sessionIsPending || !!litigationHold;
        const currentType = data.recordingType;
        const shownType = pendingType ?? currentType;
        return (
          <div className="space-y-2 rounded-md border border-border p-3" data-testid={`meeting-type-${sessionId}`}>
            <div className="flex flex-wrap items-center gap-2">
              <Label htmlFor={`session-type-${sessionId}`} className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                Meeting type
              </Label>
              <Select
                value={shownType}
                onValueChange={(value) => setPendingType(value === currentType ? null : value)}
                disabled={locked || changeTypeMutation.isPending}
              >
                <SelectTrigger id={`session-type-${sessionId}`} className="h-8 w-auto min-w-40 text-xs" data-testid={`select-session-type-${sessionId}`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {recordingTypesForMatterKind(matterKind).map((value) => (
                    <SelectItem key={value} value={value}>
                      {RECORDING_TYPE_LABELS[value as RecordingType] ?? value}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {pendingType && (
                <>
                  <Button
                    size="sm"
                    onClick={() => changeTypeMutation.mutate(pendingType)}
                    disabled={changeTypeMutation.isPending}
                    data-testid={`button-confirm-session-type-${sessionId}`}
                  >
                    {changeTypeMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Change type"}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setPendingType(null)} disabled={changeTypeMutation.isPending}>
                    Cancel
                  </Button>
                </>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              {noteAdopted
                ? "The note for this meeting has been adopted, so its type is fixed."
                : sessionIsPending
                  ? "You can change the type once this meeting has been processed."
                  : litigationHold
                    ? "This matter is under litigation hold."
                    : pendingType && activeAttendanceNote
                      ? "The note will be produced again for the new type, as a new version. The earlier version stays on file, and the change is recorded in the audit trail."
                      : "File notes and internal meetings have no client letter."}
            </p>
          </div>
        );
      })()}

      <div className="space-y-3 rounded-md border border-border p-3" data-testid={`meeting-cast-${sessionId}`}>
        <MeetingCastFields
          value={meetingCast}
          onChange={setMeetingCast}
          matterClientName={matterClientName}
        />
        <Button
          size="sm"
          variant="outline"
          onClick={() => saveCastMutation.mutate()}
          disabled={saveCastMutation.isPending}
          data-testid={`button-save-meeting-cast-${sessionId}`}
        >
          {saveCastMutation.isPending ? "Saving…" : "Save who was in this meeting"}
        </Button>
      </div>

      {/* Documents */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Documents</p>
          {data.transcript && matterInstructionStatus === "enquiry" && typeof data.instructionsTaken !== "boolean" && activeDocuments.length === 0 ? (
            <div className="flex flex-wrap gap-2" data-testid={`instruction-confirm-${sessionId}`}>
              <Button
                size="sm"
                onClick={() => generateDocsMutation.mutate(true)}
                disabled={generateDocsMutation.isPending}
                data-testid={`button-instructed-${sessionId}`}
              >
                {generateDocsMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Instructed - produce the client documents"}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => generateDocsMutation.mutate(false)}
                disabled={generateDocsMutation.isPending}
                data-testid={`button-enquiry-${sessionId}`}
              >
                Not yet - produce the enquiry note
              </Button>
            </div>
          ) : data.transcript ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => generateDocsMutation.mutate(
                typeof data.instructionsTaken === "boolean" ? data.instructionsTaken : undefined,
              )}
              disabled={generateDocsMutation.isPending}
              data-testid={`button-generate-docs-${sessionId}`}
              className="gap-1.5"
            >
              {generateDocsMutation.isPending
                ? <><Loader2 className="w-3.5 h-3.5 animate-spin" />Producing…</>
                : <><FileText className="w-3.5 h-3.5" />{activeDocuments.length > 0 ? "Produce again" : "Produce documents"}</>}
            </Button>
          ) : null}
        </div>
        {activeAttendanceNote ? (
          <div className="space-y-1.5">
            <Button
              size="sm"
              variant="default"
              onClick={onOpenAttendanceNote}
              data-testid={`button-open-attendance-note-${sessionId}`}
              className="gap-1.5"
            >
              <FileText className="w-3.5 h-3.5" />
              {activeAttendanceNote?.type === 'meeting_notes' ? 'Open Meeting Notes' : 'Open Attendance Note'}
            </Button>
            {inactiveCount > 0 && (
              <p className="text-xs text-muted-foreground" data-testid={`text-older-versions-${sessionId}`}>
                {inactiveCount} previous {inactiveCount === 1 ? "version" : "versions"}
              </p>
            )}
          </div>
        ) : activeDocuments.length === 0 ? (
          <p className="text-xs text-muted-foreground">No documents linked to this session.</p>
        ) : null}
        <button
          onClick={onOpenAttendanceNote}
          className="text-xs text-muted-foreground hover:text-foreground transition-colors duration-150 underline-offset-2 hover:underline"
          data-testid={`link-view-all-session-docs-${sessionId}`}
        >
          View all documents for this session
        </button>
      </div>
      {data?.status !== "processing" && (
        <div className="border-t border-border pt-3">
          <button
            onClick={() => setShowMove(true)}
            className="text-xs text-muted-foreground hover:text-foreground transition-colors duration-150 underline-offset-2 hover:underline"
            data-testid={`button-move-session-${sessionId}`}
          >
            Move to another matter
          </button>
        </div>
      )}
      {showMove && (
        <MoveSessionDialog
          sessionId={sessionId}
          caseId={caseId}
          sessionLabel={data?.sessionTitle ? `"${data.sessionTitle}"` : "This meeting"}
          recordingType={data?.recordingType}
          onClose={() => setShowMove(false)}
        />
      )}
    </div>
  );
}

export default function CaseDetail() {
  const sraReadinessVisible = useFeatureVisibility("sraReadiness");
  const [, setLocation] = useLocation();
  const params = useParams();
  const search = useSearch();
  const caseId = params.id;
  const { toast } = useToast();
  const { isFocusMode, toggleFocusMode, exitFocusMode } = useFocusMode();

  useEffect(() => {
    if (!isFocusMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") exitFocusMode();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isFocusMode, exitFocusMode]);

  const [autoOpenComplianceNote, setAutoOpenComplianceNote] = useState(0);
  const [showAddNoteModal, setShowAddNoteModal] = useState(false);
  const [showPriorityModal, setShowPriorityModal] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [showHandoverModal, setShowHandoverModal] = useState(false);
  const [showTimeRecordingModal, setShowTimeRecordingModal] = useState(false);
  const [showCareLetterModal, setShowCareLetterModal] = useState(false);
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);
  const [focusSessionId, setFocusSessionId] = useState<string | null>(() => {
    try {
      return new URLSearchParams(window.location.search).get("sessionId");
    } catch {
      return null;
    }
  });
  const [showSendCareLetterDialog, setShowSendCareLetterDialog] = useState(false);
  const [sendEmail, setSendEmail] = useState("");
  const [isSendingCareLetter, setIsSendingCareLetter] = useState(false);
  const [editingPracticeArea, setEditingPracticeArea] = useState(false);
  const [showReadinessPanel, setShowReadinessPanel] = useState(false);
  const [isCompilingReport, setIsCompilingReport] = useState(false);
  const [showConflictCheckDialog, setShowConflictCheckDialog] = useState(false);
  const [conflictCheckOutcome, setConflictCheckOutcome] = useState<"no_conflict" | "conflict_managed">("no_conflict");
  const [conflictCheckNotes, setConflictCheckNotes] = useState("");

  // Missing-consent banner state
  const [showConfirmVerbalConsentDialog, setShowConfirmVerbalConsentDialog] = useState(false);
  const [consentDialogMode, setConsentDialogMode] = useState<'bot' | 'direct'>('bot');
  const [showScriptInBanner, setShowScriptInBanner] = useState(false);
  const [showSendConsentLinkBanner, setShowSendConsentLinkBanner] = useState(false);
  const [bannerConsentLinkContact, setBannerConsentLinkContact] = useState("");
  const [bannerConsentLinkName, setBannerConsentLinkName] = useState("");
  const [bannerConsentLinkSent, setBannerConsentLinkSent] = useState(false);

  const timeRecordingKey = `timeRecordingPrompted_${params.id}`;
  const [hasPromptedTimeRecording, setHasPromptedTimeRecording] = useState(() => {
    return localStorage.getItem(timeRecordingKey) === 'true';
  });
  useEffect(() => {
    setHasPromptedTimeRecording(localStorage.getItem(timeRecordingKey) === 'true');
  }, [timeRecordingKey]);

  const [isDemoJustRevealed, setIsDemoJustRevealed] = useState(() => {
    const flag = localStorage.getItem("legalnote_demo_case_just_revealed") === "1";
    if (flag) localStorage.removeItem("legalnote_demo_case_just_revealed");
    return flag;
  });
  const [showDemoJustProducedBadge, setShowDemoJustProducedBadge] = useState(false);

  const { user } = useAuth();
  const audioPlayerRef = useRef<AudioPlayerHandle>(null);
  const [hasAutoSeeked, setHasAutoSeeked] = useState(false);

  const searchParams = new URLSearchParams(search);
  const urlTab = searchParams.get('tab') as 'attendance' | 'summary' | 'transcript' | 'handwritten' | 'care_letter' | 'compliance' | null;
  const urlSection = searchParams.get('section') as CaseSection | null;
  const urlTimestamp = searchParams.get('timestamp');
  const urlSessionId = searchParams.get('sessionId');
  const urlSearchTerm = searchParams.get('q');
  const urlPreparingBrief = searchParams.get('preparing') === '1';

  const validSections = new Set<string>(Object.keys(SECTION_LABELS));

  const [activeSection, setActiveSection] = useState<CaseSection>(() => {
    if (urlSection && validSections.has(urlSection)) {
      if (urlSection === 'compliance' && !amlComplianceVisible) return 'documents';
      return urlSection;
    }
    if (urlTab === 'compliance' && amlComplianceVisible) return 'compliance';
    return 'documents';
  });
  // Demo only. It used to vanish after 5 seconds, which moved the page up under
  // whatever the walkthrough was pointing at. Keep it until the person leaves
  // Documents instead.
  useEffect(() => {
    if (activeSection !== 'documents') setShowDemoJustProducedBadge(false);
  }, [activeSection]);

  useEffect(() => {
    if (urlSection && validSections.has(urlSection)) {
      if (urlSection === 'compliance' && !amlComplianceVisible) {
        setActiveSection('documents');
      } else {
        setActiveSection(urlSection);
      }
      return;
    }
    if (urlTab === 'compliance' && amlComplianceVisible) {
      setActiveSection('compliance');
    } else if (urlTab === 'compliance' && !amlComplianceVisible) {
      setActiveSection('documents');
    }
  }, [urlSection, urlTab]);

  useEffect(() => {
    if (urlSessionId) {
      setFocusSessionId(urlSessionId);
    }
  }, [urlSessionId]);

  // From global search: find and mark the matched words in the open note.
  useEffect(() => {
    if (!urlSearchTerm || (urlTab !== 'attendance' && urlTab !== 'summary')) return;
    return findPassageWhenReady(
      "[data-page-view-visible], [data-testid='attendance-note-card'] .ProseMirror, [data-testid='summary-note-card'] .ProseMirror",
      urlSearchTerm,
    );
  }, [urlSearchTerm, urlTab, urlSessionId]);

  // Obligations: which meeting's list is shown, and a "Hear it" waiting for its meeting's audio.
  const [obligationsMeetingFilter, setObligationsMeetingFilter] = useState<string>("all");
  const [pendingHear, setPendingHear] = useState<{ sessionId: string | null; ms: number } | null>(null);

  const handleTranscriptTimestampClick = (timeMs: number) => {
    audioPlayerRef.current?.seekTo(timeMs);
  };

  useEffect(() => {
    if (urlTimestamp && !hasAutoSeeked && audioPlayerRef.current) {
      const timestampMs = parseInt(urlTimestamp, 10);
      if (!isNaN(timestampMs)) {
        setTimeout(() => {
          audioPlayerRef.current?.seekTo(timestampMs);
          setHasAutoSeeked(true);
        }, 500);
      }
    }
  }, [urlTimestamp, hasAutoSeeked]);

  const { data: caseData, isLoading, error } = useQuery<Case>({
    queryKey: [`/api/cases/${caseId}`],
    enabled: !!caseId,
    // Keep matter status fresh while Meeting-to-Matter is running so completion
    // is visible even if the dedicated processing-status poll stalls.
    refetchInterval: (query) =>
      query.state.data?.status === "processing" ? 5000 : false,
  });

  // Handwritten pages filed to the matter show in Notes beside typed notes, newest first.
  const { data: matterInk } = useQuery<InkPageView[]>({
    queryKey: matterInkKey(caseId ?? ""),
    enabled: !!caseId,
    refetchInterval: (query) => ((query.state.data ?? []).some((p) => p.recognitionStatus === "processing") ? 3000 : false),
  });
  const handwrittenNotes = Array.isArray(matterInk) ? matterInk : [];
  const { data: quickNotes = [] } = useQuery<QuickNote[]>({
    queryKey: [`/api/cases/${caseId}/quick-notes`],
    enabled: !!caseId,
  });

  // Newest recording on the matter. Only shown on its own when the matter has no
  // sessions, or the recording predates sessions; see viewedAudio below.
  const { data: caseAudio, isLoading: caseAudioLoading } = useQuery<AudioRecording>({
    queryKey: [`/api/audio/by-case/${caseId}`],
    enabled: !!caseId && (caseData?.sourceType === 'audio' || caseData?.sourceType === 'dictation'),
  });

  const { data: consentLogs = [], isLoading: consentLoading } = useQuery<ConsentLog[]>({
    queryKey: [`/api/consent/by-case/${caseId}`],
    enabled: !!caseId && caseData?.sourceType === 'audio',
  });

  // A recovered recording should move to its matter before consent is sealed here,
  // because sealed consent cannot move with it.
  const { data: recoveredStatus } = useQuery<{ recovered: boolean; block: string | null }>({
    queryKey: [`/api/cases/${caseId}/recovered-recording`],
    enabled: !!caseId && caseData?.sourceType === 'audio',
  });
  const recoveredAwaitingMove = !!recoveredStatus?.recovered && !recoveredStatus.block;

  const { data: undertakingsData = [] } = useQuery<Array<{ id: string; status: string }>>({
    queryKey: [`/api/cases/${caseId}/undertakings`],
    enabled: !!caseId,
  });
  const outstandingUndertakingsCount = undertakingsData.filter(u => u.status === 'outstanding').length;

  const { data: actionItems = [] } = useQuery<Array<{ id: string; status: string; meetingSessionId?: string | null }>>({
    queryKey: [`/api/cases/${caseId}/action-items`],
    enabled: !!caseId && (caseData?.status === 'review_required' || caseData?.status === 'completed'),
  });
  const pendingObligationsCount = actionItems.filter(a => a.status === 'draft').length;

  const { data: timeEntries = [] } = useQuery<TimeEntry[]>({
    queryKey: [`/api/cases/${caseId}/time-entries`],
    enabled: !!caseId,
  });
  const totalTimeMinutes = timeEntries
    .filter((t) => t.status === "confirmed")
    .reduce((sum, t) => sum + (t.durationMinutes || 0), 0);
  const totalTimeLabel = totalTimeMinutes > 0
    ? totalTimeMinutes >= 60
      ? `${Math.floor(totalTimeMinutes / 60)}h ${totalTimeMinutes % 60}m`
      : `${totalTimeMinutes}m`
    : null;

  const { data: allCases } = useQuery<Case[]>({
    queryKey: ["/api/cases"],
    enabled: !!caseId,
  });
  const linkedDictations = (allCases || []).filter(c => c.parentCaseId === caseId && c.sourceType === 'dictation');

  interface SpeakerUtterance {
    speaker: string; text: string; start: number; end: number; confidence: number;
  }
  interface Redaction {
    start: number; end: number; reason: string; redactedBy: string; timestamp: string;
  }

  const shouldLoadCaseContent =
    !!caseId &&
    !!caseData &&
    ['review_required', 'completed', 'processing', 'failed'].includes(caseData.status);


  const { data: documents = [], isFetched: documentsFetched, isFetching: documentsFetching } = useQuery<Array<{
    id: string; caseId: string; type: string;
    content: string; version: number; createdAt: string; isActive?: boolean;
    status?: string; meetingSessionId?: string | null;
  }>>({
    queryKey: [`/api/cases/${caseId}/documents`],
    enabled: shouldLoadCaseContent,
    refetchInterval: caseData?.status === "processing" ? 5000 : false,
  });

  const { data: processingStatus, error: processingStatusError } = useQuery<{
    status: string;
    processingMetadata: {
      status: string; progress: number; currentStep: string;
      totalCost: number; totalTokens: number; error?: string; completedAt?: string;
      produceVersionFailed?: boolean; produceVersionError?: string;
      produceVersionUnchanged?: boolean;
    };
  }>({
    queryKey: [`/api/cases/${caseId}/processing-status`],
    enabled: !!caseId && caseData?.status === 'processing',
    refetchInterval: 5000,
    retry: false,
  });

  // Prefer live processing-status; fall back to case metadata so a failed poll
  // doesn't freeze the bar on a stale optimistic snapshot.
  const caseProcessingMeta = (caseData?.aiProcessingMetadata as {
    progress?: number; currentStep?: string; status?: string; error?: string;
  } | undefined) || undefined;
  const realProcessingProgress =
    processingStatus?.processingMetadata?.progress ?? caseProcessingMeta?.progress ?? 0;
  const processingCurrentStep =
    processingStatus?.processingMetadata?.currentStep || caseProcessingMeta?.currentStep;
  // Remount the isolated progress card when processing is re-queued so animation/ETA reset
  // without driving CaseDetail re-renders on every creep frame.
  const [processingEpoch, setProcessingEpoch] = useState(0);

  useEffect(() => {
    if (!caseId || caseData?.status === "processing") return;
    try {
      sessionStorage.removeItem(processingStartStorageKey(caseId));
    } catch {
      /* ignore */
    }
  }, [caseId, caseData?.status]);

  const { data: meetingSessions = [], isLoading: sessionsLoading } = useQuery<MeetingSession[]>({
    queryKey: [`/api/cases/${caseId}/sessions`],
    enabled: !!caseId,
  });

  // The session being viewed: same rule as activeSessionId below (an explicit
  // focus, then the URL, then the latest session). Needed here, before any early
  // return, so the audio query can follow it.
  const viewedSessionId =
    focusSessionId ||
    urlSessionId ||
    [...meetingSessions].sort(
      (a, b) => new Date(b.startedAt ?? 0).getTime() - new Date(a.startedAt ?? 0).getTime(),
    )[0]?.id ||
    null;
  // Each session shows its own transcript, never another session's. The key keeps the
  // matter prefix so existing invalidations still refresh it.
  const { data: transcript } = useQuery<{
    id: string; caseId: string; content: string; meetingSessionId?: string | null;
    utterances?: SpeakerUtterance[]; speakerCount?: number;
    redactions?: Redaction[]; createdAt: string;
    origin?: "external_upload" | "audio_transcription";
    originalFilename?: string | null;
  } | null>({
    queryKey: [`/api/cases/${caseId}/transcript`, viewedSessionId ?? "latest"],
    enabled: shouldLoadCaseContent,
    queryFn: async () => {
      const query = viewedSessionId ? `?sessionId=${encodeURIComponent(viewedSessionId)}` : "";
      const res = await fetch(`/api/cases/${caseId}/transcript${query}`, { credentials: "include" });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`${res.status}: ${(await res.text()) || res.statusText}`);
      return res.json();
    },
  });
  const audioEnabled = !!caseId && (caseData?.sourceType === 'audio' || caseData?.sourceType === 'dictation');
  const { data: viewedSessionAudio, isLoading: viewedSessionAudioLoading } = useQuery<AudioRecording | null>({
    queryKey: [`/api/audio/by-session/${viewedSessionId}`],
    enabled: audioEnabled && !!viewedSessionId,
    queryFn: async () => {
      const res = await fetch(`/api/audio/by-session/${viewedSessionId}`, { credentials: "include" });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`${res.status}: ${(await res.text()) || res.statusText}`);
      return res.json();
    },
  });
  // Each session plays its own recording. The matter's newest recording is used
  // only when it is not linked to any session (matters from before sessions), so
  // one session never plays another session's audio.
  const audioData: AudioRecording | undefined = viewedSessionId
    ? viewedSessionAudio ?? (caseAudio && !caseAudio.meetingSessionId ? caseAudio : undefined)
    : caseAudio;
  const audioLoading =
    caseAudioLoading || sessionsLoading || (!!viewedSessionId && audioEnabled && viewedSessionAudioLoading);

  // Play a waiting "Hear it" once the right meeting's recording is on the page.
  useEffect(() => {
    if (!pendingHear || audioLoading) return;
    if (pendingHear.sessionId && viewedSessionId !== pendingHear.sessionId) return;
    const player = audioPlayerRef.current;
    const playable = !!audioData?.filePath && !audioData?.deletedAt;
    if (!player || !playable) {
      setPendingHear(null);
      toast({
        title: "Recording not available",
        description: "This meeting's recording can no longer be played.",
      });
      return;
    }
    const { ms } = pendingHear;
    setPendingHear(null);
    void player.playFrom(ms, "obligation").then((played) => {
      if (!played) {
        toast({ title: "Could not play the recording", description: "Press play on the player above to listen." });
      }
    });
  }, [pendingHear, audioLoading, viewedSessionId, audioData?.filePath, audioData?.deletedAt]);

  type ReadinessCriterion = { key: string; label: string; status: "green" | "amber" | "red"; detail: string; sraRef: string; actionRoute: string | null; externalNote: string | null };
  type ReadinessData = { overall: "green" | "amber" | "red"; outstandingCount: number; criteria: ReadinessCriterion[]; disclaimer: string };
  const { data: sraReadiness, isLoading: readinessLoading } = useQuery<ReadinessData>({
    queryKey: [`/api/cases/${caseId}/sra-readiness`],
    enabled: !!caseId && sraReadinessVisible && isClientMatterKind(caseData?.matterKind),
  });

  const [showSraReportModal, setShowSraReportModal] = useState(false);
  const [mobileSectionMenuOpen, setMobileSectionMenuOpen] = useState(false);
  // Always launch collapsed — expand is a per-visit choice, not a sticky preference.
  const [sidebarCollapsed, setSidebarCollapsed] = useState(true);
  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((prev) => !prev);
  };

  type SraReportPreview = {
    sections: {
      matterOverview: { clientName: string | null; matterRef: string | null; practiceArea: string | null };
      aml: { riskLevel: string | null; notesCount: number; decisionsCount: number };
      clientCare: { hasCareLetter: boolean; hasConsent: boolean; consentCount: number };
      communications: { sessionCount: number; noteCount: number; totalDurationSeconds: number };
      obligationsAndUndertakings: { obligationCount: number; undertakingCount: number; outstandingCount: number };
      documents: { documentCount: number };
      timeRecording: { entryCount: number; totalMinutes: number };
      dataProtection: { consentCount: number; dsarCount: number };
      supervision: { supervisor: string | null };
      auditTrail: { entryCount: number };
    };
    disclaimer: string;
  };
  const { data: sraReportPreview, isLoading: previewLoading } = useQuery<SraReportPreview>({
    queryKey: [`/api/cases/${caseId}/sra-report/preview`],
    enabled: !!caseId && showSraReportModal,
  });

  type LiveImport = { importId: string; botId: string | null; status: string; botStatus: string | null; errorMessage: string | null; createdAt: string; consentMode?: string; consentConfirmed?: boolean };
  const liveImportConsecutive429Ref = useRef(0);
  const liveImportPollIntervalRef = useRef(20000);

  const liveImportQueryFn = async (): Promise<LiveImport | null> => {
    const res = await fetch(`/api/cases/${caseId}/live-import`, { credentials: 'include' });
    if (res.status === 429) {
      liveImportConsecutive429Ref.current += 1;
      // First 429 → 30s, subsequent → double up to 60s
      liveImportPollIntervalRef.current = liveImportConsecutive429Ref.current === 1
        ? 30000
        : Math.min(liveImportPollIntervalRef.current * 2, 60000);
      const err = Object.assign(new Error('429: Too Many Requests'), { status: 429 });
      throw err;
    }
    if (!res.ok) {
      const text = (await res.text()) || res.statusText;
      throw new Error(`${res.status}: ${text}`);
    }
    // Reset backoff on successful response
    liveImportConsecutive429Ref.current = 0;
    liveImportPollIntervalRef.current = 20000;
    return res.json();
  };

  const { data: liveImport, refetch: refetchLiveImport } = useQuery<LiveImport | null>({
    queryKey: [`/api/cases/${caseId}/live-import`],
    enabled: !!caseId,
    queryFn: liveImportQueryFn,
    retry: false,
    refetchInterval: (query) => {
      const data = query.state.data;
      if (!data) return false;
      if (liveImportConsecutive429Ref.current >= 3) return false;
      const shouldPoll =
        ['live', 'pending', 'transcribing'].includes(data.status) ||
        (['transcribing', 'completed', 'failed'].includes(data.status) && data.consentMode === 'in_meeting' && !data.consentConfirmed);
      if (!shouldPoll) return false;
      return liveImportPollIntervalRef.current;
    },
  });

  useEffect(() => {
    const terminalStatuses = ['review_required', 'completed', 'pending', 'failed'];
    if (processingStatus?.status && terminalStatuses.includes(processingStatus.status) && caseData?.status === 'processing') {
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}`] });
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}/documents`] });
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}/action-items`] });
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}/transcript`] });
      queryClient.invalidateQueries({
        predicate: (q) =>
          typeof q.queryKey[0] === "string" &&
          (q.queryKey[0] as string).includes(`/api/cases/${caseId}/document-versions`),
      });
    }
  }, [processingStatus?.status, caseData?.status, caseId]);

  // When the matter leaves processing via case poll (not only processing-status),
  // refresh documents/versions and hand off into the adoption review loop.
  const prevCaseStatusRef = useRef<string | undefined>(undefined);
  const pendingAdoptionHandoffRef = useRef(false);
  useEffect(() => {
    const prev = prevCaseStatusRef.current;
    prevCaseStatusRef.current = caseData?.status;
    if (prev === "processing" && caseData?.status && caseData.status !== "processing") {
      void queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}/documents`] });
      void queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}/action-items`] });
      void queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}/transcript`] });
      void queryClient.invalidateQueries({
        predicate: (q) =>
          typeof q.queryKey[0] === "string" &&
          (q.queryKey[0] as string).includes(`/api/cases/${caseId}/document-versions`),
      });
      const meta = caseData.aiProcessingMetadata as
        | { produceVersionUnchanged?: boolean }
        | undefined;
      if (meta?.produceVersionUnchanged) {
        toast({
          title: "Document unchanged",
          description:
            "This version is identical to the previous one. Your instruction did not result in any change to the document.",
          duration: 8000,
        });
      }
      if (caseData.status === "review_required" || caseData.status === "completed") {
        setActiveSection("documents");
        pendingAdoptionHandoffRef.current = true;
      }
    }
  }, [caseData?.status, caseData?.aiProcessingMetadata, caseId, toast]);

  // After processing completes, toast once documents are available for adoption.
  useEffect(() => {
    if (!pendingAdoptionHandoffRef.current) return;
    if (!caseData || (caseData.status !== "review_required" && caseData.status !== "completed")) return;
    if (!shouldLoadCaseContent || !documentsFetched || documentsFetching) return;

    pendingAdoptionHandoffRef.current = false;
    const pendingCount = documents.filter(
      (d) =>
        d.isActive !== false &&
        ["attendance_note", "meeting_notes", "summary", "client_letter", "client_care_letter"].includes(d.type) &&
        (d.status ?? "draft") !== "approved",
    ).length;

    const sessionIdForPulse = focusSessionId || urlSessionId;
    const durationSeconds =
      meetingSessions.find((s) => s.id === sessionIdForPulse)?.durationSeconds ??
      meetingSessions.find((s) => s.durationSeconds != null)?.durationSeconds ??
      null;
    const pulse = buildValuePulseCopy(durationSeconds, "produce");
    const pulseKey = caseId ? valuePulseStorageKey(caseId, "produce") : null;
    let alreadyPulsed = false;
    try {
      alreadyPulsed = !!(pulseKey && localStorage.getItem(pulseKey) === "1");
    } catch {
      /* ignore */
    }

    if (pulse && !alreadyPulsed && pulseKey) {
      try {
        localStorage.setItem(pulseKey, "1");
      } catch {
        /* ignore */
      }
      toast({
        title: pulse.title,
        description:
          pendingCount > 0
            ? `${pulse.description} ${pendingCount} document${pendingCount === 1 ? "" : "s"} ready to adopt.`
            : pulse.description,
        duration: 7500,
      });
      if (caseId) {
        void apiRequest("POST", "/api/product-insights/value-pulse", {
          caseId,
          kind: "produce",
          meetingDurationSeconds: durationSeconds,
        }).catch(() => undefined);
      }
    } else if (pendingCount > 0) {
      toast({
        title: `${pendingCount} document${pendingCount === 1 ? "" : "s"} ready to adopt`,
        description: "Review each note below, then adopt when you are satisfied.",
        duration: 7000,
      });
    } else {
      toast({
        title: "Documents ready",
        description: "Your session documents are available below.",
        duration: 5000,
      });
    }
  }, [caseData, documents, documentsFetched, documentsFetching, shouldLoadCaseContent, toast, meetingSessions, focusSessionId, urlSessionId, caseId]);

  useEffect(() => {
    if (
      !hasPromptedTimeRecording &&
      caseData?.status === 'review_required' &&
      (caseData?.sourceType === 'audio' || caseData?.sourceType === 'dictation')
    ) {
      localStorage.setItem(timeRecordingKey, 'true');
      setHasPromptedTimeRecording(true);
      const timer = setTimeout(() => {
        setShowTimeRecordingModal(true);
      }, 2000);
      return () => clearTimeout(timer);
    }
  }, [caseData?.status, caseData?.sourceType, hasPromptedTimeRecording, timeRecordingKey]);

  // Mirrors the server's assertSealedConsent candidate filter (server/services/assertSealedConsent.ts)
  // so the UI doesn't show "ready to process" for a log the server will actually reject -
  // e.g. one left over from a previous/different audio recording after a re-process.
  const hasValidConsent = consentLogs.some(log =>
    log.consentGiven === true &&
    !log.consentWithdrawn &&
    log.sealingStatus === 'sealed' &&
    !!log.contentHash &&
    !!log.contentSignature &&
    (!log.audioRecordingId || !audioData?.id || log.audioRecordingId === audioData.id),
  );
  const hasDeclinedConsent = consentLogs.some(log => log.consentGiven === false);
  const isClientMatter = isClientMatterKind(caseData?.matterKind);
  const hasExternalAttendees = !!(caseData as { hasExternalAttendees?: boolean } | undefined)?.hasExternalAttendees;
  const requiresConsentGate = requiresSealedConsentForProcessing(caseData?.matterKind, hasExternalAttendees);
  const needsParticipantConsent = requiresParticipantConsent(caseData?.matterKind, hasExternalAttendees);
  const hasMissingAudio =
    caseData?.sourceType === 'audio' &&
    !audioLoading &&
    !!audioData &&
    !audioData.filePath &&
    !audioData.deletedAt;

  const markCaseAsProcessing = (currentStep: string) => {
    // Cancel any in-flight GET for these keys first - otherwise a request that was
    // already in the air when "Process Case" was clicked can resolve just after this
    // optimistic update and silently overwrite it with the pre-processing snapshot,
    // leaving the "Ready for Processing" card showing until the page is refreshed.
    void queryClient.cancelQueries({ queryKey: [`/api/cases/${caseId}`] });
    void queryClient.cancelQueries({ queryKey: [`/api/cases/${caseId}/processing-status`] });
    queryClient.setQueryData([`/api/cases/${caseId}`], (old: Case | undefined) =>
      old
        ? {
            ...old,
            status: "processing",
            aiProcessingMetadata: {
              ...(typeof old.aiProcessingMetadata === "object" && old.aiProcessingMetadata
                ? (old.aiProcessingMetadata as Record<string, unknown>)
                : {}),
              status: "processing",
              progress: 0,
              currentStep,
              error: undefined,
            },
          }
        : old,
    );
    queryClient.setQueryData([`/api/cases/${caseId}/processing-status`], {
      status: "processing",
      processingMetadata: {
        status: "processing",
        progress: 0,
        currentStep,
      },
    });
    setProcessingEpoch((e) => e + 1);
    const startedAt = Date.now();
    if (caseId) {
      try {
        sessionStorage.setItem(processingStartStorageKey(caseId), String(startedAt));
      } catch {
        /* ignore */
      }
    }
    void queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}`] });
    void queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}/processing-status`] });
  };

  const instructionsReceivedMutation = useMutation({
    mutationFn: async () => apiRequest("POST", `/api/cases/${caseId}/instructions-received`, {}),
    onSuccess: () => {
      toast({
        title: "Instructions received",
        description: "Later meetings are written as a retained client. Notes already on the file are left as they are.",
        duration: 6000,
      });
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}`] });
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}/documents`] });
    },
    onError: (error: any) => {
      toast({ title: "Could not update the matter", description: error.message || "Try again.", variant: "destructive" });
    },
  });

  // Processes one session, for a session added to a matter that was already processed.
  const processSessionMutation = useMutation({
    mutationFn: async (sessionId: string) => apiRequest("POST", `/api/cases/${caseId}/process`, { sessionId }),
    onSuccess: () => {
      toast({ title: "Processing started", description: "This session's documents are being produced.", duration: 6000 });
      markCaseAsProcessing("Queued for processing...");
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}/sessions`] });
    },
    onError: (error: any) => {
      toast({ title: "Processing failed", description: getApiErrorMessage(error, "Failed to process this session. Please try again."), variant: "destructive", duration: 6000 });
    },
  });

  const processAIMutation = useMutation({
    mutationFn: async () => apiRequest("POST", `/api/cases/${caseId}/process`, {}),
    onSuccess: () => {
      toast({ title: "Processing started", description: "Documents are being produced. Progress will update on this page.", duration: 6000 });
      markCaseAsProcessing("Queued for processing...");
    },
    onError: (error: any) => {
      toast({ title: "Processing failed", description: getApiErrorMessage(error, "Failed to process case. Please try again."), variant: "destructive", duration: 6000 });
    },
  });

  const retryProcessingMutation = useMutation({
    mutationFn: async () => apiRequest("POST", `/api/cases/${caseId}/retry-processing`, {}),
    onSuccess: () => {
      toast({ title: "Retry started", description: "Processing has been queued again. Progress will update on this page.", duration: 6000 });
      markCaseAsProcessing("Retrying processing...");
    },
    onError: (error: any) => {
      toast({ title: "Retry failed", description: error.message || "Failed to retry processing.", variant: "destructive", duration: 6000 });
    },
  });

  const processImportMutation = useMutation({
    mutationFn: async (importId: string) => apiRequest("POST", `/api/recall/import/${importId}/process`, {}),
    onSuccess: () => {
      toast({ title: "Processing started", description: "The recording is being transcribed. This may take a few minutes.", duration: 7000 });
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}/live-import`] });
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}`] });
    },
    onError: (error: any) => {
      toast({ title: "Could not start processing", description: error.message || "Please try again.", variant: "destructive" });
    },
  });

  // Confirm verbal consent post-meeting (from missing-consent bot banner — requires importId)
  const confirmBannerConsentMutation = useMutation({
    mutationFn: async () => {
      if (!liveImport?.importId) throw new Error("No import found");
      return apiRequest("PATCH", `/api/recall/import/${liveImport.importId}/consent`, {
        userConfirmsVerbalConsent: true,
        consentSource: 'post_meeting_confirm',
      });
    },
    onSuccess: () => {
      toast({ title: "Consent recorded", description: "Verbal consent has been logged in the audit trail.", duration: 5000 });
      setShowConfirmVerbalConsentDialog(false);
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}/live-import`] });
    },
    onError: (error: any) => {
      toast({ title: "Failed to record consent", description: error.message || "Please try again.", variant: "destructive" });
    },
  });

  // Record verbal consent directly for audio cases (from GDPR banner — no importId needed)
  const recordDirectConsentMutation = useMutation({
    mutationFn: async (consentGiven: boolean) => {
      return apiRequest("POST", `/api/consent`, {
        caseId,
        consentGiven,
        disclaimerScriptVersion: CONSENT_DISCLAIMER_VERSION,
        consentModality: 'verbal_attested',
        disclaimerWordingText: CONSENT_DISCLAIMER_TEXT,
        audioRecordingId: audioData?.id,
      });
    },
    onSuccess: (_data, consentGiven) => {
      toast({
        title: consentGiven ? "Consent recorded" : "Declined recorded",
        description: consentGiven
          ? "Client consent has been logged in the audit trail."
          : "Client's decline has been recorded.",
        duration: 5000,
      });
      setShowConfirmVerbalConsentDialog(false);
      queryClient.invalidateQueries({ queryKey: [`/api/consent/by-case/${caseId}`] });
    },
    onError: (error: any) => {
      toast({ title: "Failed to record consent", description: error.message || "Please try again.", variant: "destructive" });
    },
  });

  // Send consent link from CaseDetail banner
  const sendBannerConsentLinkMutation = useMutation({
    mutationFn: async () => {
      if (!liveImport?.importId) throw new Error("No import found");
      const contact = bannerConsentLinkContact.trim();
      const isEmail = contact.includes("@");
      return apiRequest("POST", `/api/recall/import/${liveImport.importId}/send-consent-link`, {
        ...(isEmail ? { contactEmail: contact } : { contactMobile: contact }),
        contactName: bannerConsentLinkName || undefined,
        source: 'post_meeting_banner',
      });
    },
    onSuccess: () => {
      setBannerConsentLinkSent(true);
      toast({ title: "Consent link sent", description: `A consent confirmation link has been sent to ${bannerConsentLinkContact}.`, duration: 5000 });
    },
    onError: (error: any) => {
      toast({ title: "Failed to send consent link", description: error.message || "Please check the email address and try again.", variant: "destructive" });
    },
  });

  const { markReviewedMutation, archiveMutation } = useCaseActions({
    caseId: caseId!,
    onArchiveSuccess: () => setLocation('/'),
  });

  const [piPackLoading, setPiPackLoading] = useState(false);

  const handlePiPackDownload = async () => {
    if (!caseId || piPackLoading) return;
    setPiPackLoading(true);
    try {
      const response = await fetch(`/api/cases/${caseId}/pi-pack`, { credentials: 'include' });
      if (!response.ok) throw new Error('Failed to fetch PI pack');
      const pack = await response.json();

      const { jsPDF } = await import('jspdf');
      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const pageW = doc.internal.pageSize.getWidth();
      const margin = 18;
      const contentW = pageW - margin * 2;
      let y = margin;

      const addText = (text: string, size: number, bold = false, color: [number, number, number] = [26, 26, 26]) => {
        doc.setFontSize(size);
        doc.setFont('helvetica', bold ? 'bold' : 'normal');
        doc.setTextColor(...color);
        const lines = doc.splitTextToSize(text, contentW);
        if (y + lines.length * size * 0.35 > doc.internal.pageSize.getHeight() - margin) {
          doc.addPage();
          y = margin;
        }
        doc.text(lines, margin, y);
        y += lines.length * size * 0.45 + 2;
      };

      const addLine = () => {
        doc.setDrawColor(200, 190, 180);
        doc.line(margin, y, pageW - margin, y);
        y += 4;
      };

      // Header
      doc.setFillColor(139, 69, 19);
      doc.rect(0, 0, pageW, 12, 'F');
      doc.setFontSize(8);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(255, 255, 255);
      doc.text('PI DEFENCE PACK - CONFIDENTIAL', margin, 8);
      doc.text(`Produced: ${new Date(pack.generatedAt).toLocaleDateString('en-GB')}`, pageW - margin, 8, { align: 'right' });
      y = 20;

      addText('PI DEFENCE PACK', 18, true, [139, 69, 19]);
      addText(pack.matter.title, 14, true);
      if (pack.firm?.firmName) addText(pack.firm.firmName, 10, false, [100, 90, 80]);
      y += 3;
      addLine();

      addText('Matter Details', 12, true);
      if (pack.matter.matterReference) addText(`Reference: ${pack.matter.matterReference}`, 9);
      if (pack.matter.practiceArea) addText(`Practice area: ${pack.matter.practiceArea.replace(/_/g, ' ')}`, 9);
      if (pack.matter.clientName) addText(`Client: ${pack.matter.clientName}`, 9);
      if (pack.matter.createdAt) addText(`Matter opened: ${new Date(pack.matter.createdAt).toLocaleDateString('en-GB')}`, 9);
      if (pack.matter.riskLevel) addText(`AML risk: ${pack.matter.riskLevel.toUpperCase()}`, 9);
      y += 2; addLine();

      addText('Sessions', 12, true);
      for (const s of pack.sessions) {
        const label = `${s.recordingType?.replace(/_/g, ' ') ?? 'Session'}${s.sessionTitle ? ` - ${s.sessionTitle}` : ''}`;
        const when = s.startedAt ? new Date(s.startedAt).toLocaleDateString('en-GB') : 'Date not recorded';
        addText(`${when}: ${label}`, 9);
      }
      if (pack.sessions.length === 0) addText('No sessions recorded.', 9, false, [120, 110, 100]);
      y += 2; addLine();

      addText('Consent', 12, true);
      for (const c of pack.consentLog) {
        addText(`${c.consentGiven ? 'Consent given' : 'Consent not given'} (${c.consentModality ?? 'verbal'}) - ${c.consentTimestamp ? new Date(c.consentTimestamp).toLocaleDateString('en-GB') : 'Date not recorded'}`, 9);
      }
      if (pack.consentLog.length === 0) addText('No consent log entries.', 9, false, [120, 110, 100]);
      y += 2; addLine();

      if (pack.paymentSafety) {
        const ps = pack.paymentSafety;
        const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString('en-GB') : null);
        addText('Payment Fraud Warnings', 12, true);
        if (ps.careLetterWarningIncluded) {
          addText(`Payment fraud warning included in client care letter created ${fmt(ps.careLetterCreatedAt) ?? 'date unknown'}.`, 9);
          addText(
            ps.careLetterAcknowledgedAt
              ? `Client acknowledged the letter on ${fmt(ps.careLetterAcknowledgedAt)}${ps.careLetterAcknowledgedByEmail ? ` (${ps.careLetterAcknowledgedByEmail})` : ''}.`
              : 'Client has not acknowledged the letter.',
            9,
          );
        } else {
          addText('No payment fraud warning found in a client care letter on this matter.', 9, false, [120, 110, 100]);
        }
        for (const m of ps.secureMessages ?? []) {
          addText(`Secure message to ${m.recipientName} sent ${fmt(m.sentAt) ?? 'date unknown'} - ${m.lastOpenedAt ? `opened after SMS verification (${m.openCount} view${m.openCount === 1 ? '' : 's'}, last ${fmt(m.lastOpenedAt)})` : 'not yet opened'}.`, 9);
        }
        y += 2; addLine();
      }

      addText('Documents', 12, true);
      for (const d of pack.documents) {
        addText(`${d.type?.replace(/_/g, ' ') ?? 'Document'} - created ${d.createdAt ? new Date(d.createdAt).toLocaleDateString('en-GB') : 'unknown'}`, 9);
      }
      if (pack.documents.length === 0) addText('No documents on record.', 9, false, [120, 110, 100]);
      y += 2; addLine();

      addText('Audit Highlights', 12, true);
      for (const a of pack.auditHighlights.slice(0, 20)) {
        addText(`${a.timestamp ? new Date(a.timestamp).toLocaleDateString('en-GB') : ''} - ${a.eventType ?? ''}: ${a.description ?? ''}`, 8, false, [80, 70, 60]);
      }
      y += 4;
      addLine();

      addText(pack.disclaimer, 8, false, [120, 110, 100]);

      doc.save(`PI-Defence-Pack-${pack.matter.title.replace(/[^a-zA-Z0-9]/g, '-')}.pdf`);
    } catch (err: any) {
      console.error('PI pack error:', err);
    } finally {
      setPiPackLoading(false);
    }
  };

  const recordConflictCheckMutation = useMutation({
    mutationFn: async () => {
      return apiRequest("POST", `/api/cases/${caseId}/conflict-check`, {
        outcome: conflictCheckOutcome,
        notes: conflictCheckNotes || undefined,
        datePerformed: new Date().toISOString(),
      });
    },
    onSuccess: () => {
      toast({ title: "Conflict check recorded", description: "The conflict of interest check has been recorded.", duration: 4000 });
      setShowConflictCheckDialog(false);
      setConflictCheckNotes("");
      setConflictCheckOutcome("no_conflict");
      queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}/sra-readiness`] });
    },
    onError: (error: any) => {
      toast({ title: "Failed to record conflict check", description: error.message || "Please try again.", variant: "destructive" });
    },
  });

  const compileSraReport = async () => {
    if (!caseId || isCompilingReport) return;
    setIsCompilingReport(true);
    try {
      const res = await fetch(`/api/cases/${caseId}/sra-report`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
      });
      if (!res.ok) throw new Error(await res.text());
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `SRA-Matter-Report-${caseId}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast({ title: "Report compiled", description: "SRA Matter Report has been downloaded.", duration: 5000 });
    } catch (err: any) {
      toast({ title: "Report failed", description: err.message || "Could not compile report.", variant: "destructive", duration: 6000 });
    } finally {
      setIsCompilingReport(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex min-h-screen bg-background">
        <div className="hidden lg:flex w-[220px] shrink-0 border-r border-border bg-muted/20 flex-col h-screen sticky top-16 overflow-y-auto">
          <div className="px-4 pt-4 pb-3 space-y-3">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-3 w-20" />
          </div>
          <div className="px-2 py-3 space-y-1">
            {[...Array(7)].map((_, i) => <Skeleton key={i} className="h-9 w-full rounded-md" />)}
          </div>
        </div>
        <main className="flex-1 min-w-0 px-8 py-8 space-y-6">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-[400px] w-full rounded-lg" />
        </main>
      </div>
    );
  }

  if (error || !caseData) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center space-y-4">
          <p className="text-muted-foreground">Case not found</p>
          <Button variant="ghost" onClick={() => setLocation('/')} className="gap-2" data-testid="button-back-to-dashboard">
            <ArrowLeft className="w-4 h-4" /> Back to Dashboard
          </Button>
        </div>
      </div>
    );
  }

  const riskColors: Record<string, string> = {
    high: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300',
    medium: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300',
    low: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300',
  };

  // Chronological session order (oldest = 1) for orientation labels like "1/3"
  const sessionsChronological = [...meetingSessions].sort(
    (a, b) => new Date(a.startedAt ?? 0).getTime() - new Date(b.startedAt ?? 0).getTime(),
  );
  const sessionTotal = sessionsChronological.length;
  const activeSessionId =
    focusSessionId ||
    urlSessionId ||
    sessionsChronological[sessionTotal - 1]?.id ||
    null;
  const activeSessionIndex = activeSessionId
    ? sessionsChronological.findIndex((s) => s.id === activeSessionId) + 1
    : 0;
  const activeSession =
    activeSessionIndex > 0 ? sessionsChronological[activeSessionIndex - 1] : null;
  const activeSessionLabel = activeSession
    ? activeSession.sessionTitle ||
      RECORDING_TYPE_LABELS[activeSession.recordingType as RecordingType] ||
      activeSession.recordingType
    : null;

  // Meetings as the obligations list names them, oldest first: "Quick Record, 10 Dec".
  const obligationMeetings = sessionsChronological.map((session) => {
    const name =
      session.sessionTitle ||
      RECORDING_TYPE_LABELS[session.recordingType as RecordingType] ||
      session.recordingType ||
      "Meeting";
    return {
      id: session.id,
      label: session.startedAt ? `${name}, ${format(new Date(session.startedAt), "d MMM")}` : name,
    };
  });

  const handleHearIt = (item: ObligationItem) => {
    if (typeof item.sourceStartMs !== "number") return;
    const sessionId = item.meetingSessionId ?? null;
    if (sessionId && sessionId !== viewedSessionId) setFocusSessionId(sessionId);
    setPendingHear({ sessionId, ms: item.sourceStartMs });
  };

  const notesCount = quickNotes.length + handwrittenNotes.length + (caseData.textNotes?.trim() ? 1 : 0);

  type CaseNavItem = {
    id: CaseSection;
    label: string;
    icon: typeof FileText;
    badge?: ReactNode;
    /** Needs action (outstanding undertaking, hold). Only these get a red dot when the menu is collapsed. */
    alert?: boolean;
    show?: boolean;
  };

  // Day-to-day first — review loop, recordings, billing, notes
  const primaryNavItems: CaseNavItem[] = [
    {
      id: 'documents', label: NAV_LABELS.documents, icon: FileText,
      badge: isDemoJustRevealed
        ? <Badge variant="secondary" className="text-[10px] h-4 px-1 no-default-hover-elevate no-default-active-elevate animate-pulse">2</Badge>
        : undefined,
    },
    {
      id: 'sessions', label: NAV_LABELS.sessions, icon: CalendarClock,
      badge: sessionTotal > 0
        ? (
          <Badge
            variant="secondary"
            className="text-[10px] h-4 px-1 no-default-hover-elevate no-default-active-elevate"
            data-testid="badge-session-position-nav"
          >
            {activeSessionIndex > 0 ? `${activeSessionIndex}/${sessionTotal}` : sessionTotal}
          </Badge>
        )
        : undefined,
    },
    {
      id: 'time', label: NAV_LABELS.time, icon: Clock,
      badge: totalTimeLabel
        ? <Badge variant="secondary" className="text-[10px] h-4 px-1 no-default-hover-elevate no-default-active-elevate">{totalTimeLabel}</Badge>
        : undefined,
    },
    {
      id: 'notes', label: NAV_LABELS.notes, icon: MessageSquarePlus,
      badge: notesCount > 0
        ? <Badge variant="secondary" className="text-[10px] h-4 px-1 no-default-hover-elevate no-default-active-elevate">{notesCount}</Badge>
        : undefined,
    },
    {
      id: 'linked-calls',
      label: NAV_LABELS["linked-calls"],
      icon: Phone,
      show: linkedDictations.length > 0,
      badge: linkedDictations.length > 0
        ? <Badge variant="secondary" className="text-[10px] h-4 px-1 no-default-hover-elevate no-default-active-elevate">{linkedDictations.length}</Badge>
        : undefined,
    },
    { id: 'briefing', label: NAV_LABELS.briefing, icon: Sparkles },
  ].filter(item => item.show !== false);

  // Less frequent matter admin — still above Compliance
  const secondaryNavItems: CaseNavItem[] = [
    {
      id: 'obligations', label: NAV_LABELS.obligations, icon: ListChecks,
      badge: pendingObligationsCount > 0
        ? <Badge variant="secondary" className="text-[10px] h-4 px-1 no-default-hover-elevate no-default-active-elevate">{pendingObligationsCount}</Badge>
        : undefined,
    },
    {
      id: 'undertakings', label: NAV_LABELS.undertakings, icon: Shield,
      alert: outstandingUndertakingsCount > 0,
      badge: outstandingUndertakingsCount > 0
        ? <Badge variant="destructive" className="text-[10px] h-4 px-1 no-default-hover-elevate no-default-active-elevate">{outstandingUndertakingsCount}</Badge>
        : undefined,
    },
    { id: 'external-refs', label: NAV_LABELS["external-refs"], icon: FileText, show: externalReferencesVisible },
  ].filter(item => item.show !== false);

  const complianceNavItems: CaseNavItem[] = [
    { id: 'consent', label: NAV_LABELS.consent, icon: Shield, show: requiresConsentGate && caseData.sourceType === 'audio' },
    {
      id: 'compliance', label: NAV_LABELS.compliance, icon: ShieldCheck,
      show: amlComplianceVisible,
      badge: caseData.riskLevel
        ? <Badge className={cn("text-[10px] h-4 px-1 no-default-hover-elevate no-default-active-elevate", riskColors[caseData.riskLevel] || '')}>{(caseData.riskLevel as string).toUpperCase()}</Badge>
        : undefined,
    },
    { id: 'supervision', label: NAV_LABELS.supervision, icon: ShieldCheck, show: supervisionVisible },
    {
      id: 'litigation-hold',
      label: NAV_LABELS["litigation-hold"],
      icon: Lock,
      alert: !!caseData.litigationHold,
      badge: caseData.litigationHold
        ? <Badge variant="destructive" className="text-[10px] h-4 px-1 no-default-hover-elevate no-default-active-elevate">Hold</Badge>
        : undefined,
    },
    { id: 'activity', label: NAV_LABELS.activity, icon: Calendar },
    { id: 'sharing', label: NAV_LABELS.sharing, icon: Share2 },
    { id: 'audit', label: NAV_LABELS.audit, icon: ScrollText },
  ].filter(item => item.show !== false);

  const NavItem = ({ item, isCompliance = false }: { item: CaseNavItem; isCompliance?: boolean }) => {
    const isActive = activeSection === item.id;
    const Icon = item.icon;
    const fullLabel = SECTION_LABELS[item.id];
    return (
      <button
        key={item.id}
        onClick={() => {
          setActiveSection(item.id);
          if (item.id === 'compliance') setAutoOpenComplianceNote(0);
          if (item.id === 'documents' && isDemoJustRevealed) {
            setIsDemoJustRevealed(false);
            setShowDemoJustProducedBadge(true);
          }
        }}
        title={sidebarCollapsed ? fullLabel : fullLabel !== item.label ? fullLabel : undefined}
        className={cn(
          "relative w-full flex items-center rounded-md text-sm transition-colors duration-150 text-left group",
          sidebarCollapsed ? "justify-center px-2 py-2.5" : "gap-2.5 px-3 py-2",
          isActive
            ? "bg-accent/10 text-accent font-medium"
            : "text-foreground/70 hover:text-foreground hover-elevate"
        )}
        data-testid={`nav-${item.id}`}
        aria-label={fullLabel}
      >
        {isActive && (
          <span className={cn(
            "absolute top-1/2 -translate-y-1/2 w-0.5 h-5 bg-accent rounded-r",
            sidebarCollapsed ? "left-0" : "left-0",
          )} />
        )}
        <Icon className={cn("w-4 h-4 shrink-0", isCompliance && !isActive ? "text-muted-foreground" : isActive ? "text-accent" : "text-muted-foreground group-hover:text-foreground")} />
        {!sidebarCollapsed && <span className="flex-1 truncate text-xs">{item.label}</span>}
        {!sidebarCollapsed && item.badge}
        {sidebarCollapsed && item.alert && (
          <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-destructive" aria-hidden />
        )}
      </button>
    );
  };

  const NavGroupLabel = ({ collapsedIcon: CollapsedIcon, label, showCollapsedIcon = true }: {
    collapsedIcon: typeof ShieldCheck;
    label: string;
    showCollapsedIcon?: boolean;
  }) => (
    <div className={cn("pt-3 pb-1", sidebarCollapsed ? "px-1 flex justify-center" : "px-3")}>
      {sidebarCollapsed ? (
        showCollapsedIcon ? (
          <CollapsedIcon className="w-3.5 h-3.5 text-muted-foreground" aria-label={label} />
        ) : (
          <span className="block w-6 border-t border-border" aria-label={label} />
        )
      ) : (
        <div className="flex items-center gap-1.5">
          <CollapsedIcon className="w-3 h-3 text-muted-foreground" />
          <p className="text-[10px] uppercase tracking-widest text-muted-foreground font-medium">{label}</p>
        </div>
      )}
    </div>
  );

  const showAudioPlayer = caseData.sourceType === 'audio' && (audioData?.filePath || audioData?.deletedAt);

  const sharedCaseActionsGroup = (
    <div className="flex items-center gap-2">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" className="gap-1.5" data-testid="button-case-actions">
            <MoreVertical className="w-3.5 h-3.5" />
            Matter actions
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuItem onClick={() => setLocation(buildCapturePath({ mode: "join", caseId }))} data-testid="button-join-with-bot">
            <Video className="w-4 h-4 mr-2" />
            Join with LegalNote
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={toggleFocusMode} data-testid="action-focus-mode">
            <Focus className="w-4 h-4 mr-2" />
            {isFocusMode ? "Exit Focus Mode" : "Focus Mode"}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setShowPriorityModal(true)} data-testid="action-set-priority">
            <AlertCircle className="w-4 h-4 mr-2" />
            Set Priority / Deadline
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setLocation(buildCapturePath({ mode: "phone", caseId }))} data-testid="action-log-call">
            <Phone className="w-4 h-4 mr-2" />
            Log a Phone Call
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setLocation(buildCapturePath({ mode: "import", caseId }))} data-testid="action-import-recording">
            <Video className="w-4 h-4 mr-2" />
            Import Recording
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setLocation(buildCapturePath({ mode: "transcript", caseId }))} data-testid="action-upload-transcript">
            <FileText className="w-4 h-4 mr-2" />
            Upload Transcript
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setShowShareModal(true)} data-testid="action-share">
            <Share2 className="w-4 h-4 mr-2" />
            Secure Share
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => markReviewedMutation.mutate(!caseData.reviewed)} data-testid="action-mark-reviewed">
            <Eye className="w-4 h-4 mr-2" />
            {caseData.reviewed ? "Unmark as Reviewed" : "Mark as Reviewed"}
          </DropdownMenuItem>
          {piDefencePackVisible && (
            <DropdownMenuItem onClick={handlePiPackDownload} disabled={piPackLoading} data-testid="action-pi-pack">
              {piPackLoading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <FileCheck className="w-4 h-4 mr-2" />}
              PI Defence Pack
            </DropdownMenuItem>
          )}
          {caseHandoverVisible && (
            <DropdownMenuItem onClick={() => setShowHandoverModal(true)} data-testid="action-handover">
              <ArrowRightLeft className="w-4 h-4 mr-2" />
              Handover Case
            </DropdownMenuItem>
          )}
          {isClientMatterKind(caseData?.matterKind) && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => setShowConflictCheckDialog(true)} data-testid="action-record-conflict-check">
                <Shield className="w-4 h-4 mr-2" />
                {caseData.conflictCheckCompleted ? "Conflict check (completed)" : "Record conflict check"}
              </DropdownMenuItem>
              {caseData.clientCareLetterId ? (
                <DropdownMenuItem
                  onClick={() => setShowSendCareLetterDialog(true)}
                  disabled={!!caseData.clientCareLetterSentAt}
                  data-testid="action-send-care-letter"
                >
                  <Send className="w-4 h-4 mr-2" />
                  {caseData.clientCareLetterSentAt ? "Client care letter sent" : "Send client care letter"}
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem onClick={() => setShowCareLetterModal(true)} data-testid="action-generate-care-letter">
                  <FileText className="w-4 h-4 mr-2" />
                  Generate client care letter
                </DropdownMenuItem>
              )}
            </>
          )}
          {sraReadinessVisible && isClientMatterKind(caseData?.matterKind) && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => setShowSraReportModal(true)} data-testid="action-sra-report">
                <ShieldCheck className="w-4 h-4 mr-2" />
                Prepare SRA Matter Report
              </DropdownMenuItem>
            </>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => archiveMutation.mutate(true)} className="text-destructive focus:text-destructive" data-testid="action-archive">
            <Archive className="w-4 h-4 mr-2" />
            Archive matter
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );

  const sectionActions: Partial<Record<CaseSection, ReactNode>> = {
    documents: sharedCaseActionsGroup,
    obligations: sharedCaseActionsGroup,
    briefing: sharedCaseActionsGroup,
    compliance: sharedCaseActionsGroup,
    consent: sharedCaseActionsGroup,
    supervision: sharedCaseActionsGroup,
    "litigation-hold": sharedCaseActionsGroup,
    activity: sharedCaseActionsGroup,
    sharing: sharedCaseActionsGroup,
    audit: sharedCaseActionsGroup,
    "external-refs": sharedCaseActionsGroup,
    undertakings: sharedCaseActionsGroup,
    "linked-calls": sharedCaseActionsGroup,
    sessions: (
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          onClick={() => setLocation(buildCapturePath({ mode: "transcript", caseId }))}
          className="gap-1.5"
          data-testid="button-upload-transcript-session"
        >
          <FileText className="w-3.5 h-3.5" />
          Upload Transcript
        </Button>
        <Button
          size="sm"
          onClick={() => setLocation(buildCapturePath({ mode: "record", caseId }))}
          className="gap-1.5"
          data-testid="button-record-new-session"
        >
          <Mic className="w-3.5 h-3.5" />
          Record New Session
        </Button>
      </div>
    ),
    time: (
      <Button variant="outline" size="sm" onClick={() => setShowTimeRecordingModal(true)} className="gap-1.5" data-testid="button-record-time-top">
        <Clock className="w-3.5 h-3.5" />
        Record Time
      </Button>
    ),
    notes: (
      <Button variant="outline" size="sm" onClick={() => setShowAddNoteModal(true)} className="gap-1.5" data-testid="button-add-note-top">
        <Plus className="w-3.5 h-3.5" />
        Add Note
      </Button>
    ),
  };

  return (
    <div className={cn(
      "flex bg-background overflow-x-hidden",
      isFocusMode
        ? "min-h-screen"
        : "h-[calc(100dvh-4rem-env(safe-area-inset-top,0px))] max-lg:h-[calc(100dvh-4rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))]",
    )}>
      {isFocusMode && (
        <div className="fixed top-4 right-4 z-[200]">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="icon"
                onClick={exitFocusMode}
                className="h-9 w-9 bg-background/75 backdrop-blur-sm border-border/50 text-muted-foreground hover:text-foreground shadow-sm"
                data-testid="button-exit-focus-mode"
                aria-label="Exit Focus Mode"
              >
                <Minimize2 className="w-4 h-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Exit Focus Mode (Esc)</TooltipContent>
          </Tooltip>
        </div>
      )}

      {/* ── Left Panel ── */}
      {!isFocusMode && (
        <aside
          className={cn(
            "hidden lg:flex shrink-0 border-r border-border bg-muted/20 flex-col sticky top-0 self-start h-[calc(100dvh-4rem-env(safe-area-inset-top,0px))] overflow-y-auto z-40 transition-[width] duration-200",
            sidebarCollapsed ? "w-14" : "w-[220px]",
          )}
          data-testid="case-side-nav"
        >
          {/* Back link + collapse toggle */}
          <div className={cn("pt-4 pb-2 flex items-center", sidebarCollapsed ? "px-1.5 flex-col gap-1" : "px-4 justify-between gap-2")}>
            {!sidebarCollapsed && (
              <button
                onClick={() => setLocation('/')}
                className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors duration-150"
                data-testid="link-back-all-cases"
              >
                <ArrowLeft className="w-3 h-3" />
                All matters
              </button>
            )}
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 shrink-0"
              onClick={toggleSidebarCollapsed}
              title={sidebarCollapsed ? "Expand menu" : "Collapse menu"}
              data-testid="button-toggle-case-sidebar"
            >
              {sidebarCollapsed ? <ChevronsRight className="w-4 h-4" /> : <ChevronsLeft className="w-4 h-4" />}
            </Button>
          </div>

          {/* Case / session identity */}
          {!sidebarCollapsed && (
          <div className="px-4 pb-4 border-b border-border">
            {sessionTotal > 0 && (
              <p
                className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground mb-1"
                data-testid="text-session-position-panel"
              >
                {activeSessionIndex > 0
                  ? `Session ${activeSessionIndex} of ${sessionTotal}`
                  : `${sessionTotal} session${sessionTotal === 1 ? '' : 's'}`}
              </p>
            )}
            <h1 className="font-semibold text-sm leading-snug text-foreground mb-1 line-clamp-2" data-testid="text-case-title-panel">
              {activeSessionLabel || caseData.title}
            </h1>
            {activeSession?.startedAt && (
              <p className="text-xs text-muted-foreground mb-1" data-testid="text-session-date-panel">
                {format(new Date(activeSession.startedAt), "d MMM yyyy")}
                {activeSession.durationSeconds != null && (
                  <span className="ml-1.5">
                    · {Math.floor(activeSession.durationSeconds / 60)}m {activeSession.durationSeconds % 60}s
                  </span>
                )}
              </p>
            )}
            {activeSessionLabel && activeSessionLabel !== caseData.title && (
              <p className="text-[11px] text-muted-foreground/80 whitespace-normal break-words mb-1" data-testid="text-matter-title-panel">
                {caseData.title}
              </p>
            )}
            {caseData.clientId ? (
              <button
                className="text-xs text-muted-foreground hover:text-foreground transition-colors duration-150 text-left truncate max-w-full block"
                onClick={() => setLocation(`/clients/${caseData.clientId}`)}
                data-testid="link-client-profile"
              >
                {caseData.clientName}
              </button>
            ) : (
              <p className="text-xs text-muted-foreground truncate">{caseData.clientName}</p>
            )}
            {caseData.matterKind && !isClientMatterKind(caseData.matterKind) && (
              <Badge variant="outline" className="text-[10px] mt-1 no-default-hover-elevate no-default-active-elevate" data-testid="badge-matter-kind">
                {hasExternalAttendees ? "Non-client · external attendees" : "Non-client meeting"}
              </Badge>
            )}
            {isClientMatter && (
              <Badge variant="outline" className="text-[10px] mt-1 no-default-hover-elevate no-default-active-elevate" data-testid="badge-instruction-status">
                {caseData.instructionStatus === "enquiry" ? "Enquiry" : "Instructed"}
              </Badge>
            )}
            {caseData.matterReference && (
              <p className="text-xs text-muted-foreground font-mono mt-0.5 truncate" data-testid="text-matter-ref-panel">
                {caseData.matterReference}
              </p>
            )}
            <div className="flex flex-wrap gap-1 mt-2">
              {amlComplianceVisible && caseData.riskLevel && (
                <Badge className={cn("text-[10px] no-default-hover-elevate no-default-active-elevate", riskColors[caseData.riskLevel] || '')} data-testid="badge-risk-panel">
                  {(caseData.riskLevel as string).toUpperCase()} RISK
                </Badge>
              )}
              {activeSession ? (
                <Badge
                  variant={
                    activeSession.status === "completed"
                      ? "default"
                      : activeSession.status === "failed"
                        ? "destructive"
                        : "secondary"
                  }
                  className="text-[10px] no-default-hover-elevate no-default-active-elevate"
                  data-testid="badge-status-panel"
                >
                  {toTitleCase(activeSession.status)}
                </Badge>
              ) : (
                <Badge variant="secondary" className="text-[10px] no-default-hover-elevate no-default-active-elevate" data-testid="badge-status-panel">
                  {caseData.status === 'review_required' ? 'For Review'
                    : caseData.status === 'completed' ? 'Completed'
                    : caseData.status === 'processing' ? 'Processing'
                    : caseData.status === 'failed' ? 'Failed'
                    : 'Pending'}
                </Badge>
              )}
              {sraReadinessVisible && !readinessLoading && sraReadiness && (
                <button
                  onClick={() => setShowReadinessPanel(prev => !prev)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium border transition-colors duration-150",
                    sraReadiness.overall === "green" && "bg-green-100 text-green-800 border-green-300 dark:bg-green-900/30 dark:text-green-300 dark:border-green-700",
                    sraReadiness.overall === "amber" && "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-900/30 dark:text-amber-300 dark:border-amber-700",
                    sraReadiness.overall === "red" && "bg-red-100 text-red-800 border-red-300 dark:bg-red-900/30 dark:text-red-300 dark:border-red-700",
                  )}
                  data-testid="badge-sra-readiness"
                >
                  <ShieldCheck className="w-2.5 h-2.5" />
                  {sraReadiness.overall === "green"
                    ? "SRA Ready"
                    : sraReadiness.overall === "amber"
                    ? `SRA Amber (${sraReadiness.outstandingCount})`
                    : `SRA Attention (${sraReadiness.outstandingCount})`}
                </button>
              )}
              {caseData.litigationHold && (
                <Badge
                  variant="destructive"
                  className="gap-1 bg-red-600 hover:bg-red-700 dark:bg-red-800"
                  data-testid="badge-litigation-hold"
                >
                  <Lock className="w-3 h-3" />
                  LITIGATION HOLD
                </Badge>
              )}
            </div>
            {sraReadinessVisible && showReadinessPanel && sraReadiness && (
              <div className="mt-3 rounded-md border border-border bg-background p-3 space-y-2" data-testid="panel-sra-readiness">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-semibold text-foreground uppercase tracking-wide">Compliance Readiness</p>
                  <button onClick={() => setShowReadinessPanel(false)} className="text-muted-foreground hover:text-foreground" data-testid="button-close-readiness-panel">
                    <X className="w-3 h-3" />
                  </button>
                </div>
                {sraReadiness.criteria.map((c) => (
                  <div key={c.key} className="flex items-start gap-2" data-testid={`readiness-criterion-${c.key}`}>
                    <span className={cn(
                      "mt-0.5 w-2 h-2 rounded-full shrink-0",
                      c.status === "green" && "bg-green-500",
                      c.status === "amber" && "bg-amber-500",
                      c.status === "red" && "bg-red-500",
                    )} />
                    <div className="min-w-0 flex-1">
                      <p className="text-[10px] font-medium text-foreground leading-tight">{c.label}</p>
                      <p className="text-[10px] text-muted-foreground leading-tight">{c.detail}</p>
                      {c.sraRef && (
                        <p className="text-[9px] text-muted-foreground/70 leading-tight mt-0.5 font-mono">{c.sraRef}</p>
                      )}
                      {c.externalNote && c.status !== "green" && (
                        <p className="text-[9px] text-muted-foreground/60 leading-tight mt-0.5 italic">{c.externalNote}</p>
                      )}
                      {c.status !== "green" && c.key === "conflict_check" && (
                        <button
                          onClick={() => { setShowReadinessPanel(false); setShowConflictCheckDialog(true); }}
                          className="mt-1 text-[9px] font-medium text-accent underline-offset-2 underline"
                          data-testid="link-readiness-action-conflict-check"
                        >
                          Record conflict check
                        </button>
                      )}
                      {c.status !== "green" && c.actionRoute && c.key !== "conflict_check" && (
                        <a
                          href={c.actionRoute}
                          className="mt-1 inline-block text-[9px] font-medium text-accent underline-offset-2 underline"
                          data-testid={`link-readiness-action-${c.key}`}
                        >
                          Go to {c.label.toLowerCase()}
                        </a>
                      )}
                    </div>
                  </div>
                ))}
                {sraReadiness.disclaimer && (
                  <p className="text-[9px] text-muted-foreground/60 leading-tight pt-1 border-t border-border" data-testid="text-readiness-disclaimer">
                    {sraReadiness.disclaimer}
                  </p>
                )}
                <button
                  onClick={() => { setShowReadinessPanel(false); setShowSraReportModal(true); }}
                  className="mt-1 w-full flex items-center justify-center gap-1.5 text-[10px] font-medium text-accent hover:text-accent/80 transition-colors duration-150 py-1"
                  data-testid="button-open-report-modal-from-panel"
                >
                  <FileText className="w-3 h-3" />
                  Prepare SRA Matter Report
                </button>
              </div>
            )}
          </div>
          )}

          {/* Matter nav — day-to-day first, then more, then compliance */}
          <nav className={cn("flex-1 py-2 space-y-0.5", sidebarCollapsed ? "px-1" : "px-2")} aria-label="Matter sections">
            {!sidebarCollapsed && (
              <div className="px-3 pb-1">
                <p className="text-[10px] uppercase tracking-widest text-muted-foreground font-medium">Day to day</p>
              </div>
            )}
            {primaryNavItems.map(item => <NavItem key={item.id} item={item} />)}

            {secondaryNavItems.length > 0 && (
              <>
                <NavGroupLabel collapsedIcon={ListChecks} label="More" showCollapsedIcon={false} />
                {secondaryNavItems.map(item => <NavItem key={item.id} item={item} />)}
              </>
            )}

            <NavGroupLabel collapsedIcon={ShieldCheck} label="Compliance" />
            {complianceNavItems.map(item => <NavItem key={item.id} item={item} isCompliance />)}
          </nav>

          {/* Bottom actions */}
          <div className={cn("border-t border-border space-y-1.5", sidebarCollapsed ? "p-1.5" : "p-3")}>
            <Button
              variant="ghost"
              size="sm"
              className={cn("gap-2 text-xs", sidebarCollapsed ? "w-full justify-center px-0" : "w-full justify-start")}
              onClick={() => setShowTimeRecordingModal(true)}
              title="Log Time"
              data-testid="button-log-time-panel"
            >
              <Clock className="w-3.5 h-3.5" />
              {!sidebarCollapsed && "Log Time"}
            </Button>
          </div>
        </aside>
      )}

      {/* ── Main Content ── */}
      <main className="flex-1 min-w-0 flex flex-col overflow-y-auto overflow-x-hidden">

        {/* Mobile section menu — full list; replaces hard-to-discover horizontal scroller */}
        <div className="lg:hidden sticky top-0 z-30 bg-background/95 backdrop-blur-sm border-b border-border px-4 py-2">
          <DropdownMenu open={mobileSectionMenuOpen} onOpenChange={setMobileSectionMenuOpen}>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                className="w-full justify-between gap-2"
                data-testid="button-mobile-section-menu"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Menu className="w-4 h-4 shrink-0" />
                  <span className="truncate">{SECTION_LABELS[activeSection]}</span>
                </span>
                <ChevronDown className="w-4 h-4 shrink-0 text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-[min(100vw-2rem,20rem)] max-h-[70vh] overflow-y-auto">
              <div className="px-2 py-1.5 text-[10px] uppercase tracking-widest text-muted-foreground font-medium">
                Day to day
              </div>
              {primaryNavItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeSection === item.id;
                return (
                  <DropdownMenuItem
                    key={item.id}
                    onClick={() => {
                      setActiveSection(item.id);
                      setMobileSectionMenuOpen(false);
                      if (item.id === 'documents' && isDemoJustRevealed) {
                        setIsDemoJustRevealed(false);
                        setShowDemoJustProducedBadge(true);
                      }
                    }}
                    className={cn(isActive && "bg-accent/20")}
                    data-testid={`mobile-nav-${item.id}`}
                  >
                    <Icon className="w-4 h-4 mr-2 shrink-0" />
                    <span className="flex-1 truncate">{SECTION_LABELS[item.id]}</span>
                    {item.badge}
                  </DropdownMenuItem>
                );
              })}
              {secondaryNavItems.length > 0 && (
                <>
                  <DropdownMenuSeparator />
                  <div className="px-2 py-1.5 text-[10px] uppercase tracking-widest text-muted-foreground font-medium">
                    More
                  </div>
                  {secondaryNavItems.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeSection === item.id;
                    return (
                      <DropdownMenuItem
                        key={item.id}
                        onClick={() => {
                          setActiveSection(item.id);
                          setMobileSectionMenuOpen(false);
                        }}
                        className={cn(isActive && "bg-accent/20")}
                        data-testid={`mobile-nav-${item.id}`}
                      >
                        <Icon className="w-4 h-4 mr-2 shrink-0" />
                        <span className="flex-1 truncate">{SECTION_LABELS[item.id]}</span>
                        {item.badge}
                      </DropdownMenuItem>
                    );
                  })}
                </>
              )}
              {complianceNavItems.length > 0 && (
                <>
                  <DropdownMenuSeparator />
                  <div className="px-2 py-1.5 text-[10px] uppercase tracking-widest text-muted-foreground font-medium">
                    Compliance
                  </div>
                </>
              )}
              {complianceNavItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeSection === item.id;
                return (
                  <DropdownMenuItem
                    key={item.id}
                    onClick={() => {
                      setActiveSection(item.id);
                      setMobileSectionMenuOpen(false);
                      if (item.id === 'compliance') setAutoOpenComplianceNote(0);
                    }}
                    className={cn(isActive && "bg-accent/20")}
                    data-testid={`mobile-nav-${item.id}`}
                  >
                    <Icon className="w-4 h-4 mr-2 shrink-0" />
                    <span className="flex-1 truncate">{SECTION_LABELS[item.id]}</span>
                    {item.badge}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* Section top bar */}
        <div className="sticky top-0 z-20 bg-background/95 backdrop-blur-sm border-b border-border h-14 flex items-center px-6 lg:px-8 gap-4 shrink-0">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <h2 className="font-semibold text-sm text-foreground truncate">
              {SECTION_LABELS[activeSection]}
            </h2>
            {activeSession && sessionTotal > 0 && (activeSection === 'documents' || activeSection === 'sessions' || activeSection === 'consent') && (
              <span
                className="text-xs text-muted-foreground font-normal truncate"
                data-testid="text-section-session-context"
              >
                · Session {activeSessionIndex} of {sessionTotal}
                {activeSessionLabel ? ` · ${activeSessionLabel}` : ''}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {sectionActions[activeSection]}
          </div>
        </div>

        {/* Persistent elements */}
        <div className="px-6 lg:px-8 pt-6 space-y-4">
          {caseData.litigationHold && (
            <div className="mb-4 p-4 bg-red-50 dark:bg-red-950/30 border border-red-400 dark:border-red-700 rounded-md" data-testid="banner-litigation-hold">
              <div className="flex items-start gap-3">
                <Lock className="w-5 h-5 text-red-700 dark:text-red-400 mt-0.5 flex-shrink-0" />
                <div className="flex-1">
                  <p className="text-sm font-semibold text-red-900 dark:text-red-200">
                    Litigation Hold in effect{caseData.litigationHoldAppliedAt ? ` since ${new Date(caseData.litigationHoldAppliedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}` : ''}
                  </p>
                  {caseData.litigationHoldReason && (
                    <p className="text-xs text-red-800 dark:text-red-300 mt-1">
                      {caseData.litigationHoldReason}
                    </p>
                  )}
                  <p className="text-xs text-red-700 dark:text-red-400 mt-2">
                    All session records, transcripts, and attendance notes on this matter are preserved. Manage the hold from the Litigation Hold section.
                  </p>
                </div>
              </div>
            </div>
          )}

          <DraftTimeEntryBanner caseId={caseId!} entries={timeEntries} sessions={meetingSessions} />

          {caseData.sourceType === 'audio' && <RecoveredRecordingMoveCard caseId={caseId!} />}

          {/* GDPR / Consent alert — client or non-client with external attendees */}
          {requiresConsentGate && caseData.sourceType === 'audio' && !consentLoading && !hasValidConsent && !recoveredAwaitingMove && (
            <div className="p-4 bg-destructive/10 border border-destructive/40 rounded-md" data-testid="alert-gdpr-required">
              <div className="flex items-start gap-3">
                <Shield className="w-5 h-5 text-destructive flex-shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-foreground">
                    {needsParticipantConsent ? "Participant Consent Required" : "GDPR Compliance Required"}
                  </p>
                  <p className="text-sm text-muted-foreground mt-0.5">
                    {needsParticipantConsent
                      ? "No participant recording notice has been recorded. Confirm attendees agreed before processing audio."
                      : "No valid client consent has been recorded. Obtain consent before processing audio."}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="shrink-0 gap-1.5"
                  onClick={() => { setConsentDialogMode('direct'); setShowConfirmVerbalConsentDialog(true); }}
                  data-testid="button-get-consent-gdpr-banner"
                >
                  <Shield className="w-3.5 h-3.5" />
                  {needsParticipantConsent ? "Confirm Notice" : "Get Consent"}
                </Button>
              </div>
            </div>
          )}

          {/* Live / pending bot import banner — hide once docs/transcript exist or import completed */}
          {liveImport && liveImport.status !== 'completed' && documents.length === 0 && !transcript?.content && (
            liveImportConsecutive429Ref.current >= 3 && liveImport.status === 'transcribing' ? (
              <div className="p-4 rounded-md border bg-muted/40 border-border flex items-start gap-3" data-testid="alert-live-import-stalled">
                <Clock className="w-5 h-5 text-muted-foreground shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-foreground">Processing - check back later</p>
                  <p className="text-sm text-muted-foreground mt-0.5">Transcription is taking longer than expected. The page will update when it completes.</p>
                </div>
              </div>
            ) : (
              <div
                className={`p-4 rounded-md border flex items-start gap-3 ${
                  liveImport.status === 'failed'
                    ? 'bg-destructive/10 border-destructive/40'
                    : 'bg-accent/10 border-accent/30'
                }`}
                data-testid="alert-live-import"
              >
                {liveImport.status === 'failed' ? (
                  <AlertCircle className="w-5 h-5 text-destructive shrink-0 mt-0.5" />
                ) : liveImport.status === 'transcribing' ? (
                  <Loader2 className="w-5 h-5 text-accent shrink-0 mt-0.5 animate-spin" />
                ) : (
                  <Video className="w-5 h-5 text-accent shrink-0 mt-0.5" />
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-foreground">
                    {liveImport.status === 'failed' && 'Recording processing failed'}
                    {liveImport.status === 'transcribing' && 'Transcribing recording…'}
                    {liveImport.status === 'pending' && 'Recording ready to process'}
                    {liveImport.status === 'live' && (
                      liveImport.botStatus === 'done' || liveImport.botStatus === 'recording_done'
                        ? 'Recording ready to process'
                        : 'LegalNote recording in progress'
                    )}
                  </p>
                  <p className="text-sm text-muted-foreground mt-0.5">
                    {liveImport.status === 'failed' && (liveImport.errorMessage || 'An error occurred during processing.')}
                    {liveImport.status === 'transcribing' && 'Transcript and documents will appear here when ready.'}
                    {(liveImport.status === 'pending' || (liveImport.status === 'live' && (liveImport.botStatus === 'done' || liveImport.botStatus === 'recording_done')))
                      && 'The recording is available - click to transcribe and produce documents.'}
                    {liveImport.status === 'live' && liveImport.botStatus !== 'done' && liveImport.botStatus !== 'recording_done'
                      && 'LegalNote is still in the meeting. Processing will start automatically once it finishes.'}
                  </p>
                </div>
                {(liveImport.status === 'pending' || liveImport.status === 'failed' || (liveImport.status === 'live' && (liveImport.botStatus === 'done' || liveImport.botStatus === 'recording_done'))) && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={processImportMutation.isPending}
                    onClick={() => processImportMutation.mutate(liveImport.importId)}
                    data-testid="button-process-recording"
                  >
                    {processImportMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Process recording'}
                  </Button>
                )}
              </div>
            )
          )}

          {/* Missing-consent banner for bot meetings where consent was not confirmed — shown once session has clearly ended */}
          {requiresConsentGate && liveImport && liveImport.consentMode === 'in_meeting' && liveImport.consentConfirmed === false && ['transcribing', 'completed', 'failed'].includes(liveImport.status) && (
            <div className="p-4 rounded-md border border-amber-500/50 bg-amber-500/10 space-y-3" data-testid="banner-missing-consent">
              <div className="flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-amber-800 dark:text-amber-200">Verbal consent for this recording was not confirmed during the session</p>
                  <p className="text-sm text-amber-700/80 dark:text-amber-300/80 mt-0.5">You must record consent before processing. Confirm it verbally happened, or send the client a digital consent link.</p>
                </div>
              </div>

              {/* View script toggle */}
              <button
                type="button"
                onClick={() => setShowScriptInBanner(s => !s)}
                className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-300 hover:text-amber-900 dark:hover:text-amber-100 transition-colors"
                data-testid="button-toggle-script-banner"
              >
                <Shield className="w-3.5 h-3.5" />
                View consent script
                {showScriptInBanner ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              </button>
              {showScriptInBanner && (
                <div className="bg-background rounded-md p-3 border border-border text-sm italic leading-relaxed">
                  "{CONSENT_DISCLAIMER_TEXT}"
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-1.5"
                  onClick={() => { setConsentDialogMode('bot'); setShowConfirmVerbalConsentDialog(true); }}
                  data-testid="button-confirm-verbal-consent-banner"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Confirm Verbal Consent
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-1.5"
                  onClick={() => setShowSendConsentLinkBanner(s => !s)}
                  data-testid="button-toggle-send-consent-link-banner"
                >
                  <Send className="w-3.5 h-3.5" />
                  Send Consent Link
                </Button>
              </div>

              {showSendConsentLinkBanner && !bannerConsentLinkSent && (
                <div className="space-y-2 pt-1">
                  <Input
                    placeholder="Client email or mobile number"
                    value={bannerConsentLinkContact}
                    onChange={e => setBannerConsentLinkContact(e.target.value)}
                    data-testid="input-banner-consent-link-contact"
                  />
                  <Input
                    placeholder="Client name (optional)"
                    value={bannerConsentLinkName}
                    onChange={e => setBannerConsentLinkName(e.target.value)}
                    data-testid="input-banner-consent-link-name"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-1.5"
                    disabled={!bannerConsentLinkContact.trim() || sendBannerConsentLinkMutation.isPending}
                    onClick={() => sendBannerConsentLinkMutation.mutate()}
                    data-testid="button-send-consent-link-banner"
                  >
                    {sendBannerConsentLinkMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                    Send Consent Link
                  </Button>
                </div>
              )}
              {bannerConsentLinkSent && (
                <p className="text-xs text-green-600 dark:text-green-400 flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Consent link sent to {bannerConsentLinkContact}
                </p>
              )}
            </div>
          )}

          {/* No-consent text-only alert — only when consent was explicitly declined */}
          {requiresConsentGate && caseData.sourceType === 'audio' && hasDeclinedConsent && !hasValidConsent && !consentLoading && !audioLoading && (
            <Alert className="bg-card border-muted" data-testid="alert-no-recording-consent">
              <FileText className="w-4 h-4" />
              <AlertDescription>
                <span className="font-medium">Text notes only - recording consent declined</span>
                <p className="text-sm text-muted-foreground mt-0.5">Client declined audio recording consent.</p>
              </AlertDescription>
            </Alert>
          )}

          {/* Audio upload incomplete — e.g. Quick Record hit rate limit after case creation */}
          {hasMissingAudio && (
            <Alert variant="destructive" data-testid="alert-audio-missing">
              <Mic className="w-4 h-4" />
              <AlertDescription>
                <span className="font-medium">Recording not attached to this matter</span>
                <p className="text-sm text-muted-foreground mt-0.5">
                  The case was saved but the audio file did not upload. Use Quick Record again for this matter, or check for a recovery prompt if you still have the session open.
                </p>
              </AlertDescription>
            </Alert>
          )}

          {showAudioPlayer && (
            <AudioPlayer
              audioUrl={audioData?.deletedAt ? null : (audioData?.id ? `/api/audio/${audioData.id}/stream` : null)}
              expiresAt={audioData?.expiresAt ? new Date(audioData.expiresAt) : null}
              caseId={caseData.id}
              audioRecordingId={audioData?.id}
              playerRef={audioPlayerRef}
              knownDurationSeconds={audioData?.duration ?? undefined}
              litigationHold={caseData.litigationHold}
              litigationHoldReason={caseData.litigationHoldReason}
              defaultCollapsed
              persistCollapse
              title={caseData.title}
            />
          )}

          {/* Processing card — isolated so progress creep does not re-render CaseDetail/nav */}
          {caseData.status === 'processing' && caseId && (
            <MeetingToMatterProcessingStatusCard
              key={processingEpoch}
              caseId={caseId}
              realProgress={realProcessingProgress}
              currentStep={processingCurrentStep}
              error={processingStatus?.processingMetadata?.error || caseProcessingMeta?.error}
              sessionExpired={!!processingStatusError}
              audioDurationSec={audioData?.duration}
              documentLabel={isClientMatter ? "attendance note" : "meeting notes"}
            />
          )}

          {/* Failed card — first-time AI processing only */}
          {caseData.status === 'failed' && (
            <div className="p-5 bg-destructive/10 rounded-md border border-destructive/40" data-testid="failed-status-card">
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1">
                  <p className="font-semibold text-sm mb-1">Processing Failed</p>
                  <p className="text-sm text-muted-foreground">
                    {(caseData.aiProcessingMetadata as any)?.error || 'An error occurred during processing.'}
                  </p>
                </div>
                <Button onClick={() => retryProcessingMutation.mutate()} disabled={retryProcessingMutation.isPending} variant="destructive" size="sm" className="gap-2 shrink-0" data-testid="button-retry-processing">
                  {retryProcessingMutation.isPending ? <><Loader2 className="w-3.5 h-3.5 animate-spin" />Retrying...</> : <><RefreshCw className="w-3.5 h-3.5" />Retry</>}
                </Button>
              </div>
            </div>
          )}

          {/* Further-version failure — matter stays reviewable; prior docs remain visible */}
          {caseData.status !== 'failed' && (caseData.aiProcessingMetadata as any)?.produceVersionFailed && (
            <div className="p-5 bg-destructive/10 rounded-md border border-destructive/40" data-testid="produce-version-failed-card">
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1">
                  <p className="font-semibold text-sm mb-1">Could not produce a further version</p>
                  <p className="text-sm text-muted-foreground">
                    {(caseData.aiProcessingMetadata as any)?.produceVersionError
                      || (caseData.aiProcessingMetadata as any)?.error
                      || 'The previous version is still on file.'}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Further version identical to parent — version still created and audited */}
          {caseData.status !== 'failed' &&
            !(caseData.aiProcessingMetadata as any)?.produceVersionFailed &&
            (caseData.aiProcessingMetadata as any)?.produceVersionUnchanged && (
            <div className="p-5 bg-muted/40 rounded-md border border-border" data-testid="produce-version-unchanged-card">
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1">
                  <p className="font-semibold text-sm mb-1">Document unchanged</p>
                  <p className="text-sm text-muted-foreground">
                    This version is identical to the previous one. Your instruction did not result in any change to the document. The version remains on file.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Ready-to-process card */}
          {(caseData.sourceType === 'audio' || caseData.sourceType === 'dictation') && caseData.status === 'pending' && !transcript?.content && (
            <div className="p-5 bg-card rounded-md border border-border" data-testid="ready-to-process-card">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="font-semibold text-sm mb-1">
                    {caseData.sourceType === 'dictation' || !requiresConsentGate || hasValidConsent
                      ? 'Ready for Processing'
                      : 'Consent Required Before Processing'}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {caseData.sourceType === 'dictation'
                      ? 'Your dictation is ready to transcribe and produce a telephone attendance note.'
                      : !requiresConsentGate
                        ? 'Your recording is ready to transcribe and produce meeting notes.'
                        : hasValidConsent
                          ? needsParticipantConsent
                            ? 'Your recording is ready to transcribe and produce meeting notes.'
                            : 'Your audio recording is ready to transcribe and produce legal documents.'
                          : needsParticipantConsent
                            ? 'Participant agreement must be recorded before processing can begin.'
                            : 'Valid client consent must be recorded before processing can begin.'}
                  </p>
                </div>
                <Button
                  onClick={() => processAIMutation.mutate()}
                  disabled={processAIMutation.isPending || (requiresConsentGate && caseData.sourceType !== 'dictation' && !hasValidConsent)}
                  className="gap-2 bg-accent hover:bg-accent shrink-0"
                  size="sm"
                  data-testid="button-process-ai"
                >
                  {processAIMutation.isPending
                    ? <><Loader2 className="w-3.5 h-3.5 animate-spin" />Processing...</>
                    : <><RefreshCw className="w-3.5 h-3.5" />Process Case</>}
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* ── Section content ── */}
        <div
          key={activeSection}
          className="flex-1 px-6 lg:px-8 py-6 animate-in fade-in duration-200"
        >
          {(activeSection === "documents" || activeSection === "sessions") && caseData.status !== "processing" && (
            <NoteUpdateOffer caseId={caseData.id} disabled={!!caseData.litigationHold} />
          )}
          {(activeSection === "documents" || activeSection === "sessions") && isClientMatter && caseData.instructionStatus === "enquiry" && caseData.status !== "processing" && (
            <div className="p-4 rounded-md border border-border bg-muted/40 space-y-3" data-testid="banner-enquiry">
              <div>
                <p className="text-sm font-semibold text-foreground">This matter is an enquiry</p>
                <p className="text-sm text-muted-foreground mt-0.5">
                  No instructions yet. Record them here once received. Existing notes won't change.
                </p>
              </div>
              <Button
                size="sm"
                onClick={() => instructionsReceivedMutation.mutate()}
                disabled={instructionsReceivedMutation.isPending}
                data-testid="button-instructions-received"
              >
                {instructionsReceivedMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Instructions have been received"}
              </Button>
            </div>
          )}

          {activeSection === 'documents' && (() => {
            return (
              <div className="space-y-6">
                {showDemoJustProducedBadge && (
                  <div className="flex items-center gap-2 px-3 py-2 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-sm animate-in fade-in duration-300" data-testid="demo-just-produced-banner">
                    <Sparkles className="w-4 h-4 shrink-0" />
                    <span>Just produced - your attendance notes are ready to review.</span>
                  </div>
                )}
                {(caseData.status === 'review_required' || caseData.status === 'completed') && (
                  <MeetingObligationsStrip
                    items={actionItems}
                    meetingId={sessionTotal > 0 ? activeSessionId : null}
                    meetingCount={sessionTotal}
                    hasTranscript={!!transcript?.content}
                    noun={normalizeMatterKind(caseData.matterKind) === "internal" ? "action point" : "obligation"}
                    onOpen={() => {
                      setObligationsMeetingFilter(sessionTotal > 1 && activeSessionId ? activeSessionId : "all");
                      setActiveSection('obligations');
                    }}
                  />
                )}
                <DocumentViewer
                  caseId={caseId!}
                  documents={documents as any}
                  sessions={meetingSessions.map(s => ({
                    id: s.id,
                    sessionTitle: s.sessionTitle,
                    recordingType: s.recordingType,
                    startedAt: s.startedAt ? new Date(s.startedAt).toISOString() : null,
                    status: s.status,
                    durationSeconds: s.durationSeconds,
                  }))}
                  transcript={transcript?.content}
                  transcriptUtterances={transcript?.utterances}
                  speakerCount={transcript?.speakerCount}
                  transcriptRedactions={transcript?.redactions}
                  transcriptOrigin={transcript?.origin}
                  transcriptOriginalFilename={transcript?.originalFilename}
                  textNotes={caseData.textNotes}
                  status={caseData.status}
                  caseTitle={caseData.title}
                  instructionStatus={caseData.instructionStatus}
                  clientName={caseData.clientName}
                  matterKind={normalizeMatterKind(caseData.matterKind)}
                  matterReference={caseData.matterReference || undefined}
                  createdAt={new Date(caseData.createdAt).toISOString()}
                  onTranscriptTimestampClick={handleTranscriptTimestampClick}
                  initialTab={urlTab !== 'compliance' ? (urlTab || undefined) : undefined}
                  initialTimestamp={urlTimestamp ? parseInt(urlTimestamp, 10) : undefined}
                  focusSessionId={activeSessionId || undefined}
                  onProcessSession={(sessionId) => processSessionMutation.mutate(sessionId)}
                  processSessionPending={processSessionMutation.isPending}
                  hasAmlFlag={amlComplianceVisible && !!caseData.riskLevel && ['high', 'medium'].includes(caseData.riskLevel as string)}
                  litigationHold={caseData.litigationHold}
                  onLogTime={() => setShowTimeRecordingModal(true)}
                  clientId={caseData.clientId}
                />
              </div>
            );
          })()}

          {activeSection === 'obligations' && (
            <div>
              <ActionItemsViewer
                caseId={caseId!}
                hasTranscript={!!transcript?.content}
                matterKind={normalizeMatterKind(caseData.matterKind)}
                professionalLabel={professionalActionLabel(
                  noteRoleTitle(user ?? {}),
                  [user?.firstName, user?.lastName].filter(Boolean).join(" "),
                )}
                meetings={obligationMeetings}
                meetingFilter={obligationsMeetingFilter}
                onMeetingFilterChange={(meetingId) => {
                  setObligationsMeetingFilter(meetingId);
                  // Picking a meeting brings its recording and transcript up too.
                  if (meetingId !== "all") setFocusSessionId(meetingId);
                }}
                transcriptMeetingId={transcript?.content ? (transcript.meetingSessionId ?? null) : null}
                // The showroom has no recordings to play, so it does not offer "Hear it".
                onHearIt={caseData.sourceType === 'audio' && !window.location.pathname.startsWith('/demo/') ? handleHearIt : undefined}
              />
            </div>
          )}

          {activeSection === 'sessions' && (
            <div className={cn("max-w-3xl space-y-4", isDemoJustRevealed && "animate-in fade-in duration-300")}>
              <p className="text-sm text-[var(--ln-text)]" data-testid="text-sessions-explainer">
                Every meeting, call and handwritten page recorded on this matter, newest first. Open one to see its note, transcript and consent.
              </p>
              {meetingSessions.length === 0 ? (
                <div className="text-center py-16 space-y-3">
                  <History className="w-8 h-8 mx-auto text-muted-foreground/40" />
                  <p className="font-medium text-sm">No sessions recorded yet</p>
                  <p className="text-xs text-muted-foreground">Sessions will appear here once a meeting is recorded for this matter.</p>
                  <Button size="sm" onClick={() => setLocation(buildCapturePath({ mode: "record", caseId }))} className="gap-2 mt-2" data-testid="button-record-new-session-empty">
                    <Mic className="w-4 h-4" />
                    Record New Session
                  </Button>
                </div>
              ) : (
                <div className="space-y-3" data-testid="session-timeline-list">
                  {[...sessionsChronological].reverse().map((session) => {
                    const isExpanded = expandedSessionId === session.id;
                    const sessionNumber = sessionsChronological.findIndex((s) => s.id === session.id) + 1;
                    const isFocused = activeSessionId === session.id;
                    const primaryLabel = session.sessionTitle || RECORDING_TYPE_LABELS[session.recordingType as RecordingType] || session.recordingType;
                    const hasTitle = !!session.sessionTitle;
                    const navigateToSessionDocs = () => {
                      setFocusSessionId(session.id);
                      setActiveSection('documents');
                    };
                    return (
                      <Card
                        key={session.id}
                        className={cn(
                          "overflow-hidden transition-colors",
                          isFocused && "ring-1 ring-accent/40 border-accent/30 bg-accent/[0.03]",
                        )}
                        data-testid={`session-item-${session.id}`}
                      >
                        <CardContent className="p-0">
                          <div className="w-full p-4 text-left flex items-start gap-4">
                            <div
                              className={cn(
                                "w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold shrink-0 mt-0.5",
                                isFocused ? "bg-accent text-accent-foreground" : "bg-accent/10 text-accent",
                              )}
                              title={`Session ${sessionNumber} of ${sessionTotal}`}
                            >
                              {sessionNumber}
                            </div>
                            <button
                              className="flex-1 min-w-0 text-left hover:opacity-80 transition-opacity"
                              onClick={navigateToSessionDocs}
                              data-testid={`button-open-session-docs-${session.id}`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <p className="text-sm font-medium text-foreground truncate" data-testid={`text-session-title-${session.id}`}>{primaryLabel}</p>
                                    {isFocused && (
                                      <Badge variant="outline" className="text-[10px] shrink-0 no-default-hover-elevate no-default-active-elevate" data-testid={`badge-viewing-session-${session.id}`}>
                                        Viewing
                                      </Badge>
                                    )}
                                  </div>
                                  <p className="text-[11px] text-muted-foreground mt-0.5" data-testid={`text-session-of-${session.id}`}>
                                    Session {sessionNumber} of {sessionTotal}
                                  </p>
                                  {hasTitle && (
                                    <div className="flex items-center gap-2 mt-1 flex-wrap">
                                      <Badge variant="outline" className="text-xs no-default-hover-elevate no-default-active-elevate" data-testid={`badge-recording-type-${session.id}`}>
                                        {RECORDING_TYPE_LABELS[session.recordingType as RecordingType] || session.recordingType}
                                      </Badge>
                                      <Badge
                                        variant={session.status === "completed" ? "default" : session.status === "failed" ? "destructive" : "secondary"}
                                        className="text-xs no-default-hover-elevate no-default-active-elevate"
                                        data-testid={`badge-session-status-${session.id}`}
                                      >
                                        {toTitleCase(session.status)}
                                      </Badge>
                                    </div>
                                  )}
                                  {!hasTitle && (
                                    <div className="flex items-center gap-2 mt-1 flex-wrap">
                                      <Badge
                                        variant={session.status === "completed" ? "default" : session.status === "failed" ? "destructive" : "secondary"}
                                        className="text-xs no-default-hover-elevate no-default-active-elevate"
                                        data-testid={`badge-session-status-${session.id}`}
                                      >
                                        {toTitleCase(session.status)}
                                      </Badge>
                                    </div>
                                  )}
                                </div>
                                <p className="text-xs text-muted-foreground shrink-0">
                                  {session.startedAt ? format(new Date(session.startedAt), "d MMM yyyy, HH:mm") : "-"}
                                  {session.durationSeconds != null && (
                                    <span className="ml-2">{Math.floor(session.durationSeconds / 60)}m {session.durationSeconds % 60}s</span>
                                  )}
                                </p>
                              </div>
                              {session.notes && !isExpanded && (
                                <p className="text-xs text-muted-foreground mt-1 line-clamp-1">{session.notes}</p>
                              )}
                            </button>
                            <button
                              onClick={() => setExpandedSessionId(isExpanded ? null : session.id)}
                              className="text-muted-foreground hover:text-foreground transition-colors shrink-0 mt-0.5"
                              data-testid={`button-expand-session-${session.id}`}
                              aria-label={isExpanded ? "Collapse session" : "Expand session"}
                            >
                              {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                            </button>
                          </div>
                          {isExpanded && (
                            <div className="border-t border-border">
                              <SessionDetails
                                sessionId={session.id}
                                caseId={caseId!}
                                onOpenAttendanceNote={navigateToSessionDocs}
                                litigationHold={caseData.litigationHold}
                                litigationHoldReason={caseData.litigationHoldReason}
                                matterClientName={caseData.clientName}
                                matterInstructionStatus={caseData.instructionStatus}
                                matterKind={caseData.matterKind}
                              />
                            </div>
                          )}
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {activeSection === 'notes' && (
            <div className="max-w-3xl space-y-6">
              {notesCount === 0 ? (
                <div className="text-center py-16 space-y-3">
                  <MessageSquarePlus className="w-8 h-8 mx-auto text-muted-foreground/40" />
                  <p className="font-medium text-sm">No notes added yet</p>
                  <p className="text-xs text-muted-foreground">
                    Notes from meetings, quick notes and handwritten pages appear here.
                  </p>
                  <Button variant="outline" size="sm" onClick={() => setShowAddNoteModal(true)} className="gap-2" data-testid="button-add-note-empty">
                    <Plus className="w-3.5 h-3.5" />
                    Add Note
                  </Button>
                </div>
              ) : (
                <div className="space-y-5" data-testid="notes-list">
                  {handwrittenNotes.map((page) => (
                    <HandwrittenNoteEntry key={page.id} page={page} caseId={caseId!} />
                  ))}
                  {quickNotes.map((note) => {
                    const isMeeting = /^Meeting notes [-\u2014] /.test(note.content);
                    return (
                      <article
                        key={note.id}
                        className="border-b border-border/60 pb-5 last:border-0 last:pb-0"
                        data-testid={`note-entry-${note.id}`}
                      >
                        <div className="mb-2 flex flex-wrap items-center gap-2">
                          {isMeeting ? (
                            <Badge variant="secondary" className="text-[10px] h-5">From meeting</Badge>
                          ) : (
                            <Badge variant="outline" className="text-[10px] h-5">Note</Badge>
                          )}
                          <time className="text-xs text-muted-foreground">
                            {format(new Date(note.createdAt), "d MMM yyyy · HH:mm")}
                          </time>
                        </div>
                        <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                          {note.content}
                        </p>
                      </article>
                    );
                  })}
                  {caseData.textNotes?.trim() && (
                    <article className="border-b border-border/60 pb-5 last:border-0 last:pb-0" data-testid="text-quick-notes-content">
                      <div className="mb-2 flex flex-wrap items-center gap-2">
                        <Badge variant="outline" className="text-[10px] h-5">Legacy note</Badge>
                      </div>
                      <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                        {caseData.textNotes}
                      </p>
                    </article>
                  )}
                </div>
              )}
            </div>
          )}

          {activeSection === 'briefing' && (
            <div className="max-w-3xl">
              <PreMeetingBriefing
                caseId={caseId!}
                hasTranscript={!!transcript?.content}
                expectPreparing={urlPreparingBrief}
              />
            </div>
          )}

          {activeSection === 'time' && (
            <div className="max-w-3xl">
              <TimeEntriesViewer
                caseId={caseId!}
                caseTitle={caseData.title}
                matterReference={caseData.matterReference || undefined}
                durationSeconds={audioData?.duration || undefined}
              />
            </div>
          )}

          {activeSection === 'undertakings' && (
            <div className="max-w-3xl">
              <UndertakingsViewer caseId={caseId!} hasTranscript={!!transcript?.content} />
            </div>
          )}

          {activeSection === 'external-refs' && externalReferencesVisible && (
            <div className="max-w-3xl">
              <ExternalDocumentRefs caseId={caseId!} />
            </div>
          )}

          {activeSection === 'linked-calls' && (
            <div className="max-w-3xl space-y-2">
              {linkedDictations.length === 0 ? (
                <div className="text-center py-16 space-y-3">
                  <Phone className="w-8 h-8 mx-auto text-muted-foreground/40" />
                  <p className="font-medium text-sm">No telephone notes linked</p>
                </div>
              ) : linkedDictations.map(d => (
                <Card key={d.id} className="cursor-pointer hover-elevate" onClick={() => setLocation(`/case/${d.id}`)} data-testid={`linked-call-${d.id}`}>
                  <CardContent className="p-4 flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium">{d.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {new Date(d.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={d.status === 'completed' || d.status === 'review_required' ? 'secondary' : 'outline'} className="text-xs no-default-hover-elevate no-default-active-elevate">
                        {d.status === 'review_required' ? 'For Review' : d.status === 'completed' ? 'Completed' : d.status === 'processing' ? 'Processing' : 'Pending'}
                      </Badge>
                      <ChevronRight className="w-4 h-4 text-muted-foreground" />
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}

          {activeSection === 'consent' && (
            <div className="max-w-3xl">
              {!requiresConsentGate ? (
                <div className="text-center py-16 space-y-3">
                  <Shield className="w-8 h-8 mx-auto text-muted-foreground/40" />
                  <p className="font-medium text-sm">Consent capture not required</p>
                  <p className="text-xs text-muted-foreground">Firm-only non-client meetings do not use client or participant consent capture.</p>
                </div>
              ) : caseData.sourceType === 'audio' ? (
                <ConsentEvidence
                  caseId={caseId!}
                  sessions={meetingSessions}
                  consentLogs={consentLogs}
                  focusSessionId={activeSessionId}
                />
              ) : (
                <div className="text-center py-16 space-y-3">
                  <Shield className="w-8 h-8 mx-auto text-muted-foreground/40" />
                  <p className="font-medium text-sm">Consent evidence not applicable</p>
                  <p className="text-xs text-muted-foreground">Consent evidence is only available for audio-recorded matters.</p>
                </div>
              )}
            </div>
          )}

          {activeSection === 'compliance' && amlComplianceVisible && (
            <div className="max-w-3xl space-y-4">
              {user?.complianceThread && (
                <AmlTriggerBanner
                  caseData={caseData}
                  onAddMonitoringNote={() => setAutoOpenComplianceNote(prev => prev + 1)}
                />
              )}
              {user?.complianceThread ? (
                <ComplianceThread
                  caseId={caseId!}
                  riskLevel={caseData.riskLevel}
                  clientName={caseData.clientName}
                  autoOpenNoteForm={autoOpenComplianceNote}
                  headless
                />
              ) : (
                <div className="text-center py-16 space-y-4">
                  <ShieldCheck className="w-10 h-10 mx-auto text-muted-foreground/40" />
                  <div>
                    <p className="font-medium text-sm">Compliance Thread</p>
                    <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
                      Per-matter AML monitoring, risk assessments, and MLRO decision records. This premium feature requires activation by your account administrator.
                    </p>
                  </div>
                  <div className="flex items-center justify-center gap-2">
                    <Button variant="default" size="sm" onClick={() => window.open(`${siteOrigin()}/talk`, "_blank")} data-testid="button-upgrade-compliance">
                      <Lock className="w-3.5 h-3.5 mr-1.5" />
                      Upgrade to Enable
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => window.location.href = "/settings"} data-testid="button-compliance-settings">
                      View Settings
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeSection === 'activity' && (
            <div className="max-w-3xl">
              <CaseTimeline caseId={caseId!} />
            </div>
          )}

          {activeSection === 'sharing' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
              <ActiveShareLinks caseId={caseId!} />
              <SharedHistoryViewer caseId={caseId!} />
              <ClientFeedbackPanel caseId={caseId!} />
            </div>
          )}

          {activeSection === 'audit' && (
            <div className="max-w-3xl" data-testid="audit-trail-content">
              <AuditTrail caseId={caseId!} limit={50} />
            </div>
          )}

          {activeSection === 'supervision' && supervisionVisible && (
            <div className="max-w-3xl">
              <SupervisionSection caseId={caseId!} />
            </div>
          )}

          {activeSection === 'litigation-hold' && (
            <div className="max-w-3xl">
              <LitigationHoldSection caseData={caseData} />
            </div>
          )}
        </div>

        {/* Case metadata footer strip (practice area, care letter, conflict check) */}
        <div className="px-6 lg:px-8 pb-8">
          <div className="flex flex-wrap gap-2 items-center pt-4 border-t border-border">
            {editingPracticeArea ? (
              <Select
                value={caseData.practiceArea || ""}
                onValueChange={async (val) => {
                  try {
                    await apiRequest("PATCH", `/api/cases/${caseId}`, { practiceArea: val });
                    queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}`] });
                    toast({ title: "Practice area updated" });
                  } catch (err: any) {
                    toast({ title: "Update failed", description: err.message, variant: "destructive" });
                  }
                  setEditingPracticeArea(false);
                }}
              >
                <SelectTrigger className="w-auto min-w-[200px]" data-testid="select-edit-practice-area">
                  <SelectValue placeholder="Select practice area..." />
                </SelectTrigger>
                <SelectContent>
                  {PRACTICE_AREAS.map((pa) => (
                    <SelectItem key={pa} value={pa}>{PRACTICE_AREA_LABELS[pa]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Badge
                variant="secondary"
                className={!caseData.practiceArea ? "cursor-pointer" : "no-default-hover-elevate no-default-active-elevate"}
                onClick={() => !caseData.practiceArea && setEditingPracticeArea(true)}
                data-testid="badge-practice-area"
              >
                {caseData.practiceArea
                  ? PRACTICE_AREA_LABELS[caseData.practiceArea as keyof typeof PRACTICE_AREA_LABELS] || caseData.practiceArea
                  : "Set practice area"}
              </Badge>
            )}
            {/* Conflict check and client care letter actions are in the Matter actions menu. */}
            <div className="flex items-center gap-3 text-xs text-muted-foreground ml-auto">
              <span className="flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5" />
                {format(new Date(caseData.createdAt), "dd MMM yyyy")}
              </span>
              <span className="flex items-center gap-1">
                <User className="w-3.5 h-3.5" />
                {caseData.createdBy}
              </span>
            </div>
          </div>
        </div>
      </main>

      {/* ── Modals ── */}
      <AddQuickNoteModal open={showAddNoteModal} onOpenChange={setShowAddNoteModal} caseId={caseId!} />
      <SetPriorityDeadlineModal
        open={showPriorityModal} onOpenChange={setShowPriorityModal} caseId={caseId!}
        caseTitle={caseData.title}
        currentPriority={caseData.priority as "urgent" | "deadline-soon" | "normal" || "normal"}
        currentDeadline={caseData.deadline || null}
        currentDeadlineIsAllDay={caseData.deadlineIsAllDay || false}
      />
      <ShareLinkModal
        open={showShareModal}
        onOpenChange={setShowShareModal}
        caseId={caseId!}
        caseTitle={caseData.title}
        userRole="Partner"
        recipientName={caseData.clientName}
        requireClientConsent={isClientMatter}
        litigationHold={!!caseData.litigationHold}
        documents={documents.map((d) => ({
          type: d.type,
          status: d.status,
          isActive: d.isActive,
        }))}
        availableDocuments={{
          hasAttendanceNote: documents.some(
            (d) =>
              d.isActive !== false &&
              (d.type === "attendance_note" || (d.type as string) === "meeting_notes"),
          ),
          hasSummary: isClientMatter && documents.some(
            (d) =>
              d.isActive !== false &&
              (d.type === "summary" || (d.type as string) === "client_letter"),
          ),
          hasTranscript: !!transcript?.content,
          hasCareLetter: isClientMatter && !!caseData.clientCareLetterId,
        }}
      />
      {caseHandoverVisible && (
        <HandoverModal open={showHandoverModal} onOpenChange={setShowHandoverModal} caseId={caseId!} caseTitle={caseData.title} currentAssignee={caseData.assignedToUserId || undefined} />
      )}
      <TimeRecordingModal
        open={showTimeRecordingModal} onOpenChange={setShowTimeRecordingModal}
        caseId={caseId!} caseTitle={caseData.title}
        matterReference={caseData.matterReference || undefined}
        durationSeconds={audioData?.duration || undefined}
        sessionType={caseData.sourceType === 'dictation' ? 'Telephone Attendance' : 'Meeting'}
      />
      <ClientCareLetterModal open={showCareLetterModal} onOpenChange={setShowCareLetterModal} caseId={caseId!} clientName={caseData.clientName} costsEstimate={caseData.costsEstimate} />

      <Dialog open={showSendCareLetterDialog} onOpenChange={setShowSendCareLetterDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Send className="w-5 h-5" />
              Send Client Care Letter
            </DialogTitle>
            <DialogDescription>
              Send a secure link to {caseData.clientName}. The email contains only the link - never the letter body or matter details.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="send-ccl-email">Recipient Email <span className="text-destructive">*</span></Label>
              <Input
                id="send-ccl-email" type="email" placeholder="client@example.com"
                value={sendEmail} onChange={(e) => setSendEmail(e.target.value)}
                disabled={isSendingCareLetter} data-testid="input-send-ccl-email"
              />
            </div>
            <p className="text-xs text-muted-foreground">
              The recipient opens the letter on LegalNote via a view-only link that expires in 7 days.
            </p>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setShowSendCareLetterDialog(false)} disabled={isSendingCareLetter}>Cancel</Button>
            <Button
              onClick={async () => {
                if (!sendEmail.trim()) {
                  toast({ title: "Email required", description: "Please enter a recipient email address", variant: "destructive" });
                  return;
                }
                setIsSendingCareLetter(true);
                try {
                  await apiRequest("POST", `/api/cases/${caseId}/send-client-care-letter`, {
                    recipientEmail: sendEmail.trim(),
                    recipientName: caseData.clientName,
                  });
                  toast({ title: "Secure link sent", description: `Client care letter link sent to ${sendEmail}` });
                  setShowSendCareLetterDialog(false);
                  setSendEmail("");
                  queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}`] });
                  queryClient.invalidateQueries({ queryKey: ["/api/cases"] });
                  queryClient.invalidateQueries({ queryKey: [`/api/cases/${caseId}/share-links`] });
                } catch (err: any) {
                  toast({ title: "Send failed", description: err.message || "Failed to send client care letter", variant: "destructive" });
                } finally {
                  setIsSendingCareLetter(false);
                }
              }}
              disabled={isSendingCareLetter}
              data-testid="button-confirm-send-ccl"
            >
              {isSendingCareLetter ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Sending...</> : "Send Secure Link"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Confirm Verbal Consent Dialog */}
      <Dialog open={showConfirmVerbalConsentDialog} onOpenChange={setShowConfirmVerbalConsentDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Shield className="w-5 h-5" />
              Confirm Verbal Consent
            </DialogTitle>
            <DialogDescription>
              Confirm that verbal consent was obtained during the recorded session.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="bg-muted/40 rounded-md p-3 border border-border">
              <p className="text-xs font-medium text-muted-foreground mb-1.5">CONSENT SCRIPT (for reference):</p>
              <p className="text-sm leading-relaxed italic">
                "{CONSENT_DISCLAIMER_TEXT}"
              </p>
            </div>
            <div className="bg-amber-500/10 border border-amber-500/30 rounded-md p-3">
              <p className="text-xs text-muted-foreground">
                By confirming, you attest that the consent script was read to the client and they verbally agreed. This will be logged in the audit trail.
              </p>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="outline"
              onClick={() => setShowConfirmVerbalConsentDialog(false)}
              disabled={confirmBannerConsentMutation.isPending || recordDirectConsentMutation.isPending}
            >
              Cancel
            </Button>
            {consentDialogMode === 'direct' ? (
              <>
                <Button
                  variant="outline"
                  onClick={() => recordDirectConsentMutation.mutate(false)}
                  disabled={recordDirectConsentMutation.isPending}
                  data-testid="button-client-declined-consent-dialog"
                >
                  {recordDirectConsentMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : "Client Declined"}
                </Button>
                <Button
                  onClick={() => recordDirectConsentMutation.mutate(true)}
                  disabled={recordDirectConsentMutation.isPending}
                  data-testid="button-client-consented-dialog"
                >
                  {recordDirectConsentMutation.isPending ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Recording...</> : "Client Consented"}
                </Button>
              </>
            ) : (
              <Button
                onClick={() => confirmBannerConsentMutation.mutate()}
                disabled={confirmBannerConsentMutation.isPending}
                data-testid="button-confirm-verbal-consent-dialog"
              >
                {confirmBannerConsentMutation.isPending ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Confirming...</> : "Confirm Verbal Consent"}
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* SRA Matter Report Modal */}
      <Dialog open={showSraReportModal} onOpenChange={setShowSraReportModal}>
        <DialogContent className="max-w-lg" data-testid="dialog-sra-report">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-accent" />
              Prepare SRA Matter Report
            </DialogTitle>
            <DialogDescription>
              Review the scope of this report before compiling.
            </DialogDescription>
          </DialogHeader>
          {previewLoading ? (
            <div className="space-y-2 py-4">
              {[...Array(5)].map((_, i) => <div key={i} className="h-4 bg-muted rounded animate-pulse" />)}
            </div>
          ) : sraReportPreview ? (
            <div className="space-y-4">
              <div className="space-y-1.5" data-testid="sra-report-preview-sections">
                {[
                  { label: "Matter Overview", value: sraReportPreview.sections.matterOverview.clientName ? `${sraReportPreview.sections.matterOverview.clientName}` : "No client linked" },
                  { label: "AML and Client Identity", value: `${sraReportPreview.sections.aml.decisionsCount} decision(s), ${sraReportPreview.sections.aml.notesCount} monitoring note(s)` },
                  { label: "Client Care and Consent", value: `${sraReportPreview.sections.clientCare.consentCount} consent record(s)${sraReportPreview.sections.clientCare.hasCareLetter ? ", care letter on file" : ""}` },
                  { label: "Communications and Attendance", value: `${sraReportPreview.sections.communications.sessionCount} session(s), ${sraReportPreview.sections.communications.noteCount} quick note(s)` },
                  { label: "Obligations and Undertakings", value: `${sraReportPreview.sections.obligationsAndUndertakings.obligationCount} obligation(s), ${sraReportPreview.sections.obligationsAndUndertakings.undertakingCount} undertaking(s)` },
                  { label: "Documents", value: `${sraReportPreview.sections.documents.documentCount} active document(s)` },
                  { label: "Time Recording", value: `${sraReportPreview.sections.timeRecording.entryCount} entr${sraReportPreview.sections.timeRecording.entryCount === 1 ? "y" : "ies"}, ${sraReportPreview.sections.timeRecording.totalMinutes} min total` },
                  { label: "Data Protection", value: `${sraReportPreview.sections.dataProtection.consentCount} consent(s), ${sraReportPreview.sections.dataProtection.dsarCount} DSAR(s)` },
                  { label: "Supervision", value: sraReportPreview.sections.supervision.supervisor || "Not recorded" },
                  { label: "Audit Trail", value: `${sraReportPreview.sections.auditTrail.entryCount} event(s)` },
                ].map((row, i) => (
                  <div key={i} className="flex items-baseline justify-between gap-3 text-sm" data-testid={`sra-preview-row-${i}`}>
                    <span className="text-muted-foreground shrink-0">{row.label}</span>
                    <span className="text-foreground text-right text-xs font-mono">{row.value}</span>
                  </div>
                ))}
              </div>
              {sraReportPreview.disclaimer && (
                <div className="bg-muted/40 rounded-md p-3 border border-border" data-testid="sra-report-disclaimer">
                  <p className="text-[11px] text-muted-foreground leading-relaxed">{sraReportPreview.disclaimer}</p>
                </div>
              )}
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setShowSraReportModal(false)} data-testid="button-cancel-sra-report">
                  Cancel
                </Button>
                <Button
                  onClick={async () => { setShowSraReportModal(false); await compileSraReport(); }}
                  disabled={isCompilingReport}
                  className="gap-1.5"
                  data-testid="button-confirm-compile-report"
                >
                  {isCompilingReport ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
                  Compile Report
                </Button>
              </div>
            </div>
          ) : (
            <div className="py-6 text-center text-sm text-muted-foreground" data-testid="sra-report-preview-error">
              Unable to load report preview. You may still compile the report.
              <div className="mt-4 flex justify-end gap-2">
                <Button variant="outline" onClick={() => setShowSraReportModal(false)}>Cancel</Button>
                <Button onClick={async () => { setShowSraReportModal(false); await compileSraReport(); }} disabled={isCompilingReport} className="gap-1.5" data-testid="button-compile-anyway">
                  {isCompilingReport ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
                  Compile Anyway
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Conflict of Interest Check Dialog */}
      <Dialog open={showConflictCheckDialog} onOpenChange={setShowConflictCheckDialog}>
        <DialogContent className="max-w-md" data-testid="dialog-conflict-check">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Shield className="w-5 h-5" />
              Record Conflict of Interest Check
            </DialogTitle>
            <DialogDescription>
              Record the outcome of a conflict of interest check for this matter. SRA Code of Conduct 2019, para 6.1.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="conflict-outcome">Outcome <span className="text-destructive">*</span></Label>
              <Select
                value={conflictCheckOutcome}
                onValueChange={(v) => setConflictCheckOutcome(v as "no_conflict" | "conflict_managed")}
              >
                <SelectTrigger id="conflict-outcome" data-testid="select-conflict-outcome">
                  <SelectValue placeholder="Select outcome..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="no_conflict">No conflict identified</SelectItem>
                  <SelectItem value="conflict_managed">Conflict identified and managed</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="conflict-notes">Notes (optional)</Label>
              <Textarea
                id="conflict-notes"
                placeholder="Record details of the check performed and any relevant considerations..."
                value={conflictCheckNotes}
                onChange={(e) => setConflictCheckNotes(e.target.value)}
                className="resize-none text-sm"
                rows={3}
                data-testid="textarea-conflict-notes"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setShowConflictCheckDialog(false)} disabled={recordConflictCheckMutation.isPending} data-testid="button-cancel-conflict-check">
              Cancel
            </Button>
            <Button
              onClick={() => recordConflictCheckMutation.mutate()}
              disabled={recordConflictCheckMutation.isPending}
              className="gap-1.5"
              data-testid="button-submit-conflict-check"
            >
              {recordConflictCheckMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Shield className="w-4 h-4" />}
              Record Check
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
