import { useQuery, useMutation } from "@tanstack/react-query";
import { MeetingOpenItems } from "@/components/obligations";
import { queryClient, apiRequest, getApiErrorMessage } from "@/lib/queryClient";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { consentDeclinedBlocksBot } from "@shared/liveBotLifecycle";
import { 
  Calendar, 
  Clock, 
  Video, 
  Mail, 
  CheckCircle, 
  XCircle, 
  AlertCircle,
  RefreshCw,
  Bot,
  Send,
  Loader2,
  Users,
  Briefcase,
  Ban,
  CalendarClock,
  Search,
  X,
  ChevronDown,
  ChevronUp,
  Radio,
  Pencil,
  FileText,
  ExternalLink,
  FolderOpen,
  MoreHorizontal,
  Copy,
  Link2,
  Sparkles,
  Plus,
} from "lucide-react";
import { format, formatDistanceToNow, isToday, isTomorrow, isPast, addDays, startOfDay } from "date-fns";
import { useState, useMemo, useEffect } from "react";
import CaseSelectorModal from "@/components/CaseSelectorModal";
import { useLocation } from "wouter";
import type { ScheduledMeeting, Case, Client, MeetingBookingProposal, MeetingBookingSlot, RecordingType } from "@shared/schema";
import { RECORDING_TYPE_LABELS } from "@shared/schema";
import { defaultRecordingTypeForMatterKind, recordingTypesForMatterKind } from "@shared/recordingTypes";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import ConfigurationErrorModal from "@/components/ConfigurationErrorModal";
import ScheduleMeetingModal from "@/components/ScheduleMeetingModal";
import EditBookingProposalDialog from "@/components/EditBookingProposalDialog";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Label } from "@/components/ui/label";
import { isFeatureVisible } from "@/lib/features";
import { useFeatureVisibility } from "@/hooks/useFeatureVisibility";
import { useAuth } from "@/hooks/useAuth";
import {
  attendeeDisplayName,
  consentRecipientOptions,
  isReceivedCalendarMeeting,
} from "@shared/meetingAttendees";
import { Checkbox } from "@/components/ui/checkbox";
import { InMeetingConsentPanel } from "@/components/InMeetingConsentPanel";
import { MeetingBotLiveStatus, useMeetingLive } from "@/components/MeetingBotLiveStatus";
import { isInManualJoinWindow, isInMeetingLiveWindow } from "@shared/meetingBotRejoin";
import { getSafeHttpsMeetingUrl } from "@/lib/meetingUrl";
import { WriteByHandButton } from "@/components/ink/WriteByHandButton";
import { toTitleCase } from "@/lib/utils";
import { LiveBotModal } from "@/components/LiveBotModal";
import { useJoinWithLegalNote } from "@/hooks/useJoinWithLegalNote";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const CASE_STATUS_COLORS: Record<string, string> = {
  pending: "bg-amber-500/10 text-amber-600 border-amber-500/20",
  processing: "bg-blue-500/10 text-blue-500 border-blue-500/20",
  review_required: "bg-amber-500/10 text-amber-700 border-amber-500/25",
  completed: "bg-green-500/10 text-green-500 border-green-500/20",
  failed: "bg-red-500/10 text-red-500 border-red-500/20",
};

const caseStatusIconColor = (status: string) => {
  switch (status) {
    case "pending":
      return "text-amber-500";
    case "processing":
      return "text-blue-500";
    case "review_required":
      return "text-amber-600";
    case "completed":
      return "text-emerald-500";
    case "failed":
      return "text-red-500";
    default:
      return "text-muted-foreground";
  }
};


type MeetingTimeTab = "today" | "tomorrow" | "next7" | "later";

const MEETING_TABS: { value: MeetingTimeTab; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "tomorrow", label: "Tomorrow" },
  { value: "next7", label: "Next 7 days" },
  { value: "later", label: "Later" },
];

/** From the scheduled start until 15 minutes after the scheduled end (must match server). */
function isMeetingInProgress(meeting: ScheduledMeeting, now = Date.now()): boolean {
  if (meeting.status !== "scheduled") return false;
  const start = new Date(meeting.startTime).getTime();
  return start <= now && isInMeetingLiveWindow(meeting, now);
}

/** Join now cue: from 5 minutes before the start until 15 minutes after the scheduled end. */
function isInJoinNowWindow(meeting: ScheduledMeeting, now = Date.now()): boolean {
  if (meeting.status !== "scheduled") return false;
  return isInMeetingLiveWindow(meeting, now);
}

