import { ParkedRecordingsCard } from "@/components/ParkedRecordingsCard";
import { InterruptedRecordingsCard, INTERRUPTED_RECORDINGS_CARD_ID } from "@/components/InterruptedRecordingsCard";
import { useInterruptedRecordings } from "@/hooks/useInterruptedRecordings";
import { openGlobalSearch } from "@/lib/mobileChromeEvents";
import { DashboardPenLink } from "@/components/ink/PenBadge";
import { UNFILED_KEY } from "@/components/ink/UnfiledPagesCard";
import { openHandwriting } from "@/lib/mobileChromeEvents";
import type { InkPageView } from "@/lib/ink";
import { FirstRunChecklist } from "@/components/FirstRunChecklist";
import { useState, useMemo, useEffect } from "react";
import { PenLine, ListChecks, Scale, Clock, CheckCircle2, FolderOpen, AlertTriangle, Search, SortAsc, Archive, AlertCircle, Mic, Keyboard, ShieldCheck, Shield, Phone, Video, Trash2, ArchiveRestore, Loader2, X } from "lucide-react";
import { ScheduledMeetingsViewer } from "@/components/ScheduledMeetingsViewer";
import { useObligations } from "@/components/obligations";
import CaseListView from "@/components/CaseListView";
import { MatterQuickFilters, useMatterQuickFilters } from "@/components/MatterQuickFilters";
import { filterMatters, EMPTY_MATTER_FILTERS } from "@shared/matterFilters";
import EmptyState from "@/components/EmptyState";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { Case } from "@shared/schema";
import type { AssignableRecording } from "@shared/assignableRecording";
import { formatRecordingClock, platformLabel, recordingListenHints, sameCallCount } from "@shared/assignableRecording";
import { UnassignedRecordingQueue } from "@/components/UnassignedRecordingQueue";
import { snoozeAssignmentQueue } from "@/components/VideoBotRecoveryModal";
import { Skeleton } from "@/components/ui/skeleton";
import { format, differenceInDays, differenceInHours, isPast, formatDistanceToNowStrict } from "date-fns";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useAuth } from "@/hooks/useAuth";
import { isFeatureVisible } from "@/lib/features";
import { useBulkCaseActions } from "@/hooks/useCaseActions";

const amlComplianceVisible = isFeatureVisible("amlCompliance");
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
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
import { useToast } from "@/hooks/use-toast";

interface AttentionStats {
  audioExpiringCount: number;
  audioExpiring?: Array<{
    recordingId: string;
    caseId: string;
    caseTitle: string;
    clientName: string | null;
    meetingSessionId: string | null;
    expiresAt: string;
  }>;
}

interface ProductivityStats {
  awaitingReview: number;
  evidenceCompletePercent: number;
}

function getTimeBasedGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

type StatusTab = "active" | "review" | "completed" | "archived";
type SortOption = "deadline" | "created" | "client" | "priority";

