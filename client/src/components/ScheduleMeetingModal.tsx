import { useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarPlus,
  Loader2,
  Search,
  Briefcase,
  X,
  Video,
  ChevronDown,
  ChevronUp,
  UserPlus,
  Shield,
  Plus,
  Trash2,
  Copy,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, getApiErrorMessage, queryClient } from "@/lib/queryClient";
import { getSafeHttpsMeetingUrl } from "@/lib/meetingUrl";
import { isNoReplyFromServer, scheduleIdempotencyKey } from "@shared/scheduleIdempotency";
import { format } from "date-fns";
import type { Case, Client, MatterKind, ScheduledMeeting } from "@shared/schema";
import {
  nextHalfHourSlot,
  parseLocalDateTime,
  resolveScheduleProvider,
} from "@shared/scheduleMeeting";
import { useAuth } from "@/hooks/useAuth";
import { MATTER_KIND_LABELS } from "@shared/schema";
import { isClientMatterKind } from "@shared/matterKinds";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useFeatureVisibility } from "@/hooks/useFeatureVisibility";

interface ScheduleMeetingModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  googleConnected: boolean;
  outlookConnected: boolean;
  googleEmail?: string | null;
  outlookEmail?: string | null;
  onNeedsCalendarConnection?: () => void;
}

type AttendeeDraft = {
  id: string;
  name: string;
  email: string;
};

const ATTENDEE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_ATTENDEES = 10;