function useNowTick(intervalMs = 15000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

function categorizeMeeting(meeting: ScheduledMeeting): MeetingTimeTab {
  const start = new Date(meeting.startTime);
  if (isToday(start)) return "today";
  if (isTomorrow(start)) return "tomorrow";
  const endOfNext7 = startOfDay(addDays(new Date(), 7));
  // Inclusive of day 7: anything after tomorrow through end of day +7
  if (start <= endOfNext7) return "next7";
  return "later";
}

function useIsDesktop(breakpointPx = 768) {
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia(`(min-width: ${breakpointPx}px)`).matches : true,
  );

  useEffect(() => {
    const mq = window.matchMedia(`(min-width: ${breakpointPx}px)`);
    const onChange = () => setIsDesktop(mq.matches);
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [breakpointPx]);

  return isDesktop;
}

function getConsentStatusBadge(status: string) {
  switch (status) {
    case 'approved':
      return <Badge variant="default" className="bg-green-600"><CheckCircle className="w-3 h-3 mr-1" /> Consented</Badge>;
    case 'declined':
      return <Badge variant="destructive"><XCircle className="w-3 h-3 mr-1" /> Declined</Badge>;
    case 'reschedule_requested':
      return <Badge variant="secondary" className="bg-amber-500 text-white"><Clock className="w-3 h-3 mr-1" /> Reschedule Requested</Badge>;
    case 'sent':
      return <Badge variant="secondary"><Mail className="w-3 h-3 mr-1" /> Sent</Badge>;
    case 'expired':
      return <Badge variant="outline"><AlertCircle className="w-3 h-3 mr-1" /> Expired</Badge>;
    default:
      return <Badge variant="outline"><Clock className="w-3 h-3 mr-1" /> Pending</Badge>;
  }
}

function getBotStatusBadge(status: string | null) {
  if (!status) return null;
  
  switch (status) {
    case 'in_call':
      return <Badge className="bg-blue-600"><Bot className="w-3 h-3 mr-1" /> Recording</Badge>;
    case 'joining':
      return <Badge variant="secondary"><Loader2 className="w-3 h-3 mr-1 animate-spin" /> Joining</Badge>;
    case 'waiting':
      return <Badge variant="outline"><Clock className="w-3 h-3 mr-1" /> Waiting</Badge>;
    case 'done':
      return <Badge className="bg-green-600"><CheckCircle className="w-3 h-3 mr-1" /> Complete</Badge>;
    case 'failed':
      return <Badge variant="destructive"><XCircle className="w-3 h-3 mr-1" /> Failed</Badge>;
    default:
      return null;
  }
}

function getMeetingStatusBadge(status: string) {
  switch (status) {
    case 'cancelled':
      return <Badge variant="destructive"><Ban className="w-3 h-3 mr-1" /> Cancelled</Badge>;
    case 'rescheduled':
      return <Badge variant="secondary"><CalendarClock className="w-3 h-3 mr-1" /> Rescheduled</Badge>;
    case 'completed':
      return <Badge className="bg-green-600"><CheckCircle className="w-3 h-3 mr-1" /> Completed</Badge>;
    default:
      return null;
  }
}

/** Prefer detected platform; otherwise default Meet/Teams from the linked calendar OAuth account. */
function resolveMeetingPlatform(
  meeting: ScheduledMeeting,
): "zoom" | "teams" | "meet" | "webex" | null {
  const p = meeting.meetingPlatform;
  if (p === "zoom" || p === "teams" || p === "meet" || p === "webex") return p;
  if (meeting.calendarProvider === "outlook") return "teams";
  if (meeting.calendarProvider === "google") return "meet";
  return null;
}

function getPlatformIcon(platform: string | null) {
  switch (platform) {
    case "zoom":
      return (
        <Badge variant="outline" className="text-xs">
          Zoom
        </Badge>
      );
    case "teams":
      return (
        <Badge variant="outline" className="text-xs">
          Microsoft Teams
        </Badge>
      );
    case "meet":
      return (
        <Badge variant="outline" className="text-xs">
          Google Meet
        </Badge>
      );
    case "webex":
      return (
        <Badge variant="outline" className="text-xs">
          Webex
        </Badge>
      );
    default:
      return null;
  }
}

function CasePickerDialog({ 
  meeting, 
  open, 
  onOpenChange 
}: { 
  meeting: ScheduledMeeting; 
  open: boolean; 
  onOpenChange: (open: boolean) => void;
}) {
  const { toast } = useToast();
  const [searchQuery, setSearchQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const { data: clientRecords = [] } = useQuery<Client[]>({
    queryKey: ['/api/clients'],
    enabled: open,
  });
  // The meeting's client, when they are on the client list, prefills the new matter.
  const meetingClient = useMemo(() => {
    const email = meeting.clientEmail?.trim().toLowerCase();
    const name = meeting.clientName?.trim().toLowerCase();
    const list = Array.isArray(clientRecords) ? clientRecords : [];
    return (
      (email && list.find((c) => c.email?.trim().toLowerCase() === email)) ||
      (name && list.find((c) => c.name.trim().toLowerCase() === name)) ||
      null
    );
  }, [clientRecords, meeting.clientEmail, meeting.clientName]);
  
  const { data: cases = [], isLoading } = useQuery<Case[]>({
    queryKey: ['/api/cases'],
    enabled: open,
  });

  useEffect(() => {
    if (!open) setSearchQuery('');
  }, [open]);
  
  const filteredCases = cases
    .filter((c) => !c.archived)
    .filter((c) => {
      if (!searchQuery) return true;
      const q = searchQuery.toLowerCase();
      return (
        c.title.toLowerCase().includes(q) ||
        (c.clientName && c.clientName.toLowerCase().includes(q)) ||
        (c.matterReference && c.matterReference.toLowerCase().includes(q))
      );
    })
    .sort(
      (a, b) =>
        new Date(b.updatedAt || b.createdAt).getTime() -
        new Date(a.updatedAt || a.createdAt).getTime()
    );

  const hasScrollableList = filteredCases.length > 5;
  
  const linkCaseMutation = useMutation({
    mutationFn: async (caseId: string | null) => {
      return apiRequest('PATCH', `/api/scheduled-meetings/${meeting.id}`, { caseId });
    },
    onSuccess: (_data, caseId) => {
      toast({ title: caseId ? "Meeting linked to the matter" : "Meeting unlinked" });
      queryClient.invalidateQueries({ queryKey: ['/api/scheduled-meetings'] });
      onOpenChange(false);
    },
    onError: (error: any) => {
      toast({ title: "Failed to link matter", description: error.message, variant: "destructive" });
    },
  });
  
  return (
    <>
    <CaseSelectorModal
      open={creating}
      onOpenChange={setCreating}
      startCreating
      initialTitle={searchQuery.trim() || meeting.title}
      initialClient={meetingClient}
      title="Create new matter"
      description="The meeting will be linked to it."
      onSelect={(created) => {
        setCreating(false);
        linkCaseMutation.mutate(created.id);
      }}
    />
    <Dialog open={open && !creating} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-96 gap-0 overflow-hidden rounded-xl border border-[#e6ddd0] bg-white p-0 shadow-2xl dark:border-border dark:bg-popover"
        data-testid="dialog-case-picker"
      >
        <DialogHeader className="space-y-0 border-b border-[#e8dfd2] bg-white px-4 py-3 pr-12 text-left dark:border-border dark:bg-popover">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <DialogTitle className="text-sm font-semibold leading-none tracking-normal">
                  Link to matter
                </DialogTitle>
                {filteredCases.length > 0 && (
                  <Badge variant="secondary" className="text-xs px-1.5 py-0">
                    {filteredCases.length}
                  </Badge>
                )}
              </div>
              {hasScrollableList && (
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Latest first. Scroll for more.
                </p>
              )}
            </div>
            <Button
              size="sm"
              variant="ghost"
              className="h-7 shrink-0 text-xs px-2 gap-1"
              onClick={() => setCreating(true)}
              data-testid="case-picker-new-matter"
            >
              <Plus className="w-3 h-3" />
              New matter
            </Button>
          </div>
        </DialogHeader>

        <div className="space-y-2 border-b border-[#e8dfd2] px-3 py-3 dark:border-border">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              placeholder="Search matters or clients..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-9 border-[#e8dfd2] bg-white pl-9 shadow-none focus-visible:ring-[#dec27b]/40 dark:border-border"
              data-testid="input-case-search"
            />
          </div>
          {meeting.caseId && (
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-full justify-start text-xs text-muted-foreground hover:text-foreground"
              onClick={() => linkCaseMutation.mutate(null)}
              disabled={linkCaseMutation.isPending}
              data-testid="button-unlink-case"
            >
              <X className="w-3 h-3 mr-1" />
              Unlink current matter
            </Button>
          )}
        </div>

        <ScrollArea className="max-h-[31rem] [&_[data-radix-scroll-area-scrollbar]]:opacity-100">
          {isLoading ? (
            <div className="flex items-center justify-center py-10">
              <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
            </div>
          ) : filteredCases.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-center px-4">
              <Briefcase className="w-8 h-8 text-muted-foreground mb-2" />
              <p className="text-sm text-muted-foreground">
                {searchQuery ? `No matter matches "${searchQuery.trim()}"` : "No matters yet"}
              </p>
              <Button size="sm" className="mt-3 gap-1.5 text-xs" onClick={() => setCreating(true)} data-testid="case-picker-create-empty">
                <Plus className="w-3 h-3" />
                Create a new matter for this meeting
              </Button>
            </div>
          ) : (
            <div className="space-y-2 p-3">
              {filteredCases.map((caseItem) => {
                const isLinked = meeting.caseId === caseItem.id;
                const iconColor = caseStatusIconColor(caseItem.status);

                return (
                  <button
                    key={caseItem.id}
                    type="button"
                    onClick={() => linkCaseMutation.mutate(caseItem.id)}
                    disabled={linkCaseMutation.isPending}
                    className={`flex w-full min-h-20 items-start gap-3 rounded-lg border px-3 py-3 text-left shadow-sm transition-colors dark:hover:bg-accent/20 ${
                      isLinked
                        ? "border-[#dec27b] bg-white hover:bg-[#fff8e7] dark:border-amber-500/30 dark:bg-card dark:hover:bg-amber-500/10"
                        : "border-[#e8dfd2] bg-white hover:bg-[#fbf7ef] dark:border-border dark:bg-card"
                    }`}
                    data-testid={`button-select-case-${caseItem.id}`}
                  >
                    <div
                      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#f4ede2] dark:bg-muted ${iconColor}`}
                    >
                      <FileText className="w-4 h-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-semibold text-foreground leading-tight flex-1 min-w-0 truncate">
                          {caseItem.title}
                        </p>
                        {isLinked && (
                          <Badge variant="outline" className="text-[10px] px-1.5 py-0 shrink-0">
                            Linked
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground mt-1 leading-relaxed truncate">
                        {caseItem.clientName || "Unknown Client"}
                      </p>
                      <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                        <span className="text-[10px] text-muted-foreground/70">
                          {format(
                            new Date(caseItem.updatedAt || caseItem.createdAt),
                            "dd MMM yyyy"
                          )}
                        </span>
                        <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
                          <ExternalLink className="w-2.5 h-2.5" />
                          Link matter
                        </span>
                        <Badge
                          variant="outline"
                          className={`text-[10px] px-1.5 py-0 ml-auto ${CASE_STATUS_COLORS[caseItem.status] || ""}`}
                        >
                          {toTitleCase(caseItem.status)}
                        </Badge>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </ScrollArea>
        {filteredCases.length > 0 && (
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="flex w-full items-center gap-2 border-t border-[#e8dfd2] px-4 py-3 text-left text-xs font-medium text-accent hover:bg-[#fbf7ef] dark:border-border"
            data-testid="case-picker-create-footer"
          >
            <Plus className="w-3.5 h-3.5" />
            Not here? Create a new matter for this meeting
          </button>
        )}
      </DialogContent>
    </Dialog>
    </>
  );
}

function CancelMeetingDialog({
  meeting,
  open,
  onOpenChange,
}: {
  meeting: ScheduledMeeting;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { toast } = useToast();
  const [reason, setReason] = useState('');
  
  const cancelMutation = useMutation({
    mutationFn: async () => {
      return apiRequest('POST', `/api/scheduled-meetings/${meeting.id}/cancel`, { reason });
    },
    onSuccess: (data: any) => {
      toast(
        data?.calendarMessage
          ? { title: "Meeting cancelled", description: data.calendarMessage, duration: 10000 }
          : { title: "Meeting cancelled" },
      );
      queryClient.invalidateQueries({ queryKey: ['/api/scheduled-meetings'] });
      onOpenChange(false);
    },
    onError: (error: any) => {
      toast({ title: "Failed to cancel meeting", description: getApiErrorMessage(error, "Please try again."), variant: "destructive" });
    },
  });
  
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="dialog-cancel-meeting">
        <DialogHeader>
          <DialogTitle>Cancel Meeting</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 pt-2">
          <p className="text-sm text-muted-foreground">
            Are you sure you want to cancel <span className="font-medium text-foreground">{meeting.title}</span>?
          </p>
          <div>
            <Label>Reason (optional)</Label>
            <Textarea
              placeholder="Reason for cancellation..."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              data-testid="input-cancel-reason"
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} data-testid="button-cancel-dismiss">
            Keep Meeting
          </Button>
          <Button
            variant="destructive"
            onClick={() => cancelMutation.mutate()}
            disabled={cancelMutation.isPending}
            data-testid="button-confirm-cancel"
          >
            {cancelMutation.isPending ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Ban className="w-4 h-4 mr-1" />}
            Cancel Meeting
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditMeetingDialog({
  meeting,
  open,
  onOpenChange,
}: {
  meeting: ScheduledMeeting;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { toast } = useToast();
  const [title, setTitle] = useState(meeting.title);
  const [newDate, setNewDate] = useState("");
  const [newTime, setNewTime] = useState("");
  const [meetingLink, setMeetingLink] = useState(meeting.meetingUrl ?? "");

  useEffect(() => {
    if (!open) return;
    const start = new Date(meeting.startTime);
    setTitle(meeting.title);
    setNewDate(format(start, "yyyy-MM-dd"));
    setNewTime(format(start, "HH:mm"));
    setMeetingLink(meeting.meetingUrl ?? "");
  }, [open, meeting]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const trimmedTitle = title.trim();
      if (!trimmedTitle) {
        throw new Error("Title is required");
      }
      if (!newDate || !newTime) {
        throw new Error("Date and time are required");
      }

      const newStartTime = new Date(`${newDate}T${newTime}`);
      if (isNaN(newStartTime.getTime())) {
        throw new Error("Invalid date or time");
      }

      const originalStart = new Date(meeting.startTime);
      // The form only holds whole minutes, so seconds must not count as a change of time.
      const timeChanged = format(newStartTime, "yyyy-MM-dd'T'HH:mm") !== format(originalStart, "yyyy-MM-dd'T'HH:mm");
      const titleChanged = trimmedTitle !== meeting.title;
      const trimmedLink = meetingLink.trim();
      const linkChanged = !!trimmedLink && trimmedLink !== (meeting.meetingUrl ?? "");

      if (!timeChanged && !titleChanged && !linkChanged) {
        throw new Error("No changes to save");
      }

      // Saved first: a time change creates a replacement meeting that copies the link.
      if (linkChanged) {
        await apiRequest("POST", `/api/scheduled-meetings/${meeting.id}/set-url`, {
          meetingUrl: trimmedLink,
        });
      }

      if (timeChanged) {
        if (newStartTime <= new Date()) {
          throw new Error("Start time must be in the future");
        }
        const endTimeDiff = meeting.endTime
          ? new Date(meeting.endTime).getTime() - originalStart.getTime()
          : 60 * 60 * 1000;
        const newEndTime = new Date(newStartTime.getTime() + endTimeDiff);
        return apiRequest("POST", `/api/scheduled-meetings/${meeting.id}/reschedule`, {
          newStartTime: newStartTime.toISOString(),
          newEndTime: newEndTime.toISOString(),
          ...(titleChanged ? { title: trimmedTitle } : {}),
        });
      }

      if (titleChanged) {
        return apiRequest("PATCH", `/api/scheduled-meetings/${meeting.id}`, {
          title: trimmedTitle,
        });
      }
    },
    onSuccess: () => {
      toast({ title: "Meeting updated" });
      queryClient.invalidateQueries({ queryKey: ["/api/scheduled-meetings"] });
      onOpenChange(false);
    },
    onError: (error: Error) => {
      toast({
        title: "Failed to update meeting",
        description: getApiErrorMessage(error, error.message),
        variant: "destructive",
      });
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="dialog-edit-meeting">
        <DialogHeader>
          <DialogTitle>Edit Meeting</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 pt-2">
          <div>
            <Label htmlFor="edit-meeting-title">Title</Label>
            <Input
              id="edit-meeting-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              data-testid="input-edit-meeting-title"
            />
          </div>
          <div>
            <Label htmlFor="edit-meeting-date">Date</Label>
            <Input
              id="edit-meeting-date"
              type="date"
              value={newDate}
              onChange={(e) => setNewDate(e.target.value)}
              min={format(new Date(), "yyyy-MM-dd")}
              data-testid="input-edit-meeting-date"
            />
          </div>
          <div>
            <Label htmlFor="edit-meeting-time">Time</Label>
            <Input
              id="edit-meeting-time"
              type="time"
              value={newTime}
              onChange={(e) => setNewTime(e.target.value)}
              data-testid="input-edit-meeting-time"
            />
          </div>
          <div>
            <Label htmlFor="edit-meeting-link">Meeting link</Label>
            <Input
              id="edit-meeting-link"
              value={meetingLink}
              onChange={(e) => setMeetingLink(e.target.value)}
              placeholder="Paste the Teams, Zoom, Meet or Webex join link"
              data-testid="input-edit-meeting-link"
            />
          </div>
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            data-testid="button-edit-meeting-dismiss"
          >
            Cancel
          </Button>
          <Button
            onClick={() => saveMutation.mutate()}
            disabled={saveMutation.isPending || !title.trim() || !newDate || !newTime}
            data-testid="button-confirm-edit-meeting"
          >
            {saveMutation.isPending ? (
              <Loader2 className="w-4 h-4 mr-1 animate-spin" />
            ) : (
              <CalendarClock className="w-4 h-4 mr-1" />
            )}
            Save changes
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type ConsentRecipientRecord = { email: string; emailStatus: string; response: string };

function consentResponseLabel(record: ConsentRecipientRecord): string {
  if (record.response === "granted") return "Agreed";
  if (record.response === "declined") return "Declined";
  if (record.response === "reschedule_requested") return "Asked to reschedule";
  return "Sent, no reply yet";
}

function SendConsentDialog({
  meeting,
  open,
  onOpenChange,
}: {
  meeting: ScheduledMeeting;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { toast } = useToast();
  const { user } = useAuth();
  const [selected, setSelected] = useState<string[]>([]);
  const options = consentRecipientOptions(meeting.attendees, user?.email);

  const { data: records = [], isLoading } = useQuery<ConsentRecipientRecord[]>({
    queryKey: [`/api/scheduled-meetings/${meeting.id}/consent-recipients`],
    enabled: open,
  });

  const recordFor = (email: string) =>
    records.find(
      (r) => r.email.toLowerCase() === email.toLowerCase() && r.emailStatus !== "failed",
    );

  useEffect(() => {
    if (open) setSelected([]);
  }, [open]);

  const sendMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ sent: string[]; failed: string[] }>(
        "POST",
        `/api/scheduled-meetings/${meeting.id}/send-consent`,
        { recipients: selected },
      ),
    onSuccess: ({ sent, failed }) => {
      if (failed.length > 0) {
        toast({
          title: `Sent to ${sent.length}, failed for ${failed.length}`,
          description: `Not sent to ${failed.join(", ")}. Please try again.`,
          variant: "destructive",
        });
      } else {
        toast({
          title: sent.length === 1 ? "Consent email sent" : `${sent.length} consent emails sent`,
          description: "Check it has arrived, as it can land in spam.",
        });
      }
      queryClient.invalidateQueries({ queryKey: ["/api/scheduled-meetings"] });
      queryClient.invalidateQueries({
        queryKey: [`/api/scheduled-meetings/${meeting.id}/consent-recipients`],
      });
      onOpenChange(false);
    },
    onError: (error: Error) => {
      toast({
        title: "Failed to send consent",
        description: getApiErrorMessage(error, error.message),
        variant: "destructive",
      });
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="dialog-send-consent">
        <DialogHeader>
          <DialogTitle>Send consent email</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 pt-2">
          {options.length === 0 ? (
            <p className="text-sm text-muted-foreground" data-testid="text-no-consent-recipients">
              No attendees found on this invitation. Refresh your meetings and try again.
            </p>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                Everyone you ask must agree. If anyone declines, LegalNote won't record this meeting.
              </p>
              {options.map((attendee) => {
                const record = recordFor(attendee.email);
                const name = attendeeDisplayName(attendee.name);
                return (
                  <label
                    key={attendee.email}
                    className="flex items-start gap-3 text-sm"
                    data-testid={`option-consent-recipient-${attendee.email}`}
                  >
                    <Checkbox
                      className="mt-0.5"
                      checked={!!record || selected.includes(attendee.email)}
                      disabled={!!record || isLoading}
                      onCheckedChange={(checked) =>
                        setSelected((current) =>
                          checked
                            ? [...current, attendee.email]
                            : current.filter((email) => email !== attendee.email),
                        )
                      }
                    />
                    <span className="min-w-0 break-words">
                      {name ? `${name} (${attendee.email})` : attendee.email}
                      {attendee.organizer ? " - organiser" : ""}
                      {record && (
                        <span className="block text-xs text-muted-foreground">
                          {consentResponseLabel(record)}
                        </span>
                      )}
                    </span>
                  </label>
                );
              })}
            </>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} data-testid="button-send-consent-dismiss">
            Cancel
          </Button>
          <Button
            onClick={() => sendMutation.mutate()}
            disabled={selected.length === 0 || sendMutation.isPending}
            data-testid="button-confirm-send-consent"
          >
            {sendMutation.isPending ? (
              <Loader2 className="w-4 h-4 mr-1 animate-spin" />
            ) : (
              <Send className="w-4 h-4 mr-1" />
            )}
            {selected.length > 1 ? `Send ${selected.length} emails` : "Send"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A briefing counts as ready for this meeting when it was prepared in the six hours before it starts. */
const BRIEFING_FRESH_MS = 6 * 60 * 60 * 1000;

/**
 * Opens the matter's briefing for a meeting. Only shown when the meeting is filed to a matter,
 * because the briefing is drawn from earlier notes on that matter.
 */
function MeetingBriefingButton({ meeting, compact = false }: { meeting: ScheduledMeeting; compact?: boolean }) {
  const [, setLocation] = useLocation();
  const caseId = meeting.caseId;
  const { data: brief } = useQuery<{ id: string; generatedAt: string } | null>({
    queryKey: [`/api/cases/${caseId}/pre-meeting-briefing`],
    enabled: !!caseId,
    staleTime: 60_000,
  });
  if (!caseId) return null;
  const start = new Date(meeting.startTime).getTime();
  const ready = !!brief && new Date(brief.generatedAt).getTime() >= start - BRIEFING_FRESH_MS;
  const label = ready ? "Briefing ready" : "Briefing";
  return (
    <Button
      size="sm"
      variant={compact ? "ghost" : "outline"}
      className={compact ? "h-8 px-2" : ""}
      onClick={() => setLocation(`/case/${caseId}?section=briefing`)}
      title={ready ? "Open the briefing prepared for this meeting" : "Open or prepare a briefing from earlier notes on this matter"}
      data-testid={`button-meeting-briefing-${meeting.id}`}
    >
      {ready ? (
        <span className="w-1.5 h-1.5 rounded-full bg-[#B08A45] shadow-[0_0_0_3px_rgba(176,138,69,0.2)]" aria-hidden="true" />
      ) : (
        <Sparkles className="w-3.5 h-3.5" />
      )}
      <span className={compact ? "sr-only sm:not-sr-only sm:ml-1 text-xs" : "ml-1"}>{label}</span>
    </Button>
  );
}

function MeetingCard({ meeting, onUpdate }: { meeting: ScheduledMeeting; onUpdate: () => void }) {
  const calendarAutoRecordVisible = useFeatureVisibility("calendarAutoRecord");
  const { toast } = useToast();
  const now = useNowTick();
  const [showCaseDialog, setShowCaseDialog] = useState(false);
  const [showCancelDialog, setShowCancelDialog] = useState(false);
  const [showEditDialog, setShowEditDialog] = useState(false);
  const [showLiveBotModal, setShowLiveBotModal] = useState(false);
  const [allocateLater, setAllocateLater] = useState(false);
  const [resolvedJoinUrl, setResolvedJoinUrl] = useState<string | null>(null);
  const [refreshingJoinUrl, setRefreshingJoinUrl] = useState(false);
  /** URL passed into LiveBot for this open - avoids a race with resolvedJoinUrl state. */
  const [liveBotLaunchUrl, setLiveBotLaunchUrl] = useState<string | null>(null);
  const joinWithLegalNote = useJoinWithLegalNote();

  const safeJoinUrl = getSafeHttpsMeetingUrl(meeting.meetingUrl) || resolvedJoinUrl;

  const openLiveBot = async (deferMatter: boolean) => {
    setAllocateLater(deferMatter);
    let url = getSafeHttpsMeetingUrl(meeting.meetingUrl) || resolvedJoinUrl;
    if (!url && meeting.calendarEventId && !String(meeting.calendarEventId).startsWith("rescheduled-")) {
      setRefreshingJoinUrl(true);
      try {
        const updated = await apiRequest<ScheduledMeeting>(
          "POST",
          `/api/scheduled-meetings/${meeting.id}/refresh-url`,
        );
        url = getSafeHttpsMeetingUrl(updated.meetingUrl);
        if (url) {
          setResolvedJoinUrl(url);
          queryClient.invalidateQueries({ queryKey: ["/api/scheduled-meetings"] });
          onUpdate();
        }
      } catch (error) {
        toast({
          title: "Could not load meeting link from calendar",
          description: getApiErrorMessage(
            error,
            "Paste the join URL on the next screen, or check the calendar event.",
          ),
          variant: "destructive",
        });
      } finally {
        setRefreshingJoinUrl(false);
      }
    }
    setLiveBotLaunchUrl(url);
    setShowLiveBotModal(true);
  };
  
  const startTime = new Date(meeting.startTime);
  const inProgress = isMeetingInProgress(meeting, now);
  const joinNow = isInJoinNowWindow(meeting, now);
  // Includes a meeting marked complete when LegalNote left early, so it can go back in.
  const liveWindow = isInMeetingLiveWindow(meeting, now);
  const isMeetingSoon =
    !joinNow && !isPast(startTime) && startTime.getTime() - now < 30 * 60 * 1000;
  const isActive = meeting.status === 'scheduled';
  // What LegalNote is actually doing in this meeting (its recording record, not the meeting's).
  const live = useMeetingLive(meeting);
  const legalNoteIn = live.state === "joining" || live.state === "waiting" || live.state === "in";
  
  const updateMutation = useMutation({
    mutationFn: async (updates: Partial<ScheduledMeeting>) => {
      return apiRequest('PATCH', `/api/scheduled-meetings/${meeting.id}`, updates);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/scheduled-meetings'] });
      onUpdate();
    },
  });
  
  const [showConsentDialog, setShowConsentDialog] = useState(false);
  const canSendConsent =
    !meeting.autoRecordEnabled &&
    // Approved too: more people can still be asked, and everyone must agree.
    ['pending', 'sent', 'approved'].includes(meeting.consentStatus ?? 'pending') &&
    (consentRecipientOptions(meeting.attendees).length > 0 || !!meeting.clientEmail);

  const deployBotMutation = useMutation({
    mutationFn: async () => {
      return apiRequest('POST', `/api/scheduled-meetings/${meeting.id}/deploy-bot`);
    },
    onSuccess: () => {
      toast({ title: "LegalNote is joining", description: "LegalNote is joining the meeting." });
      queryClient.invalidateQueries({ queryKey: ['/api/scheduled-meetings'] });
    },
    onError: (error: any) => {
      toast({ title: "LegalNote couldn't join", description: error.message, variant: "destructive" });
    },
  });
  
  const handleToggleAutoRecord = (enabled: boolean) => {
    updateMutation.mutate({ autoRecordEnabled: enabled });
  };

  const { data: linkedCase } = useQuery<Case>({
    queryKey: ['/api/cases', meeting.caseId],
    queryFn: () => fetch(`/api/cases/${meeting.caseId}`).then(r => r.ok ? r.json() : null),
    enabled: !!meeting.caseId,
  });
  
  return (
    <>
      <Card
        className={`${
          joinNow && isActive
            ? "border-emerald-500/70 shadow-sm ring-1 ring-emerald-500/20"
            : isMeetingSoon && isActive
              ? "border-primary"
              : ""
        } ${!isActive ? "opacity-75" : ""}`}
        data-testid={`meeting-card-${meeting.id}`}
      >
        <CardContent className="p-4">
          <div className="flex flex-col gap-3">
            <div className="flex items-start justify-between gap-4">
              <div className="flex-1 min-w-0">
                <h3 className="font-medium truncate" data-testid={`meeting-title-${meeting.id}`}>{meeting.title}</h3>
                <div className="flex items-center gap-2 text-sm text-muted-foreground mt-1 flex-wrap">
                  <Calendar className="w-4 h-4 flex-shrink-0" />
                  <span>
                    {isToday(startTime) ? 'Today' : isTomorrow(startTime) ? 'Tomorrow' : format(startTime, 'EEE, MMM d')}
                    {' at '}
                    {format(startTime, 'h:mm a')}
                  </span>
                  {joinNow && isActive ? (
                    <span className="text-xs text-emerald-700 dark:text-emerald-400">
                      (scheduled start {formatDistanceToNow(startTime, { addSuffix: true })})
                    </span>
                  ) : !isPast(startTime) && isActive ? (
                    <span className="text-xs">({formatDistanceToNow(startTime, { addSuffix: true })})</span>
                  ) : null}
                </div>
              </div>
              
              {isActive && calendarAutoRecordVisible && (
                <div className="flex items-center gap-2 flex-shrink-0">
                  <label className="text-xs text-muted-foreground">Auto-record</label>
                  <Switch
                    checked={meeting.autoRecordEnabled}
                    onCheckedChange={handleToggleAutoRecord}
                    disabled={updateMutation.isPending}
                    data-testid={`toggle-autorecord-${meeting.id}`}
                  />
                </div>
              )}
            </div>
            
            <div className="flex flex-wrap items-center gap-2">
              {legalNoteIn && (
                <Badge
                  className={live.state === "in" && live.consentConfirmed ? "bg-[#A8322D] hover:bg-[#A8322D] text-white" : "bg-amber-600 hover:bg-amber-600 text-white"}
                  data-testid={`badge-legalnote-live-${meeting.id}`}
                >
                  <Radio className="w-3 h-3 mr-1 animate-pulse" />
                  {live.state === "in"
                    ? live.consentConfirmed
                      ? "Recording"
                      : "LegalNote in, awaiting consent"
                    : live.state === "waiting"
                      ? "LegalNote waiting to be admitted"
                      : "LegalNote joining"}
                </Badge>
              )}
              {joinNow && isActive && !legalNoteIn && (
                <Badge
                  className="bg-emerald-600 hover:bg-emerald-600 text-white"
                  data-testid={`badge-in-progress-${meeting.id}`}
                >
                  <Radio className="w-3 h-3 mr-1 animate-pulse" />
                  {inProgress ? "In progress - join now" : "Starting soon - join now"}
                </Badge>
              )}
              {getMeetingStatusBadge(meeting.status)}
              {/* Consent taken in the meeting counts; the emailed request's "Pending" would mislead. */}
              {isActive &&
                (legalNoteIn
                  ? live.consentConfirmed && getConsentStatusBadge("approved")
                  : getConsentStatusBadge(meeting.consentStatus))}
              {!(meeting.meetingImportId && liveWindow) && getBotStatusBadge(meeting.botStatus)}
              {getPlatformIcon(resolveMeetingPlatform(meeting))}
              
              {linkedCase && (
                <Badge variant="secondary" data-testid={`badge-linked-case-${meeting.id}`}>
                  <Briefcase className="w-3 h-3 mr-1" />
                  {linkedCase.title}
                </Badge>
              )}
            </div>

            {linkedCase && isActive && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <FileText className="w-4 h-4" />
                <span id={`meeting-type-label-${meeting.id}`}>Meeting type</span>
                <Select
                  value={meeting.recordingType || defaultRecordingTypeForMatterKind(linkedCase.matterKind)}
                  onValueChange={(value) =>
                    updateMutation.mutate(
                      { recordingType: value },
                      {
                        onError: (error: any) =>
                          toast({
                            title: "Could not set the meeting type",
                            description: getApiErrorMessage(error, error.message),
                            variant: "destructive",
                          }),
                      },
                    )
                  }
                  disabled={updateMutation.isPending}
                >
                  <SelectTrigger
                    className="h-8 w-auto min-w-40 text-xs"
                    aria-labelledby={`meeting-type-label-${meeting.id}`}
                    data-testid={`select-meeting-type-${meeting.id}`}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {recordingTypesForMatterKind(linkedCase.matterKind).map((value) => (
                      <SelectItem key={value} value={value}>
                        {RECORDING_TYPE_LABELS[value as RecordingType] ?? value}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            
            {meeting.clientEmail && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Users className="w-4 h-4" />
                <span>
                  {isReceivedCalendarMeeting(meeting.attendees) ? "Consent recipient" : "Client"}:{" "}
                  {attendeeDisplayName(meeting.clientName) || meeting.clientEmail}
                  {attendeeDisplayName(meeting.clientName) && (
                    <span className="text-xs"> ({meeting.clientEmail})</span>
                  )}
                </span>
              </div>
            )}
            {isActive && isReceivedCalendarMeeting(meeting.attendees) && (
              <p className="text-xs text-muted-foreground" data-testid={`text-guest-join-note-${meeting.id}`}>
                You're a guest on this meeting. The host may need to admit LegalNote, and their settings could block it.
              </p>
            )}
            {isActive && meeting.guestClaimToken && !meeting.clientEmail && (
              <p className="text-sm text-muted-foreground" data-testid={`text-awaiting-guest-email-${meeting.id}`}>
                Waiting for them to add their email on the guest link.
              </p>
            )}

            {/* LegalNote's status and the consent step stay on the card for the whole meeting. */}
            {meeting.meetingImportId && liveWindow && (
              <>
                <MeetingBotLiveStatus meeting={meeting} />
                <InMeetingConsentPanel
                  key={meeting.meetingImportId}
                  importId={meeting.meetingImportId}
                  caseId={meeting.caseId}
                  compact
                />
              </>
            )}
            
            {meeting.cancellationReason && meeting.status === 'cancelled' && (
              <p className="text-xs text-muted-foreground italic">Reason: {meeting.cancellationReason}</p>
            )}
            
            {isActive && (
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t">
                {(safeJoinUrl || joinNow) ? (
                  <div className="flex items-stretch">
                    {/* One click from an hour before the start: opens the meeting and sends LegalNote in,
                        with consent taken in the meeting strip. The form only opens when the link is missing
                        or the meeting is further off.
                        The server refuses a second bot, so pressing it again just reopens the meeting. */}
                    <Button
                      size="sm"
                      className={`rounded-r-none ${joinNow ? "bg-emerald-600 hover:bg-emerald-700 text-white" : ""}`}
                      onClick={() =>
                        legalNoteIn && safeJoinUrl
                          ? window.open(safeJoinUrl, "_blank", "noopener,noreferrer")
                          : safeJoinUrl && isInManualJoinWindow(meeting, now)
                            ? joinWithLegalNote.join(meeting, safeJoinUrl)
                            : openLiveBot(false)
                      }
                      disabled={refreshingJoinUrl || joinWithLegalNote.pending}
                      data-testid={`button-join-with-legalnote-${meeting.id}`}
                    >
                      {refreshingJoinUrl || joinWithLegalNote.pending ? (
                        <Loader2 className="w-3 h-3 mr-1 animate-spin" />
                      ) : (
                        <Video className="w-3 h-3 mr-1" />
                      )}
                      {refreshingJoinUrl ? "Loading link…" : legalNoteIn && safeJoinUrl ? "Open the meeting" : "Join with LegalNote"}
                    </Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          size="sm"
                          className={`rounded-l-none border-l px-2 ${
                            joinNow
                              ? "bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-500"
                              : ""
                          }`}
                          aria-label="More join options"
                          data-testid={`button-join-options-${meeting.id}`}
                        >
                          <ChevronDown className="w-3.5 h-3.5" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start">
                        <DropdownMenuItem
                          onClick={() => openLiveBot(true)}
                          data-testid={`menu-join-allocate-later-${meeting.id}`}
                        >
                          Join &amp; allocate to matter later
                        </DropdownMenuItem>
                        {safeJoinUrl && (
                          <DropdownMenuItem
                            onClick={() => window.open(safeJoinUrl, "_blank", "noopener,noreferrer")}
                            data-testid={`menu-join-without-legalnote-${meeting.id}`}
                          >
                            Open meeting without LegalNote
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                ) : null}

                <MeetingBriefingButton meeting={meeting} />
                <MeetingOpenItems caseId={meeting.caseId} />

                {/* Desktop: full secondary actions */}
                <div className="hidden md:contents">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setShowCaseDialog(true)}
                    data-testid={`button-link-case-${meeting.id}`}
                  >
                    <Briefcase className="w-3 h-3 mr-1" />
                    {meeting.caseId ? 'Change Case' : 'Link Case'}
                  </Button>

                  {meeting.guestClaimToken && !meeting.clientEmail && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        const url = `${window.location.origin}/join/${meeting.guestClaimToken}`;
                        navigator.clipboard.writeText(url).then(
                          () => toast({ title: "Guest link copied" }),
                          () => toast({ title: "Could not copy link", description: url, variant: "destructive" }),
                        );
                      }}
                      data-testid={`button-copy-guest-link-${meeting.id}`}
                    >
                      <Copy className="w-3 h-3 mr-1" />
                      Copy guest link
                    </Button>
                  )}

                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setShowEditDialog(true)}
                    data-testid={`button-edit-meeting-${meeting.id}`}
                  >
                    <Pencil className="w-3 h-3 mr-1" />
                    Edit Meeting
                  </Button>
                  
                  <WriteByHandButton meeting={meeting} caseTitle={linkedCase?.title ?? null} />

                  {canSendConsent && (
                    <Button 
                      size="sm" 
                      variant="outline"
                      onClick={() => setShowConsentDialog(true)}
                      data-testid={`button-send-consent-${meeting.id}`}
                    >
                      <Send className="w-3 h-3 mr-1" />
                      Send Consent
                    </Button>
                  )}
                  
                  {meeting.autoRecordEnabled && meeting.meetingUrl && !meeting.recallBotId && !consentDeclinedBlocksBot(meeting.consentStatus) && (
                    <Button 
                      size="sm"
                      onClick={() => deployBotMutation.mutate()}
                      disabled={deployBotMutation.isPending}
                      data-testid={`button-deploy-bot-${meeting.id}`}
                    >
                      {deployBotMutation.isPending ? (
                        <Loader2 className="w-3 h-3 mr-1 animate-spin" />
                      ) : (
                        <Bot className="w-3 h-3 mr-1" />
                      )}
                      Send LegalNote
                    </Button>
                  )}
                  
                  <div className="flex-1" />
                  
                  <Button
                    size="sm"
                    variant="outline"
                    className="text-destructive"
                    onClick={() => setShowCancelDialog(true)}
                    data-testid={`button-cancel-meeting-${meeting.id}`}
                  >
                    <Ban className="w-3 h-3 mr-1" />
                    Cancel
                  </Button>
                </div>

                {/* Mobile: secondary actions in overflow */}
                <div className="flex md:hidden items-center gap-2 ml-auto">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        size="sm"
                        variant="outline"
                        aria-label="More meeting actions"
                        data-testid={`button-meeting-more-${meeting.id}`}
                      >
                        <MoreHorizontal className="w-4 h-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-52">
                      <DropdownMenuItem
                        onClick={() => setShowCaseDialog(true)}
                        data-testid={`menu-link-case-${meeting.id}`}
                      >
                        <Briefcase className="w-4 h-4 mr-2" />
                        {meeting.caseId ? 'Change Case' : 'Link Case'}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => setShowEditDialog(true)}
                        data-testid={`menu-edit-meeting-${meeting.id}`}
                      >
                        <Pencil className="w-4 h-4 mr-2" />
                        Edit Meeting
                      </DropdownMenuItem>
                      {meeting.guestClaimToken && !meeting.clientEmail && (
                        <DropdownMenuItem
                          onClick={() => {
                            const url = `${window.location.origin}/join/${meeting.guestClaimToken}`;
                            navigator.clipboard.writeText(url).then(
                              () => toast({ title: "Guest link copied" }),
                              () => toast({ title: "Could not copy link", description: url, variant: "destructive" }),
                            );
                          }}
                          data-testid={`menu-copy-guest-link-${meeting.id}`}
                        >
                          <Copy className="w-4 h-4 mr-2" />
                          Copy guest link
                        </DropdownMenuItem>
                      )}
                      {canSendConsent && (
                        <DropdownMenuItem
                          onClick={() => setShowConsentDialog(true)}
                          data-testid={`menu-send-consent-${meeting.id}`}
                        >
                          <Send className="w-4 h-4 mr-2" />
                          Send Consent
                        </DropdownMenuItem>
                      )}
                      {meeting.autoRecordEnabled && meeting.meetingUrl && !meeting.recallBotId && !consentDeclinedBlocksBot(meeting.consentStatus) && (
                        <DropdownMenuItem
                          onClick={() => deployBotMutation.mutate()}
                          disabled={deployBotMutation.isPending}
                          data-testid={`menu-deploy-bot-${meeting.id}`}
                        >
                          <Bot className="w-4 h-4 mr-2" />
                          Send LegalNote
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem
                        onClick={() => setShowCancelDialog(true)}
                        className="text-destructive focus:text-destructive"
                        data-testid={`menu-cancel-meeting-${meeting.id}`}
                      >
                        <Ban className="w-4 h-4 mr-2" />
                        Cancel meeting
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>
      
      <CasePickerDialog
        meeting={meeting}
        open={showCaseDialog}
        onOpenChange={setShowCaseDialog}
      />
      <LiveBotModal
        open={showLiveBotModal}
        onOpenChange={(next) => {
          setShowLiveBotModal(next);
          if (!next) {
            setAllocateLater(false);
            setLiveBotLaunchUrl(null);
          }
        }}
        caseId={allocateLater ? null : meeting.caseId}
        caseTitle={allocateLater ? undefined : (linkedCase?.title || meeting.title)}
        recordingType={allocateLater ? null : meeting.recordingType}
        scheduledMeetingId={meeting.id}
        initialMeetingUrl={liveBotLaunchUrl || safeJoinUrl}
        suggestedClientName={meeting.clientName || linkedCase?.clientName || undefined}
        allocateLater={allocateLater}
      />
      <CancelMeetingDialog
        meeting={meeting}
        open={showCancelDialog}
        onOpenChange={setShowCancelDialog}
      />
      <EditMeetingDialog
        meeting={meeting}
        open={showEditDialog}
        onOpenChange={setShowEditDialog}
      />
      <SendConsentDialog
        meeting={meeting}
        open={showConsentDialog}
        onOpenChange={setShowConsentDialog}
      />
    </>
  );
}

/** Compact overflow row for “See more” - time | title | platform | actions */
function MeetingCompactRow({ meeting }: { meeting: ScheduledMeeting; onUpdate?: () => void }) {
  const [showCaseDialog, setShowCaseDialog] = useState(false);
  const [showCancelDialog, setShowCancelDialog] = useState(false);
  const [showEditDialog, setShowEditDialog] = useState(false);
  const now = useNowTick();
  const startTime = new Date(meeting.startTime);
  const isActive = meeting.status === "scheduled";
  const inProgress = isMeetingInProgress(meeting, now);
  const joinNow = isInJoinNowWindow(meeting, now);
  const safeJoinUrl = getSafeHttpsMeetingUrl(meeting.meetingUrl);
  const joinWithLegalNote = useJoinWithLegalNote();
  const compactLiveWindow = isInManualJoinWindow(meeting, Date.now());

  return (
    <>
      <div
        className={`flex items-center gap-2 sm:gap-3 py-2.5 px-2 border-b last:border-b-0 min-w-0 ${
          joinNow ? "bg-emerald-500/5" : ""
        }`}
        data-testid={`meeting-compact-${meeting.id}`}
      >
        <div className="w-14 sm:w-16 flex-shrink-0 text-xs text-muted-foreground tabular-nums">
          {format(startTime, "h:mm a")}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium truncate">{meeting.title}</p>
          <p className="text-xs text-muted-foreground truncate">
            {inProgress
              ? "In progress - join now"
              : joinNow
                ? "Starting soon - join now"
                : isToday(startTime)
                  ? "Today"
                  : isTomorrow(startTime)
                    ? "Tomorrow"
                    : format(startTime, "EEE, MMM d")}
          </p>
        </div>
        <div className="hidden sm:flex flex-shrink-0 items-center gap-1">
          {joinNow && (
            <Badge className="bg-emerald-600 text-white text-[10px] px-1.5 py-0">
              {inProgress ? "Live" : "Soon"}
            </Badge>
          )}
          {getPlatformIcon(resolveMeetingPlatform(meeting))}
        </div>
        {isActive && (
          <div className="flex items-center gap-1 flex-shrink-0">
            {safeJoinUrl && (
              <Button
                size="sm"
                variant={joinNow ? "default" : "ghost"}
                className={`h-8 px-2 ${joinNow ? "bg-emerald-600 hover:bg-emerald-700 text-white" : ""}`}
                // While the meeting is on, joining brings LegalNote in too.
                onClick={() =>
                  compactLiveWindow
                    ? joinWithLegalNote.join(meeting, safeJoinUrl)
                    : window.open(safeJoinUrl, "_blank", "noopener,noreferrer")
                }
                disabled={joinWithLegalNote.pending}
                data-testid={`button-compact-join-${meeting.id}`}
              >
                <Video className="w-3.5 h-3.5" />
                <span className="sr-only sm:not-sr-only sm:ml-1 text-xs">
                  {compactLiveWindow ? "Join with LegalNote" : "Join"}
                </span>
              </Button>
            )}
            <MeetingBriefingButton meeting={meeting} compact />
            <Button
              size="sm"
              variant="ghost"
              className="h-8 px-2"
              onClick={() => setShowCaseDialog(true)}
              data-testid={`button-compact-link-case-${meeting.id}`}
            >
              <Briefcase className="w-3.5 h-3.5" />
              <span className="sr-only sm:not-sr-only sm:ml-1 text-xs">Case</span>
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-8 px-2"
              onClick={() => setShowEditDialog(true)}
              data-testid={`button-compact-edit-meeting-${meeting.id}`}
            >
              <Pencil className="w-3.5 h-3.5" />
              <span className="sr-only sm:not-sr-only sm:ml-1 text-xs">Edit</span>
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-8 px-2 text-destructive"
              onClick={() => setShowCancelDialog(true)}
              data-testid={`button-compact-cancel-${meeting.id}`}
            >
              <Ban className="w-3.5 h-3.5" />
              <span className="sr-only sm:not-sr-only sm:ml-1 text-xs">Cancel</span>
            </Button>
          </div>
        )}
      </div>
      <CasePickerDialog
        meeting={meeting}
        open={showCaseDialog}
        onOpenChange={setShowCaseDialog}
      />
      <CancelMeetingDialog
        meeting={meeting}
        open={showCancelDialog}
        onOpenChange={setShowCancelDialog}
      />
      <EditMeetingDialog
        meeting={meeting}
        open={showEditDialog}
        onOpenChange={setShowEditDialog}
      />
    </>
  );
}

type ProposalWithSlots = MeetingBookingProposal & {
  slots: MeetingBookingSlot[];
  bookingUrl?: string;
};

/** Personal booking links keep their own times and windows; they're edited on the booking links page. */
const isPersonalLink = (p: { bookingKind?: string | null }) =>
  p.bookingKind === "personal_open" || p.bookingKind === "personal_choose";

export function ScheduledMeetingsViewer() {
  const { toast } = useToast();
  const [, navigate] = useLocation();
  const [showCalendarModal, setShowCalendarModal] = useState(false);
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [editingProposal, setEditingProposal] = useState<ProposalWithSlots | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<MeetingTimeTab>("today");
  const [showMore, setShowMore] = useState(false);
  const isDesktop = useIsDesktop();

  const { data: meetings, isLoading, error, refetch } = useQuery<ScheduledMeeting[]>({
    queryKey: ["/api/scheduled-meetings", { daysAhead: 30 }],
    queryFn: async () => {
      const res = await fetch("/api/scheduled-meetings?daysAhead=30", { credentials: "include" });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message || "Failed to load meetings");
      }
      return res.json();
    },
    refetchInterval: 30000,
  });

  const { data: pendingProposals = [] } = useQuery<ProposalWithSlots[]>({
    queryKey: ["/api/meeting-booking-proposals", { status: "pending" }],
    queryFn: async () => {
      const res = await fetch("/api/meeting-booking-proposals?status=pending", {
        credentials: "include",
      });
      if (!res.ok) return [];
      return res.json();
    },
    refetchInterval: 30000,
  });

  const cancelProposalMutation = useMutation({
    mutationFn: async (id: string) => {
      return apiRequest("POST", `/api/meeting-booking-proposals/${id}/cancel`);
    },
    onSuccess: () => {
      toast({ title: "Proposal cancelled" });
      queryClient.invalidateQueries({ queryKey: ["/api/meeting-booking-proposals"] });
    },
    onError: (error: Error) => {
      toast({
        title: "Could not cancel proposal",
        description: getApiErrorMessage(error, "Please try again."),
        variant: "destructive",
      });
    },
  });

  const copyBookingLink = async (proposal: ProposalWithSlots) => {
    const url = `${window.location.origin}/book/${proposal.token}`;
    try {
      await navigator.clipboard.writeText(url);
      toast({ title: "Booking link copied" });
    } catch {
      toast({
        title: "Could not copy link",
        description: url,
        variant: "destructive",
      });
    }
  };

  const { data: connections, isPending: isConnectionsPending } = useQuery<{
    google: { connected: boolean; needsReconnect?: boolean; reconnectReason?: string; email?: string };
    outlook?: { connected: boolean; needsReconnect?: boolean; reconnectReason?: string; email?: string };
  }>({
    queryKey: ["/api/oauth/connections"],
  });

  const calendarConnected =
    !!connections?.google?.connected || !!connections?.outlook?.connected;
  /** Google/Microsoft stopped accepting the saved sign-in; the solicitor must reconnect. */
  const reconnectProvider: "google" | "outlook" | null = connections?.google?.needsReconnect
    ? "google"
    : connections?.outlook?.needsReconnect
      ? "outlook"
      : null;
  /** Microsoft switched Outlook off for that account: reconnecting won't work until IT restores it. */
  const outlookSwitchedOff =
    reconnectProvider === "outlook" && connections?.outlook?.reconnectReason === "outlook_unavailable";

  const tabCounts = useMemo(() => {
    const counts: Record<MeetingTimeTab, number> = {
      today: 0,
      tomorrow: 0,
      next7: 0,
      later: 0,
    };
    for (const m of meetings || []) {
      counts[categorizeMeeting(m)] += 1;
    }
    return counts;
  }, [meetings]);

  useEffect(() => {
    setShowMore(false);
  }, [activeTab]);

  const filteredMeetings = useMemo(
    () => (meetings || []).filter((m) => categorizeMeeting(m) === activeTab),
    [meetings, activeTab],
  );

  const visibleCap = isDesktop ? 4 : 1;
  const visibleMeetings = filteredMeetings.slice(0, visibleCap);
  const overflowMeetings = filteredMeetings.slice(visibleCap);
  const hasOverflow = overflowMeetings.length > 0;

  const syncMutation = useMutation({
    mutationFn: async () => {
      return apiRequest("POST", "/api/scheduled-meetings/sync");
    },
    onSuccess: (data: any) => {
      const warnings: Array<{ message: string }> = Array.isArray(data?.warnings) ? data.warnings : [];
      toast({
        title: "Meetings refreshed",
        description: [`Found ${data.meetings?.length || 0} upcoming meetings.`, ...warnings.map((w) => w.message)].join(" "),
        ...(warnings.length ? { duration: 12000 } : {}),
      });
      queryClient.invalidateQueries({ queryKey: ["/api/scheduled-meetings"] });
      if (warnings.length) queryClient.invalidateQueries({ queryKey: ["/api/oauth/connections"] });
    },
    onError: (error: any) => {
      if (error.message?.includes("not connected") || error.needsCalendarConnection) {
        queryClient.invalidateQueries({ queryKey: ["/api/oauth/connections"] });
        setShowCalendarModal(true);
      } else {
        toast({
          title: "Refresh failed",
          description: getApiErrorMessage(error, "Please try again shortly."),
          variant: "destructive",
          duration: 12000,
        });
        queryClient.invalidateQueries({ queryKey: ["/api/oauth/connections"] });
      }
    },
  });

  const handleCalendarAction = () => {
    if (!calendarConnected) {
      setShowCalendarModal(true);
      return;
    }
    syncMutation.mutate();
  };

  const handleScheduleClick = () => {
    if (!calendarConnected) {
      setShowCalendarModal(true);
      return;
    }
    setShowScheduleModal(true);
  };

  const handleRefresh = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      await refetch();
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleTabChange = (tab: MeetingTimeTab) => {
    setActiveTab(tab);
  };

  if (error) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Calendar className="w-5 h-5" />
            Upcoming meetings
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="text-center py-8 text-muted-foreground">
            <AlertCircle className="w-12 h-12 mx-auto mb-4 opacity-50" />
            <p>Failed to load meetings</p>
            <p className="text-sm mt-2 max-w-md mx-auto">
              {getApiErrorMessage(error, "Check your connection and try again.")}
            </p>
            <Button variant="outline" size="sm" onClick={handleRefresh} className="mt-4">
              <RefreshCw className="w-4 h-4 mr-2" />
              Retry
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  const totalCount = meetings?.length ?? 0;

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <CardTitle className="flex items-center gap-2 text-lg">
            <Calendar className="w-5 h-5" />
            Upcoming meetings
            {totalCount > 0 && (
              <span className="text-sm font-normal text-muted-foreground">({totalCount})</span>
            )}
          </CardTitle>
          <div className="flex items-center gap-2">
            {isConnectionsPending ? (
              <Button
                size="sm"
                disabled
                aria-busy
                aria-label="Checking calendar connection"
                data-testid="button-calendar-connection-loading"
              >
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Checking…
              </Button>
            ) : (
              <>
                <Button
                  size="sm"
                  onClick={handleScheduleClick}
                  data-testid="button-schedule-meeting"
                >
                  <Video className="w-4 h-4 mr-2" />
                  New meeting
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleCalendarAction}
                  disabled={syncMutation.isPending}
                  data-testid={
                    calendarConnected ? "button-refresh-calendar-meetings" : "button-sync-calendar"
                  }
                >
                  {syncMutation.isPending ? (
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  ) : (
                    <RefreshCw className="w-4 h-4 mr-2" />
                  )}
                  {calendarConnected ? "Refresh" : "Connect calendar"}
                </Button>
              </>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {reconnectProvider && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/40 bg-destructive/5 p-3"
            data-testid="calendar-reconnect-banner"
          >
            <div className="flex items-start gap-2 text-sm">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
              <div>
                <p className="font-medium">
                  {outlookSwitchedOff
                    ? "Outlook has been switched off for your connected Microsoft account"
                    : `Your ${reconnectProvider === "google" ? "Google" : "Outlook"} Calendar needs reconnecting`}
                </p>
                <p className="text-muted-foreground">
                  LegalNote can't see meetings in this calendar, so LegalNote won't join them and new
                  meetings can't be added to it.{" "}
                  {outlookSwitchedOff
                    ? "The Microsoft 365 subscription may have ended, or your IT team turned off LegalNote's access. Ask IT to restore it, then reconnect."
                    : "Reconnecting takes under a minute."}
                </p>
              </div>
            </div>
            <Button
              size="sm"
              onClick={() => {
                window.location.href =
                  reconnectProvider === "google" ? "/api/oauth/connect/google" : "/settings";
              }}
              data-testid="button-calendar-reconnect"
            >
              Reconnect
            </Button>
          </div>
        )}
        {pendingProposals.length > 0 && (
          <div className="space-y-2 rounded-md border border-dashed bg-muted/20 p-3" data-testid="pending-booking-proposals">
            <div className="flex items-center gap-2 text-sm font-medium">
              <Link2 className="w-4 h-4 text-muted-foreground" />
              Awaiting client booking ({pendingProposals.length})
            </div>
            <div className="space-y-2">
              {pendingProposals.map((proposal) => {
                const available = (proposal.slots || []).filter((s) => s.status === "available");
                return (
                  <div
                    key={proposal.id}
                    className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-md border bg-background px-3 py-2"
                    data-testid={`pending-proposal-${proposal.id}`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium truncate">{proposal.title}</p>
                      <p className="text-xs text-muted-foreground truncate">
                        {proposal.clientEmail || proposal.clientName || "Waiting for their email"}
                        {available.length > 0
                          ? ` · ${available.length} option${available.length === 1 ? "" : "s"}`
                          : ""}
                        {" · expires "}
                        {format(new Date(proposal.expiresAt), "d MMM")}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          isPersonalLink(proposal)
                            ? navigate(`/admin/booking-links?edit=${encodeURIComponent(proposal.id)}`)
                            : setEditingProposal(proposal)
                        }
                        data-testid={`button-edit-proposal-${proposal.id}`}
                      >
                        <Pencil className="w-3.5 h-3.5 mr-1" />
                        Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => copyBookingLink(proposal)}
                        data-testid={`button-copy-booking-link-${proposal.id}`}
                      >
                        <Copy className="w-3.5 h-3.5 mr-1" />
                        Copy link
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={cancelProposalMutation.isPending}
                        onClick={() => cancelProposalMutation.mutate(proposal.id)}
                        data-testid={`button-cancel-proposal-${proposal.id}`}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {isLoading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
          </div>
        ) : !meetings || meetings.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground">
            <Video className="w-12 h-12 mx-auto mb-4 opacity-50" />
            <p>No upcoming meetings in the next 30 days</p>
            <p className="text-sm mt-2">
              Create one here or sync your calendar to see upcoming video calls
            </p>
            <Button
              size="sm"
              className="mt-4"
              onClick={handleScheduleClick}
              data-testid="button-schedule-meeting-empty"
            >
              <Video className="w-4 h-4 mr-2" />
              New meeting
            </Button>
          </div>
        ) : (
          <>
            <div
              className="flex items-center gap-1 bg-muted/50 rounded-md p-0.5 border border-border/50 overflow-x-auto"
              role="tablist"
              aria-label="Filter meetings by time"
            >
              {MEETING_TABS.map((tab) => (
                <button
                  key={tab.value}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab.value}
                  onClick={() => handleTabChange(tab.value)}
                  className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                    activeTab === tab.value
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground"
                  }`}
                  data-testid={`button-meetings-tab-${tab.value}`}
                >
                  {tab.label}
                  {tabCounts[tab.value] > 0 && (
                    <span className="ml-1 opacity-70">({tabCounts[tab.value]})</span>
                  )}
                </button>
              ))}
            </div>

            {filteredMeetings.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">
                <Video className="w-10 h-10 mx-auto mb-3 opacity-50" />
                <p className="text-sm">No meetings in this period</p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                  {visibleMeetings.map((meeting) => (
                    <MeetingCard
                      key={meeting.id}
                      meeting={meeting}
                      onUpdate={handleRefresh}
                    />
                  ))}
                </div>

                {hasOverflow && (
                  <div className="space-y-0">
                    <button
                      type="button"
                      onClick={() => setShowMore((v) => !v)}
                      className="w-full flex items-center justify-center gap-1.5 py-2 text-xs font-medium text-muted-foreground hover:text-foreground border border-dashed rounded-md transition-colors"
                      data-testid="button-see-more-meetings"
                    >
                      {showMore ? (
                        <>
                          <ChevronUp className="w-3.5 h-3.5" />
                          Show less
                        </>
                      ) : (
                        <>
                          <ChevronDown className="w-3.5 h-3.5" />
                          See more meetings ({overflowMeetings.length})
                        </>
                      )}
                    </button>
                    {showMore && (
                      <div
                        className="mt-2 rounded-md border bg-muted/20 divide-y-0"
                        data-testid="meetings-overflow-list"
                      >
                        {overflowMeetings.map((meeting) => (
                          <MeetingCompactRow
                            key={meeting.id}
                            meeting={meeting}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </>
        )}
      </CardContent>

      <ConfigurationErrorModal
        open={showCalendarModal}
        onOpenChange={setShowCalendarModal}
        errorType="calendar_not_connected"
      />

      <ScheduleMeetingModal
        open={showScheduleModal}
        onOpenChange={setShowScheduleModal}
        googleConnected={!!connections?.google?.connected && !connections?.google?.needsReconnect}
        outlookConnected={!!connections?.outlook?.connected && !connections?.outlook?.needsReconnect}
        googleEmail={connections?.google?.email}
        outlookEmail={connections?.outlook?.email}
        onNeedsCalendarConnection={() => setShowCalendarModal(true)}
      />

      <EditBookingProposalDialog
        proposal={editingProposal}
        open={!!editingProposal}
        onOpenChange={(open) => {
          if (!open) setEditingProposal(null);
        }}
      />
    </Card>
  );
}