export default function Dashboard() {
  const [, setLocation] = useLocation();
  const { user } = useAuth();
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState<StatusTab>("active");
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<SortOption>("deadline");
  const [queueOpen, setQueueOpen] = useState(false);
  const [queueInitialId, setQueueInitialId] = useState<string | null>(null);
  const [discardTarget, setDiscardTarget] = useState<AssignableRecording | null>(null);
  const [discardConfirmed, setDiscardConfirmed] = useState(false);
  const [discardReason, setDiscardReason] = useState("");
  const [selectedCaseIds, setSelectedCaseIds] = useState<Set<string>>(new Set());
  const [bulkArchiveConfirmOpen, setBulkArchiveConfirmOpen] = useState(false);
  const [spotlight, setSpotlight] = useState<{
    ids: string[];
    token: number;
    tone: "overdue" | "review";
    message: string;
  } | null>(null);

  const { bulkArchiveMutation } = useBulkCaseActions({
    onSuccess: () => setSelectedCaseIds(new Set()),
  });

  const { data: cases, isLoading } = useQuery<Case[]>({
    queryKey: ["/api/cases"],
  });

  // Handwritten pages waiting to file now live in the bottom-left handwriting panel; the dashboard only points to them.
  const { data: unfiledPages } = useQuery<InkPageView[] | null>({ queryKey: UNFILED_KEY });
  const unfiledPageCount = Array.isArray(unfiledPages) ? unfiledPages.length : 0;

  const { data: unassignedImports } = useQuery<AssignableRecording[]>({
    queryKey: ["/api/recall/imports/unassigned"],
    refetchInterval: 30000,
  });

  const openAssignmentQueue = (importId?: string) => {
    setQueueInitialId(importId ?? unassignedImports?.[0]?.id ?? null);
    setQueueOpen(true);
  };

  const discardMutation = useMutation({
    mutationFn: async (payload: { importId: string; reason: string }) =>
      apiRequest("POST", `/api/recall/import/${payload.importId}/discard`, { reason: payload.reason }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/recall/imports/unassigned"] });
      setDiscardTarget(null);
      setDiscardConfirmed(false);
      setDiscardReason("");
      toast({ title: "Recording discarded", description: "The recording and its stored audio have been permanently deleted.", duration: 4000 });
    },
    onError: () => {
      toast({ title: "Discard failed", description: "Could not discard the recording. Please try again.", variant: "destructive", duration: 4000 });
    },
  });

  const { data: attentionStats } = useQuery<AttentionStats>({
    queryKey: ["/api/dashboard/attention-stats"],
  });

  const riskCaseIds = useMemo(() => {
    if (!cases) return [];
    return cases.filter(c => c.riskLevel && !c.archived && !c.reviewed).map(c => c.id);
  }, [cases]);

  const { data: amlActivityDates } = useQuery<Record<string, string>>({
    queryKey: ["/api/aml-activity-dates", riskCaseIds],
    queryFn: () => apiRequest("POST", "/api/aml-activity-dates", { caseIds: riskCaseIds }),
    enabled: amlComplianceVisible && riskCaseIds.length > 0 && !!user?.complianceThread,
  });

  // All-time figures, used only for the one-line prompt under the greeting.
  const { data: productivityStats } = useQuery<ProductivityStats>({
    queryKey: ["/api/dashboard/productivity-stats", "all"],
    queryFn: async () => {
      const res = await fetch("/api/dashboard/productivity-stats", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch stats");
      return res.json();
    },
  });

  const greeting = getTimeBasedGreeting();
  const todayLabel = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  // Greeting shows first name only - never last name, even if OAuth stuffed a full name into firstName.
  const firstName =
    user?.firstName?.trim().split(/\s+/)[0] ||
    user?.email?.split('@')[0] ||
    'there';

  const productivityInsight = useMemo(() => {
    if (!productivityStats) return null;
    const awaitingReview = productivityStats.awaitingReview ?? 0;
    if (awaitingReview > 0) {
      return `You have ${awaitingReview} matter${awaitingReview === 1 ? '' : 's'} ready for review`;
    }
    const audioExpiring = attentionStats?.audioExpiringCount ?? 0;
    if (audioExpiring > 0) {
      return `${audioExpiring} recording${audioExpiring === 1 ? '' : 's'} expiring soon`;
    }
    const evidenceComplete = productivityStats.evidenceCompletePercent ?? 100;
    if (evidenceComplete < 100) {
      return `${evidenceComplete}% of matters are fully protected`;
    }
    return "All caught up today";
  }, [productivityStats, attentionStats]);

  const { data: interruptedRecordings } = useInterruptedRecordings();
  const interruptedCount = Array.isArray(interruptedRecordings) ? interruptedRecordings.length : 0;

  const needsAttention = useMemo(() => {
    if (!cases) return { overdue: [], awaitingReviewLong: [], allClear: true };
    
    const now = new Date();
    
    const overdue = cases.filter(c => 
      c.deadline && 
      isPast(new Date(c.deadline)) && 
      !c.reviewed && 
      !c.archived
    );
    
    const awaitingReviewLong = cases.filter(c => {
      if (c.status !== "completed" || c.reviewed || c.archived) return false;
      const daysSinceCreated = differenceInDays(now, new Date(c.createdAt));
      return daysSinceCreated >= 2;
    });
    
    const audioExpiring = attentionStats?.audioExpiringCount || 0;

    const RISK_THRESHOLDS: Record<string, number> = { low: 365, medium: 183, high: 91 };
    const amlReviewDue = amlComplianceVisible && user?.complianceThread ? cases.filter(c => {
      if (!c.riskLevel || c.archived || c.reviewed) return false;
      const threshold = RISK_THRESHOLDS[c.riskLevel as string];
      if (!threshold) return false;
      const lastActivity = amlActivityDates?.[c.id] ? new Date(amlActivityDates[c.id]) : new Date(c.createdAt);
      return differenceInDays(now, lastActivity) > threshold;
    }) : [];
    
    const allClear = overdue.length === 0 && awaitingReviewLong.length === 0 && audioExpiring === 0 && amlReviewDue.length === 0;
    
    return { overdue, awaitingReviewLong, audioExpiring, amlReviewDue, allClear };
  }, [cases, attentionStats, amlActivityDates]);

  const transformCase = (caseItem: Case) => {
    const creatorName = user?.firstName && user?.lastName 
      ? `${user.firstName} ${user.lastName}` 
      : user?.email?.split('@')[0] || 'You';
    
    return {
      id: caseItem.id,
      title: caseItem.title,
      clientName: caseItem.clientName,
      meetingDate: format(new Date(caseItem.createdAt), "d MMMM yyyy"),
      status: caseItem.status as "pending" | "processing" | "completed",
      deadline: caseItem.deadline ? new Date(caseItem.deadline).toISOString() : null,
      createdBy: creatorName,
      priority: caseItem.priority as "urgent" | "deadline-soon" | "normal",
      reviewed: caseItem.reviewed,
    };
  };

  const categorizedCases = useMemo(() => {
    if (!cases) return { active: [], review: [], completed: [], archived: [] };
    
    return {
      active: cases.filter(c => 
        c.status !== "completed" && 
        !c.reviewed && 
        !c.archived
      ),
      review: cases.filter(c => 
        c.status === "completed" && 
        !c.reviewed && 
        !c.archived
      ),
      completed: cases.filter(c => 
        c.reviewed === true && 
        !c.archived
      ),
      archived: cases.filter(c => c.archived === true),
    };
  }, [cases]);

  useEffect(() => {
    if (!spotlight) return;
    const timer = window.setTimeout(() => setSpotlight(null), 3600);
    return () => window.clearTimeout(timer);
  }, [spotlight?.token]);

  const revealAttention = (targets: Case[], tone: "overdue" | "review") => {
    if (!targets.length) return;

    const activeIds = new Set(categorizedCases.active.map((c) => c.id));
    const reviewIds = new Set(categorizedCases.review.map((c) => c.id));
    const inActive = targets.filter((c) => activeIds.has(c.id));
    const inReview = targets.filter((c) => reviewIds.has(c.id));

    let tab: StatusTab = tone === "review" ? "review" : "active";
    let visible = tone === "review" ? inReview : inActive;
    if (tone === "overdue") {
      if (inActive.length === 0 && inReview.length > 0) {
        tab = "review";
        visible = inReview;
      } else {
        tab = "active";
        visible = inActive.length > 0 ? inActive : targets;
      }
    }
    if (visible.length === 0) visible = targets;

    const ordered = [...visible].sort((a, b) => {
      const aTime = a.deadline ? new Date(a.deadline).getTime() : Number.POSITIVE_INFINITY;
      const bTime = b.deadline ? new Date(b.deadline).getTime() : Number.POSITIVE_INFINITY;
      if (aTime !== bTime) return aTime - bTime;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    const names = ordered.map((c) => c.clientName || c.title);
    const shown = names.slice(0, 3).join(", ");
    const extra = names.length > 3 ? ` and ${names.length - 3} more` : "";
    const label = tone === "overdue" ? "Overdue" : "Awaiting review";

    setSearchQuery("");
    // Quick filters could hide the very rows being pointed at.
    setQuickFilters(EMPTY_MATTER_FILTERS);
    setActiveTab(tab);
    setSortBy(tone === "overdue" ? "deadline" : "created");
    setSpotlight((prev) => ({
      ids: ordered.map((c) => c.id),
      token: (prev?.token ?? 0) + 1,
      tone,
      message: `${label}: ${shown}${extra}. Highlighted in the matter list.`,
    }));
  };

  const [quickFilters, setQuickFilters] = useMatterQuickFilters();
  const obligations = useObligations();
  const obligationAlerts =
    obligations.toConfirmRows.length +
    obligations.undertakingsOverdue.length +
    obligations.obligationsDueToday.length +
    obligations.obligationsOverdue.length;
  const filteredAndSortedCases = useMemo(() => {
    let filtered = filterMatters(categorizedCases[activeTab] || [], quickFilters);
    
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      filtered = filtered.filter(c => 
        c.title.toLowerCase().includes(query) ||
        c.clientName.toLowerCase().includes(query) ||
        (c.matterReference && c.matterReference.toLowerCase().includes(query))
      );
    }
    
    const sorted = [...filtered].sort((a, b) => {
      switch (sortBy) {
        case "deadline":
          if (!a.deadline && !b.deadline) return 0;
          if (!a.deadline) return 1;
          if (!b.deadline) return -1;
          return new Date(a.deadline).getTime() - new Date(b.deadline).getTime();
        case "created":
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        case "client":
          return a.clientName.localeCompare(b.clientName);
        case "priority":
          const priorityOrder = { urgent: 0, "deadline-soon": 1, normal: 2 };
          return (priorityOrder[a.priority as keyof typeof priorityOrder] || 2) - 
                 (priorityOrder[b.priority as keyof typeof priorityOrder] || 2);
        default:
          return 0;
      }
    });
    
    return sorted;
  }, [categorizedCases, activeTab, searchQuery, sortBy, quickFilters]);

  const tabCounts = useMemo(() => ({
    active: categorizedCases.active.length,
    review: categorizedCases.review.length,
    completed: categorizedCases.completed.length,
    archived: categorizedCases.archived.length,
  }), [categorizedCases]);

  useEffect(() => {
    setSelectedCaseIds(new Set());
  }, [activeTab, searchQuery]);

  const priorityCasesCount = cases?.filter(c => 
    c.priority === "urgent" || c.priority === "deadline-soon"
  ).length || 0;

  const getEmptyStateForTab = (tab: StatusTab) => {
    switch (tab) {
      case "active":
        return {
          icon: FolderOpen,
          title: "No active cases",
          description: "Start by creating your first attendance note from a meeting recording",
          actionLabel: "Capture",
          onAction: () => setLocation('/capture'),
        };
      case "review":
        return {
          icon: CheckCircle2,
          title: "No cases awaiting review",
          description: "Cases ready for your final review will appear here",
        };
      case "completed":
        return {
          icon: CheckCircle2,
          title: "No completed cases",
          description: "Cases you've marked as reviewed will appear here",
        };
      case "archived":
        return {
          icon: Archive,
          title: "No archived cases",
          description: "Archived cases will appear here",
        };
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 lg:py-10">
          <div className="flex items-center justify-between gap-4 mb-8">
            <div className="flex-1 min-w-0">
              <Skeleton className="h-9 w-64 mb-2" />
              <Skeleton className="h-5 w-48" />
            </div>
            <Skeleton className="h-10 w-28" />
          </div>

          {/* Upcoming meetings, then needs attention */}
          <Skeleton className="h-32 w-full mb-8" />

          <Skeleton className="h-8 w-80 mb-6" />

          <div className="grid gap-4 grid-cols-1 md:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map(i => (
              <Skeleton key={i} className="h-44" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 lg:py-10">
        <FirstRunChecklist hasMatters={(cases?.length ?? 0) > 0} />
        <div className="flex flex-wrap items-end justify-between gap-5 mb-9">
          <div className="flex-1 min-w-0 flex flex-col gap-2" data-testid="dashboard-welcome-header">
            <p className="ln-cap">{todayLabel}</p>
            <h1 className="ln-display text-[34px] sm:text-[44px] leading-[1.05] text-foreground">
              {greeting}, <span className="ln-gilt">{firstName}</span>.
            </h1>
            {productivityInsight && (
              <p className="font-mono text-[12.5px] text-[var(--ln-text)]">
                {productivityInsight}
              </p>
            )}
          </div>
          {/* Phones: search, then Capture, full width on top, the two meeting buttons side by side under it. */}
          <div className="flex w-full flex-col items-stretch gap-2.5 lg:w-auto lg:flex-shrink-0 lg:items-end">
            <div className="grid grid-cols-2 gap-2.5 lg:flex lg:flex-wrap lg:items-center lg:justify-end">
              <Button
                variant="secondary"
                onClick={() => setLocation('/capture?mode=join')}
                className="min-w-0"
                data-testid="button-join-meeting-dashboard"
              >
                <Video className="w-4 h-4" />
                Join a meeting
              </Button>
              <Button
                variant="secondary"
                onClick={() => setLocation('/capture?mode=phone')}
                className="min-w-0"
                data-testid="button-log-call-dashboard"
              >
                <Phone className="w-4 h-4" />
                Log a call
              </Button>
              {/* Phones: global search on top, a pill like the buttons below; it opens the full search. */}
              <button
                type="button"
                onClick={() => openGlobalSearch()}
                className="col-span-2 row-start-1 flex min-h-11 w-full min-w-0 items-center gap-2.5 rounded-full border border-[var(--ln-hair-soft)] bg-white/80 px-4 text-left text-sm text-[var(--ln-text)] shadow-[inset_0_1px_0_rgba(255,255,255,.8),0_4px_12px_-8px_rgba(70,45,25,.35)] dark:bg-card lg:hidden"
                aria-label="Search matters, clients, anything said"
                data-testid="button-search-dashboard-mobile"
              >
                <Search className="h-4 w-4 shrink-0" />
                <span className="truncate">Search matters, clients, anything said</span>
              </button>
              <Button
                onClick={() => setLocation('/capture')}
                className="col-span-2 row-start-2 gap-2.5 lg:col-span-1 lg:row-start-auto"
                data-testid="button-capture"
              >
                <span className="ln-orb" aria-hidden="true" />
                Capture
              </Button>
            </div>
            <div className="flex items-center gap-3 text-xs text-[var(--ln-text)]">
              <span className="hidden lg:inline-flex items-center gap-1.5">
                <Keyboard className="w-3 h-3" />
                <kbd className="px-1.5 py-0.5 rounded border border-[var(--ln-hair)] font-mono text-[10.5px]">Ctrl</kbd>
                <span>+</span>
                <kbd className="px-1.5 py-0.5 rounded border border-[var(--ln-hair)] font-mono text-[10.5px]">L</kbd>
                <span>records straight away</span>
              </span>
              <DashboardPenLink />
            </div>
          </div>
        </div>

        {/* What's next first: upcoming meetings across the full width, straight under the
            greeting. Obligations and undertakings are counted in Needs attention, shown on each
            meeting for its matter, and listed in the meetings card on a day with none. */}
        <div className="mb-8">
          <ScheduledMeetingsViewer />
        </div>

        {/* Needs Attention Notification Bar */}
        {(!needsAttention.allClear || interruptedCount > 0 || unfiledPageCount > 0 || obligationAlerts > 0) && (
          <div className="mb-6 flex items-center gap-2 flex-wrap text-sm">
            <span className="ln-cap flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
              Needs attention
            </span>
            {/* Undertakings: always shown while any wait or are overdue. A missed one is a conduct matter. */}
            {obligations.toConfirmRows.length > 0 && (
              <button
                type="button"
                onClick={() => setLocation(`/case/${obligations.toConfirmRows[0].caseId}?section=undertakings`)}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-red-500/10 border border-red-500/25 text-red-700 dark:text-red-300 hover-elevate"
                aria-label={`Open the ${obligations.toConfirmRows.length === 1 ? "undertaking" : "undertakings"} waiting to be confirmed`}
                data-testid="attention-undertakings-to-confirm"
              >
                <Scale className="w-3.5 h-3.5" />
                <span className="font-medium">
                  {obligations.toConfirmRows.length} {obligations.toConfirmRows.length === 1 ? "undertaking" : "undertakings"} to confirm
                </span>
              </button>
            )}
            {obligations.undertakingsOverdue.length > 0 && (
              <button
                type="button"
                onClick={() => setLocation(`/case/${obligations.undertakingsOverdue[0].caseId}?section=undertakings`)}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-red-500/10 border border-red-500/25 text-red-700 dark:text-red-300 hover-elevate"
                data-testid="attention-undertakings-overdue"
              >
                <Scale className="w-3.5 h-3.5" />
                <span className="font-medium">
                  {obligations.undertakingsOverdue.length} {obligations.undertakingsOverdue.length === 1 ? "undertaking" : "undertakings"} overdue
                </span>
              </button>
            )}
            {obligations.obligationsDueToday.length > 0 && (
              <button
                type="button"
                onClick={() => setLocation("/my-actions")}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-300 hover-elevate"
                data-testid="attention-obligations-today"
              >
                <ListChecks className="w-3.5 h-3.5" />
                <span className="font-medium">
                  {obligations.obligationsDueToday.length} {obligations.obligationsDueToday.length === 1 ? "obligation" : "obligations"} due today
                </span>
              </button>
            )}
            {obligations.obligationsOverdue.length > 0 && (
              <button
                type="button"
                onClick={() => setLocation("/my-actions")}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-[var(--ln-hair)] text-[var(--ln-text)] hover-elevate"
                data-testid="attention-obligations-overdue"
              >
                <ListChecks className="w-3.5 h-3.5" />
                <span className="font-medium">
                  {obligations.obligationsOverdue.length} {obligations.obligationsOverdue.length === 1 ? "obligation" : "obligations"} overdue
                </span>
              </button>
            )}
            {interruptedCount > 0 && (
              <button
                type="button"
                onClick={() => document.getElementById(INTERRUPTED_RECORDINGS_CARD_ID)?.scrollIntoView({ behavior: "smooth", block: "start" })}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-300 hover-elevate"
                aria-label={`Show ${interruptedCount} interrupted ${interruptedCount === 1 ? "recording" : "recordings"} to recover`}
                data-testid="attention-interrupted-recordings"
              >
                <Mic className="w-3.5 h-3.5" />
                <span className="font-medium">{interruptedCount} interrupted {interruptedCount === 1 ? "recording" : "recordings"}</span>
              </button>
            )}
            {unfiledPageCount > 0 && (
              <button
                type="button"
                onClick={openHandwriting}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-300 hover-elevate"
                aria-label={`Open the ${unfiledPageCount} handwritten ${unfiledPageCount === 1 ? "page" : "pages"} waiting to file`}
                data-testid="attention-handwritten-pages"
              >
                <PenLine className="w-3.5 h-3.5" />
                <span className="font-medium">{unfiledPageCount} handwritten {unfiledPageCount === 1 ? "page" : "pages"} to file</span>
              </button>
            )}
            {needsAttention.overdue.length > 0 && (
              <button
                type="button"
                onClick={() => revealAttention(needsAttention.overdue, "overdue")}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-red-500/10 border border-red-500/20 text-red-700 dark:text-red-300 hover-elevate"
                aria-label={`Show ${needsAttention.overdue.length} overdue ${needsAttention.overdue.length === 1 ? "matter" : "matters"} in the matter list`}
                data-testid="attention-overdue"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span className="font-medium">{needsAttention.overdue.length} overdue</span>
              </button>
            )}
            {needsAttention.awaitingReviewLong.length > 0 && (
              <button
                type="button"
                onClick={() => revealAttention(needsAttention.awaitingReviewLong, "review")}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-300 hover-elevate"
                aria-label={`Show ${needsAttention.awaitingReviewLong.length} ${needsAttention.awaitingReviewLong.length === 1 ? "matter" : "matters"} awaiting review in the matter list`}
                data-testid="attention-review"
              >
                <Clock className="w-3.5 h-3.5" />
                <span className="font-medium">{needsAttention.awaitingReviewLong.length} awaiting review</span>
              </button>
            )}
            {needsAttention.audioExpiring > 0 && (
              <Popover>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-orange-500/10 border border-orange-500/20 text-orange-700 dark:text-orange-300 hover-elevate"
                    aria-label={`${needsAttention.audioExpiring} ${needsAttention.audioExpiring === 1 ? "recording's audio is" : "recordings' audio is"} deleted within 24 hours. Show which`}
                    data-testid="attention-audio"
                  >
                    <Mic className="w-3.5 h-3.5" />
                    <span className="font-medium">
                      {needsAttention.audioExpiring} audio expiring
                      {attentionStats?.audioExpiring?.[0] ? `, first in ${formatDistanceToNowStrict(new Date(attentionStats.audioExpiring[0].expiresAt))}` : ""}
                    </span>
                  </button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-[min(26rem,calc(100vw-2rem))] p-0" data-testid="panel-audio-expiring">
                  <div className="px-4 pt-3.5 pb-2">
                    <p className="ln-cap">Audio being deleted</p>
                    <p className="mt-1 text-xs text-[var(--ln-text)]">
                      Last chance to listen back or check a detail. The attendance note and transcript stay on the matter.
                    </p>
                  </div>
                  <ul className="max-h-72 overflow-y-auto divide-y divide-[var(--ln-hair-soft)] px-2 pb-2">
                    {(attentionStats?.audioExpiring ?? []).map((item) => (
                      <li key={item.recordingId} className="flex items-center gap-3 px-2 py-2.5">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-foreground">{item.caseTitle}</p>
                          <p className="truncate text-xs text-[var(--ln-text)]">
                            {item.clientName ? `${item.clientName} · ` : ""}Audio deleted in {formatDistanceToNowStrict(new Date(item.expiresAt))}
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="secondary"
                          className="shrink-0 gap-1.5"
                          onClick={() => setLocation(`/case/${item.caseId}${item.meetingSessionId ? `?sessionId=${item.meetingSessionId}&tab=transcript` : "?tab=transcript"}`)}
                          data-testid={`button-listen-expiring-${item.recordingId}`}
                        >
                          <Mic className="w-3.5 h-3.5" />
                          Listen
                        </Button>
                      </li>
                    ))}
                  </ul>
                </PopoverContent>
              </Popover>
            )}
            {amlComplianceVisible && needsAttention.amlReviewDue.length > 0 && (
              <button
                onClick={() => {
                  const first = needsAttention.amlReviewDue[0];
                  if (first) setLocation(`/case/${first.id}?tab=compliance`);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-300 cursor-pointer"
                data-testid="attention-aml-review"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span className="font-medium">{needsAttention.amlReviewDue.length} AML review due</span>
              </button>
            )}
          </div>
        )}

        {/* Recordings cut off and not recovered automatically */}
        <InterruptedRecordingsCard />

        {/* Quick Records set aside with "File later" */}
        <ParkedRecordingsCard />

        {/* Unassigned Recordings - above Case Files so assignment isn't buried */}
        {unassignedImports && unassignedImports.length > 0 && (
          <div className="mb-6 ln-paper rounded-[20px] overflow-hidden border-l-[3px] !border-l-amber-600">
            <div className="flex items-center gap-2 px-4 py-3 border-b border-amber-500/20">
              <Video className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <p className="text-sm font-semibold text-amber-700 dark:text-amber-300">
                {unassignedImports.length} recording{unassignedImports.length !== 1 ? 's' : ''} awaiting assignment
              </p>
            </div>
            <div className="divide-y divide-amber-500/10">
              {unassignedImports.map((imp) => {
                const when = imp.meetingStartTime || imp.createdAt;
                const durationLabel = formatRecordingClock(imp.durationSeconds);
                const hints = recordingListenHints(imp);
                const reconnects = sameCallCount(imp, unassignedImports);
                return (
                <div key={imp.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3" data-testid={`row-unassigned-import-${imp.id}`}>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-foreground truncate">{imp.meetingTitle || `${platformLabel(imp.meetingPlatform)} call`}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {when ? format(new Date(when), "d MMM yyyy, HH:mm") : "Time unknown"}
                      {durationLabel ? ` · ${durationLabel}` : ""}
                      {" · "}{platformLabel(imp.meetingPlatform)}
                      {((imp.participantNames ?? []).length > 0) ? ` · ${imp.participantNames.join(", ")}` : ""}
                    </p>
                    {(hints.length > 0 || reconnects > 1 || imp.suggestedMatter) && (
                      <p className="text-xs text-amber-800 dark:text-amber-200 mt-1">
                        {reconnects > 1 ? "Reconnect attempt. " : ""}
                        {hints.length > 0 ? `${hints.join(" ")} ` : ""}
                        {imp.suggestedMatter ? `Calendar match: ${imp.suggestedMatter.clientName || imp.suggestedMatter.title}.` : ""}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5"
                      onClick={() => openAssignmentQueue(imp.id)}
                      data-testid={`button-assign-import-${imp.id}`}
                    >
                      <Video className="w-3.5 h-3.5" />
                      Listen & assign
                    </Button>
                    <Button
                      size="icon"
                      variant="outline"
                      onClick={() => { setDiscardTarget(imp); setDiscardConfirmed(false); setDiscardReason(""); }}
                      disabled={discardMutation.isPending}
                      data-testid={`button-discard-import-${imp.id}`}
                    >
                      <Trash2 className="w-3.5 h-3.5 text-muted-foreground" />
                    </Button>
                  </div>
                </div>
                );
              })}
            </div>
          </div>
        )}

        <div id="case-files" className="bg-card border border-border rounded-lg overflow-hidden mb-6 scroll-mt-4">
          <p className="sr-only" aria-live="polite" data-testid="attention-spotlight-status">
            {spotlight?.message ?? ""}
          </p>
          <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as StatusTab)} className="w-full">
            {/* Sticky Header with Title, Tabs, Search */}
            <div className="sticky top-0 z-10 bg-card border-b border-border p-4 sm:p-6 pb-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4 mb-4">
                <h2 className="text-lg font-semibold text-foreground flex items-center gap-2 flex-wrap">
                  <FolderOpen className="w-5 h-5 text-muted-foreground" />
                  Matters
                  {unassignedImports && unassignedImports.length > 0 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 border-amber-500/40 text-amber-800 dark:text-amber-200"
                      onClick={() => openAssignmentQueue()}
                      data-testid="button-recordings-to-assign"
                    >
                      {unassignedImports.length} to assign
                    </Button>
                  )}
                </h2>
                <div className="flex items-center gap-3 w-full sm:w-auto">
                  <div className="relative flex-1 sm:w-64 min-w-0">
                    <Input
                      placeholder="Search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="pl-3 bg-background"
                      data-testid="input-search-cases"
                    />
                  </div>
                  <Select value={sortBy} onValueChange={(v) => setSortBy(v as SortOption)}>
                    <SelectTrigger className="w-[130px] sm:w-[140px] shrink-0 bg-background" data-testid="select-sort">
                      <SortAsc className="w-4 h-4 mr-2 text-muted-foreground" />
                      <SelectValue placeholder="Sort by" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="deadline">Deadline</SelectItem>
                      <SelectItem value="created">Date Created</SelectItem>
                      <SelectItem value="client">Client Name</SelectItem>
                      <SelectItem value="priority">Priority</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="mb-3">
              <MatterQuickFilters
                matters={categorizedCases[activeTab] || []}
                filters={quickFilters}
                onChange={setQuickFilters}
                dueThisWeekCount={filterMatters(categorizedCases[activeTab] || [], { ...quickFilters, dueThisWeek: true }).length}
              />
              </div>
              <TabsList className="bg-muted/50 p-1 h-auto flex-wrap justify-start">
                <TabsTrigger 
                  value="active" 
                  className="data-[state=active]:bg-background data-[state=active]:shadow-sm gap-2 px-3 py-2"
                  data-testid="tab-active"
                >
                  <Clock className="w-4 h-4" />
                  <span>Active</span>
                  {tabCounts.active > 0 && (
                    <Badge variant="secondary" className="ml-1 h-5 min-w-5 px-1.5 text-xs">
                      {tabCounts.active}
                    </Badge>
                  )}
                </TabsTrigger>
                <TabsTrigger 
                  value="review" 
                  className="data-[state=active]:bg-background data-[state=active]:shadow-sm gap-2 px-3 py-2"
                  data-testid="tab-review"
                >
                  <AlertTriangle className="w-4 h-4" />
                  <span className="hidden sm:inline">Awaiting Review</span>
                  <span className="sm:hidden">Review</span>
                  {tabCounts.review > 0 && (
                    <Badge variant="default" className="ml-1 h-5 min-w-5 px-1.5 text-xs bg-amber-500 text-white">
                      {tabCounts.review}
                    </Badge>
                  )}
                </TabsTrigger>
                <TabsTrigger 
                  value="completed" 
                  className="data-[state=active]:bg-background data-[state=active]:shadow-sm gap-2 px-3 py-2"
                  data-testid="tab-completed"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Completed</span>
                  {tabCounts.completed > 0 && (
                    <Badge variant="secondary" className="ml-1 h-5 min-w-5 px-1.5 text-xs">
                      {tabCounts.completed}
                    </Badge>
                  )}
                </TabsTrigger>
                <TabsTrigger 
                  value="archived" 
                  className="data-[state=active]:bg-background data-[state=active]:shadow-sm gap-2 px-3 py-2"
                  data-testid="tab-archived"
                >
                  <Archive className="w-4 h-4" />
                  <span>Archived</span>
                  {tabCounts.archived > 0 && (
                    <Badge variant="secondary" className="ml-1 h-5 min-w-5 px-1.5 text-xs">
                      {tabCounts.archived}
                    </Badge>
                  )}
                </TabsTrigger>
              </TabsList>
            </div>

            {/* Scrollable Case List */}
            <div className="max-h-[400px] overflow-y-auto p-4 sm:px-6">
              {filteredAndSortedCases.length > 0 ? (
                <>
                  <div className="flex items-center justify-between gap-3 mb-3 min-h-9">
                    {selectedCaseIds.size > 0 ? (
                      <div className="flex flex-wrap items-center gap-2" data-testid="bulk-actions-bar">
                        <span className="text-sm font-medium text-foreground">
                          {selectedCaseIds.size} selected
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 px-2 text-muted-foreground"
                          onClick={() => setSelectedCaseIds(new Set())}
                          data-testid="button-clear-selection"
                        >
                          <X className="w-3.5 h-3.5 mr-1" />
                          Clear
                        </Button>
                        {activeTab === "archived" ? (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8"
                            disabled={bulkArchiveMutation.isPending}
                            onClick={() => {
                              bulkArchiveMutation.mutate({
                                caseIds: Array.from(selectedCaseIds),
                                archived: false,
                              });
                            }}
                            data-testid="button-bulk-restore"
                          >
                            {bulkArchiveMutation.isPending ? (
                              <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                            ) : (
                              <ArchiveRestore className="w-3.5 h-3.5 mr-1.5" />
                            )}
                            Restore
                          </Button>
                        ) : (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8"
                            disabled={bulkArchiveMutation.isPending}
                            onClick={() => setBulkArchiveConfirmOpen(true)}
                            data-testid="button-bulk-archive"
                          >
                            {bulkArchiveMutation.isPending ? (
                              <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                            ) : (
                              <Archive className="w-3.5 h-3.5 mr-1.5" />
                            )}
                            Archive
                          </Button>
                        )}
                      </div>
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        Showing {filteredAndSortedCases.length} {filteredAndSortedCases.length === 1 ? 'matter' : 'matters'}
                        {searchQuery && ` matching "${searchQuery}"`}
                      </p>
                    )}
                  </div>
                  <CaseListView
                    cases={filteredAndSortedCases}
                    amlActivityDates={amlActivityDates}
                    complianceEnabled={amlComplianceVisible && !!user?.complianceThread}
                    selectionEnabled
                    selectedIds={selectedCaseIds}
                    onSelectionChange={setSelectedCaseIds}
                    spotlightIds={spotlight?.ids}
                    spotlightToken={spotlight?.token}
                    spotlightTone={spotlight?.tone}
                  />
                </>
              ) : searchQuery ? (
                <div className="flex flex-col items-center justify-center py-12 text-center">
                  <Search className="w-12 h-12 text-muted-foreground/50 mb-4" />
                  <h3 className="text-lg font-medium text-foreground mb-1">No results found</h3>
                  <p className="text-sm text-muted-foreground max-w-sm">
                    No cases match "{searchQuery}" in this category. Try a different search term or check other tabs.
                  </p>
                  <Button 
                    variant="outline" 
                    size="sm" 
                    className="mt-4"
                    onClick={() => setSearchQuery("")}
                  >
                    Clear search
                  </Button>
                </div>
              ) : (
                <EmptyState {...getEmptyStateForTab(activeTab)} />
              )}
            </div>
          </Tabs>
        </div>

      </div>

      {/* Listen, then assign or delete. Closing leaves the recordings on the dashboard. */}
      <Dialog
        open={queueOpen && !!unassignedImports?.length}
        onOpenChange={(open) => {
          if (!open) {
            snoozeAssignmentQueue();
            setQueueOpen(false);
          }
        }}
      >
        <DialogContent className="max-w-xl" data-testid="dialog-assign-recording-queue">
          {unassignedImports && unassignedImports.length > 0 && (
            <UnassignedRecordingQueue
              key={queueInitialId ?? "first"}
              recordings={unassignedImports}
              initialId={queueInitialId}
              onNotNow={() => {
                snoozeAssignmentQueue();
                setQueueOpen(false);
              }}
              onFinished={() => setQueueOpen(false)}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Discard GDPR Confirmation Dialog */}
      <Dialog open={!!discardTarget} onOpenChange={(open) => { if (!open) { setDiscardTarget(null); setDiscardConfirmed(false); setDiscardReason(""); } }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Trash2 className="w-5 h-5 text-destructive" />
              Discard recording
            </DialogTitle>
            <DialogDescription>
              This will permanently delete the stored audio recording. This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 pt-1">
            <div className="rounded-md bg-destructive/10 border border-destructive/20 p-3 text-sm text-destructive">
              <p className="font-medium">{discardTarget?.meetingTitle || "Untitled meeting"}</p>
              <p className="text-xs mt-0.5 opacity-80">
                {discardTarget?.meetingStartTime
                  ? format(new Date(discardTarget.meetingStartTime), "d MMM yyyy, HH:mm")
                  : discardTarget ? format(new Date(discardTarget.createdAt), "d MMM yyyy, HH:mm") : ""}
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="discard-reason">Reason</Label>
              <Textarea
                id="discard-reason"
                value={discardReason}
                onChange={(event) => setDiscardReason(event.target.value)}
                placeholder="e.g. Empty join - the other person never connected"
                rows={2}
                maxLength={500}
                data-testid="input-discard-reason"
              />
              <p className="text-xs text-muted-foreground">
                This is written to the audit log. The recording was never filed on a matter, so the entry is kept against your account rather than a case file.
              </p>
            </div>
            <label className="flex items-start gap-3 cursor-pointer" htmlFor="discard-confirm-check">
              <input
                id="discard-confirm-check"
                type="checkbox"
                checked={discardConfirmed}
                onChange={(e) => setDiscardConfirmed(e.target.checked)}
                className="mt-0.5 shrink-0"
                data-testid="checkbox-discard-confirm"
              />
              <span className="text-sm text-foreground">
                I confirm I want to permanently delete this recording and its audio. This cannot be recovered.
              </span>
            </label>
            <div className="flex gap-2">
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => { setDiscardTarget(null); setDiscardConfirmed(false); setDiscardReason(""); }}
                data-testid="button-discard-cancel"
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                className="flex-1"
                disabled={!discardConfirmed || discardReason.trim().length < 3 || discardMutation.isPending}
                onClick={() => {
                  if (discardTarget) discardMutation.mutate({ importId: discardTarget.id, reason: discardReason.trim() });
                }}
                data-testid="button-discard-confirm"
              >
                {discardMutation.isPending ? "Deleting..." : "Delete permanently"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={bulkArchiveConfirmOpen} onOpenChange={setBulkArchiveConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Archive {selectedCaseIds.size} {selectedCaseIds.size === 1 ? "matter" : "matters"}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Selected cases will move to the Archived tab. You can restore them later from there.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-bulk-archive-cancel">Cancel</AlertDialogCancel>
            <AlertDialogAction
              data-testid="button-bulk-archive-confirm"
              onClick={() => {
                bulkArchiveMutation.mutate({
                  caseIds: Array.from(selectedCaseIds),
                  archived: true,
                });
              }}
            >
              Archive
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