function newAttendeeDraft(partial?: { name?: string; email?: string }): AttendeeDraft {
  return {
    id: `attendee-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: partial?.name ?? "",
    email: partial?.email ?? "",
  };
}

function filledAttendeeRows(rows: AttendeeDraft[]): AttendeeDraft[] {
  return rows.filter((row) => row.name.trim() || row.email.trim());
}

/** Each filled row must have a name. Email is required when requireEmail is set. */
function collectAttendees(
  rows: AttendeeDraft[],
  requireEmail: boolean,
): Array<{ name: string; email: string }> {
  const filled = filledAttendeeRows(rows);
  const seen = new Set<string>();
  const attendees: Array<{ name: string; email: string }> = [];

  for (const row of filled) {
    const name = row.name.trim();
    const email = row.email.trim().toLowerCase();
    if (!name) {
      throw new Error(email ? `Add a name for ${email}` : "Add a name for each attendee");
    }
    if (!email) {
      if (requireEmail) throw new Error(`Add an email for ${name}`);
      continue;
    }
    if (!ATTENDEE_EMAIL_RE.test(email)) {
      throw new Error(`Enter a valid email for ${name}`);
    }
    if (seen.has(email)) continue;
    seen.add(email);
    attendees.push({ name, email });
  }

  return attendees;
}

const DURATION_OPTIONS = [15, 20, 25, 30, 45, 60, 90, 120] as const;
const DEFAULT_DURATION_MINUTES = 30;

function formatDurationLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} mins`;
  if (minutes === 60) return "60 mins (1 hour)";
  if (minutes % 60 === 0) return `${minutes} mins (${minutes / 60} hours)`;
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return `${minutes} mins (${hours}h ${mins}m)`;
}

function addMinutesToTime(timeHHMM: string, minutes: number): string | null {
  if (!timeHHMM) return null;
  const [h, m] = timeHHMM.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  const total = h * 60 + m + minutes;
  const endH = Math.floor(total / 60) % 24;
  const endM = total % 60;
  return `${String(endH).padStart(2, "0")}:${String(endM).padStart(2, "0")}`;
}

function conferenceLabel(provider: "google" | "outlook"): string {
  return provider === "google" ? "Google Meet" : "Microsoft Teams";
}

type ScheduleMode = "fixed" | "propose";

type ProposedSlotDraft = {
  id: string;
  date: string;
  startTime: string;
};

function newSlotDraft(date = format(new Date(), "yyyy-MM-dd")): ProposedSlotDraft {
  return {
    id: `slot-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    date,
    startTime: "",
  };
}

export default function ScheduleMeetingModal({
  open,
  onOpenChange,
  googleConnected,
  outlookConnected,
  googleEmail,
  outlookEmail,
  onNeedsCalendarConnection,
}: ScheduleMeetingModalProps) {
  const { toast } = useToast();
  const { user } = useAuth();
  const providerTouched = useRef(false);
  /** Fresh per opening of the dialog; see scheduleIdempotencyKey. */
  const scheduleAttemptNonce = useRef(newAttemptNonce());
  const [scheduleMode, setScheduleMode] = useState<ScheduleMode>("fixed");
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [startTime, setStartTime] = useState("");
  const [proposedSlots, setProposedSlots] = useState<ProposedSlotDraft[]>([
    newSlotDraft(),
    newSlotDraft(),
  ]);
  const [durationMinutes, setDurationMinutes] = useState<number>(DEFAULT_DURATION_MINUTES);
  const [meetingUrl, setMeetingUrl] = useState("");
  const [showExistingLink, setShowExistingLink] = useState(false);
  const [attendees, setAttendees] = useState<AttendeeDraft[]>(() => [newAttendeeDraft()]);
  const [description, setDescription] = useState("");
  const [caseId, setCaseId] = useState<string | null>(null);
  const [caseSearch, setCaseSearch] = useState("");
  const [provider, setProvider] = useState<"google" | "outlook">("google");
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [clientName, setClientName] = useState("");
  const [clientSearchQuery, setClientSearchQuery] = useState("");
  const [showClientDropdown, setShowClientDropdown] = useState(false);
  const [matterKind, setMatterKind] = useState<MatterKind>("client");
  const [shareLink, setShareLink] = useState<{ url: string; detail: string } | null>(null);
  const clientSearchRef = useRef<HTMLDivElement>(null);
  const isClientMeeting = isClientMatterKind(matterKind);
  const isProposeMode = scheduleMode === "propose";
  const calendarAutoRecordVisible = useFeatureVisibility("calendarAutoRecord");

  const { data: cases = [] } = useQuery<Case[]>({
    queryKey: ["/api/cases"],
    enabled: open,
  });

  const { data: clientSearchResults = [] } = useQuery<Client[]>({
    queryKey: [`/api/clients/search?q=${encodeURIComponent(clientSearchQuery)}`],
    enabled: open && clientSearchQuery.trim().length >= 2 && !selectedClient,
  });

  const bothConnected = googleConnected && outlookConnected;
  const defaultProvider = resolveScheduleProvider({
    loginEmail: user?.email,
    googleEmail,
    outlookEmail,
    preferred: user?.preferredCalendarProvider,
    googleConnected,
    outlookConnected,
  });
  const activeProvider = bothConnected ? provider : defaultProvider;
  const autoConferenceName = conferenceLabel(activeProvider);
  const computedEndTime = useMemo(
    () => addMinutesToTime(startTime, durationMinutes),
    [startTime, durationMinutes],
  );

  useEffect(() => {
    if (!open) {
      providerTouched.current = false;
      return;
    }
    scheduleAttemptNonce.current = newAttemptNonce();
    const slot = nextHalfHourSlot();
    setScheduleMode("fixed");
    setTitle("");
    setDate(slot.date);
    setStartTime(slot.time);
    setProposedSlots([newSlotDraft(slot.date), newSlotDraft(slot.date)]);
    setDurationMinutes(DEFAULT_DURATION_MINUTES);
    setMeetingUrl("");
    setShowExistingLink(false);
    setAttendees([newAttendeeDraft()]);
    setDescription("");
    setCaseId(null);
    setCaseSearch("");
    providerTouched.current = false;
    setProvider(defaultProvider);
    setSelectedClient(null);
    setClientName("");
    setClientSearchQuery("");
    setShowClientDropdown(false);
    setMatterKind("client");
    setShareLink(null);
    // Reset only when the dialog opens. Calendar connection arriving later must not wipe the time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open || providerTouched.current) return;
    setProvider(defaultProvider);
  }, [open, defaultProvider]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (clientSearchRef.current && !clientSearchRef.current.contains(e.target as Node)) {
        setShowClientDropdown(false);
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
    setAttendees((prev) => {
      const [first, ...rest] = prev.length > 0 ? prev : [newAttendeeDraft()];
      if (first.name.trim() || first.email.trim()) {
        if (!first.name.trim()) {
          return [{ ...first, name: client.name }, ...rest];
        }
        return prev;
      }
      return [
        newAttendeeDraft({
          name: client.name,
          email: client.email?.trim() || "",
        }),
        ...rest,
      ];
    });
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
    onError: (error: Error) => {
      toast({
        title: "Could not create client",
        description: getApiErrorMessage(error, "Please try again."),
        variant: "destructive",
      });
    },
  });

  const filteredCases = useMemo(() => {
    if (!caseSearch.trim()) return cases.slice(0, 8);
    const q = caseSearch.toLowerCase();
    return cases
      .filter(
        (c) =>
          c.title.toLowerCase().includes(q) ||
          c.clientName.toLowerCase().includes(q) ||
          (c.matterReference && c.matterReference.toLowerCase().includes(q)),
      )
      .slice(0, 8);
  }, [cases, caseSearch]);

  const selectedCase = cases.find((c) => c.id === caseId);

  const createMutation = useMutation({
    mutationFn: async () => {
      if (!title.trim() || !date || !startTime) {
        throw new Error("Title, date, and start time are required");
      }
      if (isClientMeeting && !selectedClient) {
        throw new Error("Select an existing client or create a new one");
      }
      if (!isClientMeeting && filledAttendeeRows(attendees).length === 0) {
        throw new Error("Enter the attendee's name");
      }

      const start = parseLocalDateTime(date, startTime);
      if (!start) {
        throw new Error("Enter a valid date and start time");
      }
      if (start.getTime() <= Date.now()) {
        throw new Error("That start time has already passed. Choose a later time or another date.");
      }

      const end = new Date(start.getTime() + durationMinutes * 60 * 1000);

      const trimmedUrl = meetingUrl.trim();
      let safeUrl: string | undefined;
      if (trimmedUrl) {
        const normalized = getSafeHttpsMeetingUrl(trimmedUrl);
        if (!normalized) {
          throw new Error("Meeting URL must be a valid https link");
        }
        safeUrl = normalized;
      }

      const guestList = collectAttendees(attendees, false);
      const primaryName = isClientMeeting
        ? selectedClient!.name
        : filledAttendeeRows(attendees)[0]?.name.trim() || guestList[0]?.name;

      const payload = {
        title: title.trim(),
        description: description.trim() || undefined,
        startTime: start.toISOString(),
        endTime: end.toISOString(),
        meetingUrl: safeUrl,
        createConference: !safeUrl,
        caseId: caseId || undefined,
        provider: activeProvider,
        attendees: guestList,
        clientEmail: guestList[0]?.email,
        clientName: primaryName,
      };
      return apiRequest<ScheduledMeeting>("POST", "/api/scheduled-meetings", {
        ...payload,
        idempotencyKey: scheduleIdempotencyKey(scheduleAttemptNonce.current, payload),
      });
    },
    onSuccess: (meeting) => {
      queryClient.invalidateQueries({ queryKey: ["/api/scheduled-meetings"] });
      if (meeting.guestClaimToken) {
        setShareLink({
          url: `${window.location.origin}/join/${meeting.guestClaimToken}`,
          detail:
            "The meeting is on your calendar. Send this link to them. When they enter their email, it is added to the meeting and the calendar invitation, and they can join.",
        });
        return;
      }
      const platform =
        meeting.meetingPlatform === "meet"
          ? "Google Meet"
          : meeting.meetingPlatform === "teams"
            ? "Teams"
            : null;
      const attendeeCount = Array.isArray(meeting.attendees) ? meeting.attendees.length : 0;
      toast({
        title: "Meeting scheduled",
        description: platform
          ? `Added to your calendar with a ${platform} link.${attendeeCount > 0 ? " Invitees were emailed a confirmation with the join link." : ""}`
          : meeting.meetingUrl
            ? `Added to your calendar and Upcoming Meetings.${attendeeCount > 0 ? " Invitees were emailed a confirmation with the join link." : ""}`
            : `Added to your calendar. ${autoConferenceName} link may appear after refresh if your account supports it.`,
      });
      onOpenChange(false);
    },
    onError: (error: Error & { needsCalendarConnection?: boolean }) => {
      if (error.message?.includes("calendar_reconnect_required")) {
        // The saved calendar sign-in was revoked or expired: send them to reconnect.
        queryClient.invalidateQueries({ queryKey: ["/api/oauth/connections"] });
        toast({
          title: "Reconnect your calendar",
          description: getApiErrorMessage(
            error,
            "Your calendar connection has expired. Reconnect it, then schedule again.",
          ),
          variant: "destructive",
        });
        onOpenChange(false);
        onNeedsCalendarConnection?.();
        return;
      }
      if (
        error.message?.includes("not connected") ||
        (error as { needsCalendarConnection?: boolean }).needsCalendarConnection
      ) {
        onOpenChange(false);
        onNeedsCalendarConnection?.();
        return;
      }
      if (isNoReplyFromServer(error?.message)) {
        // The server may have finished after the proxy gave up. Show what exists now.
        queryClient.invalidateQueries({ queryKey: ["/api/scheduled-meetings"] });
        toast({
          title: "No reply from the server",
          description:
            activeProvider === "google"
              ? "The meeting may have been created. Check Upcoming Meetings first. If it is not there, click Schedule again: it will not make a second meeting."
              : "The meeting may have been created. Check Upcoming Meetings and your calendar before trying again.",
          variant: "destructive",
        });
        return;
      }
      toast({
        title: "Could not schedule meeting",
        description: getApiErrorMessage(error, "Please try again."),
        variant: "destructive",
      });
    },
  });

  const proposeMutation = useMutation({
    mutationFn: async () => {
      if (!title.trim()) {
        throw new Error("Title is required");
      }
      if (isClientMeeting && !selectedClient) {
        throw new Error("Select an existing client or create a new one");
      }

      const guestList = collectAttendees(attendees, false);

      const filled = proposedSlots.filter((s) => s.date && s.startTime);
      if (filled.length < 2) {
        throw new Error("Add at least two proposed times");
      }
      if (filled.length > 5) {
        throw new Error("You can propose at most five times");
      }

      const now = Date.now();
      const slots = filled.map((s) => {
        const start = parseLocalDateTime(s.date, s.startTime);
        if (!start || start.getTime() <= now) {
          throw new Error("Each proposed time must be later than now");
        }
        return {
          startsAt: start.toISOString(),
          endsAt: new Date(start.getTime() + durationMinutes * 60 * 1000).toISOString(),
        };
      });

      return apiRequest("POST", "/api/meeting-booking-proposals", {
        title: title.trim(),
        description: description.trim() || undefined,
        durationMinutes,
        caseId: caseId || undefined,
        provider: activeProvider,
        clientEmail: guestList[0]?.email,
        clientName: isClientMeeting
          ? selectedClient!.name
          : filledAttendeeRows(attendees)[0]?.name.trim() || guestList[0]?.name,
        slots,
      });
    },
    onSuccess: (proposal: { bookingUrl?: string; token?: string; emailStatus?: string }) => {
      queryClient.invalidateQueries({ queryKey: ["/api/meeting-booking-proposals"] });
      queryClient.invalidateQueries({ queryKey: ["/api/scheduled-meetings"] });
      const url =
        proposal.bookingUrl ||
        (proposal.token ? `${window.location.origin}/book/${proposal.token}` : "");
      if (proposal.emailStatus !== "sent" && url) {
        setShareLink({
          url,
          detail:
            proposal.emailStatus === "skipped"
              ? "Send this link yourself. They pick a time, enter their email, and it is added to the meeting and your calendar."
              : "The proposal was created, but the email may not have sent. Copy this link and send it yourself.",
        });
        return;
      }
      toast({
        title: "Times proposed",
        description: "Booking link emailed to the client. You’ll be notified when they pick a time.",
      });
      onOpenChange(false);
    },
    onError: (error: Error & { needsCalendarConnection?: boolean }) => {
      if (
        error.message?.includes("not connected") ||
        (error as { needsCalendarConnection?: boolean }).needsCalendarConnection
      ) {
        onOpenChange(false);
        onNeedsCalendarConnection?.();
        return;
      }
      toast({
        title: "Could not propose times",
        description: getApiErrorMessage(error, "Please try again."),
        variant: "destructive",
      });
    },
  });

  const isSubmitting = createMutation.isPending || proposeMutation.isPending;
  const hasAttendeeName = attendees.some((row) => row.name.trim());
  const hasValidAttendeeEmail = attendees.some((row) =>
    ATTENDEE_EMAIL_RE.test(row.email.trim().toLowerCase()),
  );
  const proposeSlotsReady =
    proposedSlots.filter((s) => s.date && s.startTime).length >= 2;
  const fixedStart = !isProposeMode ? parseLocalDateTime(date, startTime) : null;
  const fixedStartInPast = !!fixedStart && fixedStart.getTime() <= Date.now();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto" data-testid="dialog-schedule-meeting">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarPlus className="w-4 h-4" />
            {isProposeMode ? "Propose meeting times" : "Schedule Meeting"}
          </DialogTitle>
          <DialogDescription>
            {isProposeMode
              ? "Offer a few times. They can open a link, enter their email if you do not have it, and the chosen time is added to your calendar."
              : `Create the meeting on your calendar with a ${autoConferenceName} link. Add an email to invite them, or leave it blank and send a link they use to join and add their own email.`}
          </DialogDescription>
        </DialogHeader>

        {shareLink ? (
          <div className="space-y-3 pt-1" data-testid="panel-share-meeting-link">
            <p className="text-sm text-muted-foreground">{shareLink.detail}</p>
            <div className="flex gap-2">
              <Input readOnly value={shareLink.url} data-testid="input-share-meeting-link" />
              <Button
                type="button"
                variant="outline"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(shareLink.url);
                    toast({ title: "Link copied" });
                  } catch {
                    toast({
                      title: "Could not copy link",
                      description: shareLink.url,
                      variant: "destructive",
                    });
                  }
                }}
                data-testid="button-copy-share-meeting-link"
              >
                <Copy className="w-4 h-4 mr-1" />
                Copy
              </Button>
            </div>
          </div>
        ) : (
        <div className="space-y-4 pt-1">
          <div className="space-y-2">
            <Label>How do you want to book?</Label>
            <RadioGroup
              value={scheduleMode}
              onValueChange={(v) => {
                const next = v as ScheduleMode;
                setScheduleMode(next);
                if (next === "propose") {
                  setAttendees((prev) => [prev[0] ?? newAttendeeDraft()]);
                }
              }}
              className="grid grid-cols-2 gap-2"
            >
              <div className="flex items-center gap-2 rounded-md border px-3 py-2">
                <RadioGroupItem value="fixed" id="schedule-mode-fixed" data-testid="radio-schedule-mode-fixed" />
                <Label htmlFor="schedule-mode-fixed" className="cursor-pointer font-normal text-sm">
                  Fixed time
                </Label>
              </div>
              <div className="flex items-center gap-2 rounded-md border px-3 py-2">
                <RadioGroupItem value="propose" id="schedule-mode-propose" data-testid="radio-schedule-mode-propose" />
                <Label htmlFor="schedule-mode-propose" className="cursor-pointer font-normal text-sm">
                  Propose times
                </Label>
              </div>
            </RadioGroup>
          </div>

          {!isProposeMode && (
          <div className="flex items-start gap-2 rounded-md border bg-muted/40 px-3 py-2.5 text-sm">
            <Video className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            <p className="text-muted-foreground">
              A <span className="font-medium text-foreground">{autoConferenceName}</span> join
              link will be created with the calendar event. No need to set one up first.
            </p>
          </div>
          )}

          {isProposeMode && (
          <div className="flex items-start gap-2 rounded-md border bg-muted/40 px-3 py-2.5 text-sm">
            <Video className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            <p className="text-muted-foreground">
              The client picks one slot. We then create the calendar event and{" "}
              <span className="font-medium text-foreground">{autoConferenceName}</span> link.
            </p>
          </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="schedule-title">Title</Label>
            <Input
              id="schedule-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={isClientMeeting ? "Client conference" : "Partners meeting"}
              data-testid="input-schedule-title"
            />
          </div>

          <div className="space-y-2">
            <Label>Meeting type</Label>
            <RadioGroup
              value={matterKind}
              onValueChange={(v) => {
                const next = v as MatterKind;
                setMatterKind(next);
                if (!isClientMatterKind(next)) {
                  handleClearClient();
                }
              }}
              className="flex flex-col gap-2"
            >
              {(Object.entries(MATTER_KIND_LABELS) as [MatterKind, string][]).map(([value, label]) => (
                <div key={value} className="flex items-center gap-2">
                  <RadioGroupItem value={value} id={`schedule-kind-${value}`} data-testid={`radio-schedule-kind-${value}`} />
                  <Label htmlFor={`schedule-kind-${value}`} className="cursor-pointer font-normal">
                    {label}
                  </Label>
                </div>
              ))}
            </RadioGroup>
          </div>

          {isClientMeeting && (
          <div className="space-y-2">
            <Label htmlFor="schedule-client-name">
              Client Name <span className="text-accent">*</span>
            </Label>
            <div ref={clientSearchRef} className="relative">
              {selectedClient ? (
                <div className="flex items-center gap-2 p-2 border rounded-md bg-muted/30">
                  <span
                    className="text-sm font-medium flex-1 truncate"
                    data-testid="text-schedule-selected-client"
                  >
                    {selectedClient.name}
                  </span>
                  {selectedClient.amlRiskLevel && (
                    <Badge
                      variant={
                        selectedClient.amlRiskLevel === "high"
                          ? "destructive"
                          : selectedClient.amlRiskLevel === "medium"
                            ? "secondary"
                            : "outline"
                      }
                      className="text-xs shrink-0"
                    >
                      <Shield className="w-3 h-3 mr-1" />
                      {selectedClient.amlRiskLevel.toUpperCase()}
                    </Badge>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={handleClearClient}
                    data-testid="button-schedule-clear-client"
                  >
                    <X className="w-4 h-4" />
                  </Button>
                </div>
              ) : (
                <Input
                  id="schedule-client-name"
                  placeholder="Search existing clients or type a new name..."
                  value={clientName}
                  onChange={(e) => handleClientInputChange(e.target.value)}
                  onFocus={() => {
                    if (clientSearchQuery.trim().length >= 2) setShowClientDropdown(true);
                  }}
                  data-testid="input-schedule-client-name"
                />
              )}
              {showClientDropdown && !selectedClient && (
                <div
                  className="absolute z-50 top-full left-0 right-0 mt-1 border rounded-md bg-popover shadow-md max-h-48 overflow-y-auto"
                  data-testid="dropdown-schedule-client-search"
                >
                  {clientSearchResults.length > 0 ? (
                    clientSearchResults.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        className="w-full text-left px-3 py-2 text-sm hover-elevate flex items-center justify-between gap-2"
                        onClick={() => handleClientSelect(c)}
                        data-testid={`option-schedule-client-${c.id}`}
                      >
                        <span className="truncate">{c.name}</span>
                        {c.amlRiskLevel && (
                          <Badge
                            variant={
                              c.amlRiskLevel === "high"
                                ? "destructive"
                                : c.amlRiskLevel === "medium"
                                  ? "secondary"
                                  : "outline"
                            }
                            className="text-xs shrink-0"
                          >
                            {c.amlRiskLevel.toUpperCase()}
                          </Badge>
                        )}
                      </button>
                    ))
                  ) : (
                    <div className="px-3 py-2 text-sm text-muted-foreground">
                      No matching clients
                    </div>
                  )}
                  {clientName.trim().length >= 2 && (
                    <button
                      type="button"
                      className="w-full text-left px-3 py-2 text-sm hover-elevate flex items-center gap-2 border-t"
                      onClick={() => createClientMutation.mutate(clientName.trim())}
                      disabled={createClientMutation.isPending}
                      data-testid="button-schedule-create-client-inline"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>
                        {createClientMutation.isPending
                          ? "Creating..."
                          : `Create "${clientName.trim()}" as new client`}
                      </span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            {!isProposeMode && (
            <div className="space-y-2 col-span-2">
              <Label htmlFor="schedule-date">Date</Label>
              <Input
                id="schedule-date"
                type="date"
                value={date}
                min={format(new Date(), "yyyy-MM-dd")}
                onChange={(e) => setDate(e.target.value)}
                data-testid="input-schedule-date"
              />
            </div>
            )}
            {!isProposeMode && (
            <div className="space-y-2">
              <Label htmlFor="schedule-start">Start</Label>
              <Input
                id="schedule-start"
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                data-testid="input-schedule-start"
              />
            </div>
            )}
            <div className={`space-y-2 ${isProposeMode ? "col-span-2" : ""}`}>
              <Label htmlFor="schedule-duration">Duration</Label>
              <Select
                value={String(durationMinutes)}
                onValueChange={(v) => setDurationMinutes(Number(v))}
              >
                <SelectTrigger id="schedule-duration" data-testid="select-schedule-duration">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DURATION_OPTIONS.map((mins) => (
                    <SelectItem key={mins} value={String(mins)}>
                      {formatDurationLabel(mins)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {!isProposeMode && startTime && computedEndTime && (
              <div className="col-span-2 space-y-1">
                <p className="text-xs text-muted-foreground" data-testid="text-schedule-end-preview">
                  {fixedStart
                    ? `${format(fixedStart, "EEE d MMM yyyy")}, ${format(fixedStart, "HH:mm")}–${computedEndTime}`
                    : `Ends at ${computedEndTime}`}
                  {(() => {
                    const [h, m] = startTime.split(":").map(Number);
                    const crossesMidnight = h * 60 + m + durationMinutes >= 24 * 60;
                    return crossesMidnight ? " (next day)" : "";
                  })()}
                </p>
                {!date && (
                  <p className="text-xs text-destructive" role="alert">
                    Choose a date. A start time on its own cannot be scheduled.
                  </p>
                )}
                {fixedStartInPast && (
                  <p className="text-xs text-destructive" role="alert" data-testid="text-schedule-start-past">
                    That start time has already passed. Choose a later time or another date.
                  </p>
                )}
              </div>
            )}
          </div>

          {isProposeMode && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <Label>Proposed times (2–5)</Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={proposedSlots.length >= 5}
                  onClick={() =>
                    setProposedSlots((prev) => [
                      ...prev,
                      newSlotDraft(prev[prev.length - 1]?.date || format(new Date(), "yyyy-MM-dd")),
                    ])
                  }
                  data-testid="button-add-proposed-slot"
                >
                  <Plus className="w-3.5 h-3.5 mr-1" />
                  Add time
                </Button>
              </div>
              {proposedSlots.map((slot, index) => (
                <div
                  key={slot.id}
                  className="grid grid-cols-[1fr_auto_auto] gap-2 items-end"
                  data-testid={`row-proposed-slot-${index}`}
                >
                  <div className="space-y-1.5 min-w-0">
                    <Label className="text-xs text-muted-foreground">Date</Label>
                    <Input
                      type="date"
                      value={slot.date}
                      min={format(new Date(), "yyyy-MM-dd")}
                      onChange={(e) =>
                        setProposedSlots((prev) =>
                          prev.map((s) =>
                            s.id === slot.id ? { ...s, date: e.target.value } : s,
                          ),
                        )
                      }
                      data-testid={`input-proposed-date-${index}`}
                    />
                  </div>
                  <div className="space-y-1.5 w-[7.5rem]">
                    <Label className="text-xs text-muted-foreground">Start</Label>
                    <Input
                      type="time"
                      value={slot.startTime}
                      onChange={(e) =>
                        setProposedSlots((prev) =>
                          prev.map((s) =>
                            s.id === slot.id ? { ...s, startTime: e.target.value } : s,
                          ),
                        )
                      }
                      data-testid={`input-proposed-start-${index}`}
                    />
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="shrink-0"
                    disabled={proposedSlots.length <= 2}
                    onClick={() =>
                      setProposedSlots((prev) => prev.filter((s) => s.id !== slot.id))
                    }
                    aria-label="Remove proposed time"
                    data-testid={`button-remove-proposed-slot-${index}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <Label>
                {isProposeMode ? (isClientMeeting ? "Client" : "Attendee") : "Attendees"}
                {!isProposeMode && !isClientMeeting && (
                  <span className="text-accent"> *</span>
                )}
                {(isProposeMode || isClientMeeting) && (
                  <span className="font-normal text-muted-foreground"> (optional)</span>
                )}
              </Label>
              {!isProposeMode && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={attendees.length >= MAX_ATTENDEES}
                  onClick={() => setAttendees((prev) => [...prev, newAttendeeDraft()])}
                  data-testid="button-add-schedule-attendee"
                >
                  <Plus className="w-3.5 h-3.5 mr-1" />
                  Add
                </Button>
              )}
            </div>
            {attendees.map((row, index) => (
              <div
                key={row.id}
                className="space-y-2 rounded-md border p-3"
                data-testid={`row-schedule-attendee-${index}`}
              >
                {attendees.length > 1 && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      Attendee {index + 1}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      onClick={() =>
                        setAttendees((prev) => prev.filter((item) => item.id !== row.id))
                      }
                      aria-label={`Remove attendee ${index + 1}`}
                      data-testid={`button-remove-schedule-attendee-${index}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                )}
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground" htmlFor={`schedule-attendee-name-${row.id}`}>
                    Name
                  </Label>
                  <Input
                    id={`schedule-attendee-name-${row.id}`}
                    value={row.name}
                    onChange={(e) =>
                      setAttendees((prev) =>
                        prev.map((item) =>
                          item.id === row.id ? { ...item, name: e.target.value } : item,
                        ),
                      )
                    }
                    placeholder="Shake Smith"
                    data-testid={`input-schedule-attendee-name-${index}`}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground" htmlFor={`schedule-attendee-email-${row.id}`}>
                    Email
                    <span className="font-normal"> (optional)</span>
                  </Label>
                  <Input
                    id={`schedule-attendee-email-${row.id}`}
                    type="email"
                    value={row.email}
                    onChange={(e) =>
                      setAttendees((prev) =>
                        prev.map((item) =>
                          item.id === row.id ? { ...item, email: e.target.value } : item,
                        ),
                      )
                    }
                    placeholder="name@example.com"
                    data-testid={`input-schedule-attendee-email-${index}`}
                  />
                </div>
              </div>
            ))}
            <p className="text-xs text-muted-foreground">
              {isProposeMode
                ? "Add an email to send the booking link. Leave it blank to copy a link instead. They enter their email when they pick a time, and it is added to the meeting and your calendar."
                : "Add each person with their own name. Leave the email blank if you do not have it: you will get a link to send, and their email is added to the meeting and your calendar when they submit it."}
            </p>
            {calendarAutoRecordVisible && isClientMeeting && hasValidAttendeeEmail && !isProposeMode && (
              <p className="text-xs text-muted-foreground rounded-md border bg-muted/30 px-2.5 py-2">
                Auto-record will be enabled for this client meeting. You’ll confirm verbal consent in the call.
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="schedule-description">Notes (optional)</Label>
            <Textarea
              id="schedule-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              placeholder="Agenda or context for the calendar event"
              data-testid="input-schedule-description"
            />
          </div>

          {bothConnected && (
            <div className="space-y-2">
              <Label>Calendar</Label>
              <Select
                value={provider}
                onValueChange={(v) => {
                  providerTouched.current = true;
                  setProvider(v as "google" | "outlook");
                }}
              >
                <SelectTrigger data-testid="select-schedule-provider">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="google">Google Calendar (Meet link)</SelectItem>
                  <SelectItem value="outlook">Outlook Calendar (Teams link)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-2">
            <Label className="flex items-center gap-1.5">
              <Briefcase className="w-3.5 h-3.5" />
              Link case (optional)
            </Label>
            {selectedCase ? (
              <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">{selectedCase.title}</p>
                  <p className="text-xs text-muted-foreground truncate">{selectedCase.clientName}</p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setCaseId(null)}
                  data-testid="button-clear-schedule-case"
                >
                  <X className="w-3.5 h-3.5" />
                </Button>
              </div>
            ) : (
              <>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input
                    placeholder="Search cases…"
                    value={caseSearch}
                    onChange={(e) => setCaseSearch(e.target.value)}
                    className="pl-9"
                    data-testid="input-schedule-case-search"
                  />
                </div>
                {caseSearch.trim() && (
                  <div className="max-h-36 overflow-y-auto space-y-1 rounded-md border p-1">
                    {filteredCases.length === 0 ? (
                      <p className="text-xs text-muted-foreground text-center py-2">No cases found</p>
                    ) : (
                      filteredCases.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          className="w-full text-left px-2 py-1.5 rounded-sm text-sm hover:bg-muted"
                          onClick={() => {
                            setCaseId(c.id);
                            setCaseSearch("");
                            if (c.clientId && c.clientName && !selectedClient) {
                              setSelectedClient({
                                id: c.clientId,
                                name: c.clientName,
                                amlRiskLevel: null,
                              } as Client);
                              setClientName(c.clientName);
                              setClientSearchQuery("");
                              setShowClientDropdown(false);
                            }
                          }}
                          data-testid={`button-schedule-select-case-${c.id}`}
                        >
                          <span className="font-medium">{c.title}</span>
                          <span className="text-muted-foreground"> · {c.clientName}</span>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          {!isProposeMode && (
          <div className="space-y-2 border-t pt-3">
            <button
              type="button"
              className="flex w-full items-center justify-between text-left text-sm text-muted-foreground hover:text-foreground"
              onClick={() => setShowExistingLink((v) => !v)}
              data-testid="button-toggle-existing-link"
            >
              <span>Use an existing meeting link instead</span>
              {showExistingLink ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </button>
            {showExistingLink && (
              <div className="space-y-2">
                <Label htmlFor="schedule-url">Meeting URL</Label>
                <Input
                  id="schedule-url"
                  type="url"
                  value={meetingUrl}
                  onChange={(e) => setMeetingUrl(e.target.value)}
                  placeholder="https://zoom.us/j/… or https://meet.google.com/…"
                  data-testid="input-schedule-url"
                />
                <p className="text-xs text-muted-foreground">
                  Paste a Zoom/Meet/Teams link to skip auto-creating {autoConferenceName}.
                </p>
              </div>
            )}
          </div>
          )}
        </div>
        )}

        {!shareLink && !isProposeMode && startTime && (
          <div
            className={`rounded-md border px-3 py-2 text-sm ${fixedStartInPast || !date ? "border-destructive/40" : ""}`}
            data-testid="text-schedule-slot-summary"
          >
            {fixedStart ? (
              <>
                <p className="font-medium">
                  {format(fixedStart, "EEE d MMM yyyy")}, {format(fixedStart, "HH:mm")}–{computedEndTime}
                </p>
                {fixedStartInPast && (
                  <p className="mt-1 text-xs text-destructive" role="alert">
                    That start time has already passed. Choose a later time or another date.
                  </p>
                )}
              </>
            ) : (
              <p className="text-xs text-destructive" role="alert">
                Choose a date. A start time on its own cannot be scheduled.
              </p>
            )}
          </div>
        )}

        <DialogFooter className="gap-2">
          {shareLink ? (
            <Button
              onClick={() => onOpenChange(false)}
              data-testid="button-share-link-done"
            >
              Done
            </Button>
          ) : (
          <>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            data-testid="button-schedule-dismiss"
          >
            Cancel
          </Button>
          <Button
            onClick={() =>
              isProposeMode ? proposeMutation.mutate() : createMutation.mutate()
            }
            disabled={
              isSubmitting ||
              !title.trim() ||
              (isClientMeeting && !selectedClient) ||
              (!isClientMeeting && !isProposeMode && !hasAttendeeName) ||
              (isProposeMode ? !proposeSlotsReady : !date || !startTime || fixedStartInPast)
            }
            data-testid={isProposeMode ? "button-confirm-propose" : "button-confirm-schedule"}
          >
            {isSubmitting ? (
              <Loader2 className="w-4 h-4 mr-1 animate-spin" />
            ) : (
              <CalendarPlus className="w-4 h-4 mr-1" />
            )}
            {isProposeMode
              ? hasValidAttendeeEmail
                ? "Send booking link"
                : "Create booking link"
              : `Schedule with ${autoConferenceName}`}
          </Button>
          </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function newAttemptNonce(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
}

