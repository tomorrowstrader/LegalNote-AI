import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { 
  ListTodo, 
  Sparkles, 
  User, 
  Calendar, 
  Loader2, 
  CheckCircle2,
  Trash2,
  ShieldCheck,
  FileEdit,
  Plus,
  PenLine,
  X,
  Scale,
  Users,
  Volume2,
  Mic,
} from "lucide-react";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { ActionItem } from "@shared/schema";

/** An obligation with the meeting it was said in and where, as the list route returns it. */
export type ObligationItem = ActionItem & {
  meetingSessionId?: string | null;
  sourceStartMs?: number | null;
};

export type ObligationMeeting = { id: string; label: string };

interface ActionItemsViewerProps {
  caseId: string;
  hasTranscript: boolean;
  matterKind?: string;
  professionalLabel?: string;
  /** The matter's meetings, oldest first. */
  meetings?: ObligationMeeting[];
  /** "all", or the meeting whose obligations to show. */
  meetingFilter?: string;
  onMeetingFilterChange?: (meetingId: string) => void;
  /** The meeting on screen, when its transcript is loaded (so it can be searched for obligations). */
  transcriptMeetingId?: string | null;
  /** Play the moment an obligation was said. */
  onHearIt?: (item: ObligationItem) => void;
}

const PRIORITY_ORDER: Record<string, number> = { high: 0, medium: 1, low: 2 };

/** Waiting for approval first, then open, then done; within those, most urgent first. */
function sortObligations(items: ObligationItem[]): ObligationItem[] {
  const stage = (i: ObligationItem) => ((i as any).status !== "approved" ? 0 : i.completed ? 2 : 1);
  return [...items].sort((a, b) => {
    const byStage = stage(a) - stage(b);
    if (byStage !== 0) return byStage;
    const byPriority = (PRIORITY_ORDER[a.priority] ?? 1) - (PRIORITY_ORDER[b.priority] ?? 1);
    if (byPriority !== 0) return byPriority;
    const aDue = a.dueDate ? new Date(a.dueDate).getTime() : Infinity;
    const bDue = b.dueDate ? new Date(b.dueDate).getTime() : Infinity;
    return aDue - bDue;
  });
}

type ObligationParty = "solicitor" | "client";

function isClientAssignee(assignee: string | null | undefined): boolean {
  if (!assignee) return false;
  return /\bclient\b/i.test(assignee.trim());
}

function getObligationParty(item: ActionItem): ObligationParty {
  return isClientAssignee(item.assignee) ? "client" : "solicitor";
}

function getPriorityBadge(priority: string) {
  switch (priority) {
    case 'high':
      return <Badge variant="destructive" className="text-xs">High</Badge>;
    case 'medium':
      return <Badge variant="secondary" className="text-xs">Medium</Badge>;
    case 'low':
      return <Badge variant="outline" className="text-xs">Low</Badge>;
    default:
      return <Badge variant="secondary" className="text-xs">{priority}</Badge>;
  }
}

function getStatusBadge(status: string | null) {
  if (status === 'approved') {
    return (
      <Badge variant="outline" className="text-xs bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-400 border-green-200 dark:border-green-800">
        <ShieldCheck className="w-3 h-3 mr-1" />
        Approved
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="text-xs bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800">
      <FileEdit className="w-3 h-3 mr-1" />
      Draft
    </Badge>
  );
}

function ObligationItemRow({
  item,
  idx,
  testIdPrefix,
  onToggle,
  onApprove,
  onDelete,
  togglePending,
  approvePending,
  deletePending,
  compact = false,
  meetingLabel,
  onHearIt,
}: {
  item: ObligationItem;
  idx: number;
  testIdPrefix: string;
  onToggle: (id: string, completed: boolean) => void;
  onApprove: (id: string) => void;
  onDelete?: (id: string) => void;
  togglePending: boolean;
  approvePending: boolean;
  deletePending?: boolean;
  compact?: boolean;
  /** Which meeting it came from, shown when obligations from several meetings are listed together. */
  meetingLabel?: string | null;
  onHearIt?: (item: ObligationItem) => void;
}) {
  const status = (item as any).status as string | null;
  const canHear = !!onHearIt && typeof item.sourceStartMs === "number";
  const showSpecificAssignee =
    !!item.assignee &&
    !/^solicitor$/i.test(item.assignee.trim()) &&
    !/^client$/i.test(item.assignee.trim());

  return (
    <div
      className={cn(
        "flex items-start gap-3 p-3 rounded-lg border bg-card transition-opacity group",
        item.completed && "opacity-60",
        compact && item.completed && "bg-muted/50"
      )}
      data-testid={`${testIdPrefix}-${idx}`}
    >
      <Checkbox
        checked={item.completed}
        onCheckedChange={(checked) => onToggle(item.id, !!checked)}
        disabled={togglePending || status !== 'approved'}
        className="mt-0.5"
        title={status !== 'approved' ? "Approve this item first before marking as complete" : undefined}
        data-testid={`checkbox-${testIdPrefix}-${idx}`}
      />

      <div className="flex-1 min-w-0">
        <p className={cn(
          "text-sm",
          item.completed && "line-through text-muted-foreground"
        )}>
          {item.description}
        </p>

        <div className="flex items-center gap-2 mt-1.5 flex-wrap">
          {getStatusBadge(status)}
          {getPriorityBadge(item.priority)}

          {(item as any).isManual && (
            <Badge variant="outline" className="text-xs bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-400 border-blue-200 dark:border-blue-800">
              <PenLine className="w-3 h-3 mr-1" />
              Manual
            </Badge>
          )}

          {showSpecificAssignee && (
            <div className="flex items-center gap-1 text-xs text-muted-foreground">
              <User className="w-3 h-3" />
              {item.assignee}
            </div>
          )}

          {item.dueDate && (
            <div className={cn(
              "flex items-center gap-1 text-xs",
              new Date(item.dueDate) < new Date() && !item.completed
                ? "text-destructive"
                : "text-muted-foreground"
            )}>
              <Calendar className="w-3 h-3" />
              {format(new Date(item.dueDate), "dd MMM yyyy")}
            </div>
          )}

          {status === 'approved' && (item as any).approvedAt && (
            <div className="flex items-center gap-1 text-xs text-muted-foreground">
              <ShieldCheck className="w-3 h-3 text-green-600 dark:text-green-400" />
              Approved {format(new Date((item as any).approvedAt), "dd MMM")}
            </div>
          )}

          {item.completed && item.completedAt && (
            <div className="flex items-center gap-1 text-xs text-muted-foreground">
              <CheckCircle2 className="w-3 h-3 text-green-600 dark:text-green-400" />
              Completed {format(new Date(item.completedAt), "dd MMM")}
            </div>
          )}

          {meetingLabel && (
            <div className="flex items-center gap-1 text-xs text-muted-foreground" data-testid={`text-meeting-${testIdPrefix}-${idx}`}>
              <Mic className="w-3 h-3" />
              {meetingLabel}
            </div>
          )}

          {canHear && (
            <Button
              size="sm"
              variant="ghost"
              className="h-6 px-1.5 gap-1 text-xs text-muted-foreground hover:text-foreground"
              onClick={() => onHearIt!(item)}
              title="Play the moment this was said"
              data-testid={`button-hear-${testIdPrefix}-${idx}`}
            >
              <Volume2 className="w-3 h-3" />
              Hear it
            </Button>
          )}
        </div>
      </div>

      {!compact && (
        <div className="flex items-center gap-1">
          {status !== 'approved' && (
            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8"
              onClick={() => onApprove(item.id)}
              disabled={approvePending}
              title="Approve this obligation"
              data-testid={`button-approve-${testIdPrefix}-${idx}`}
            >
              <ShieldCheck className="w-4 h-4 text-green-600 dark:text-green-400" />
            </Button>
          )}
          {onDelete && (
            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8 opacity-0 group-hover:opacity-100 hover:opacity-100"
              onClick={() => onDelete(item.id)}
              disabled={deletePending}
              data-testid={`button-delete-${testIdPrefix}-${idx}`}
            >
              <Trash2 className="w-4 h-4 text-muted-foreground" />
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function ObligationColumn({
  title,
  subtitle,
  icon: Icon,
  items,
  emptyLabel,
  testIdPrefix,
  onToggle,
  onApprove,
  onDelete,
  togglePending,
  approvePending,
  deletePending,
  meetingLabelFor,
  onHearIt,
}: {
  title: string;
  subtitle: string;
  icon: typeof Scale;
  items: ObligationItem[];
  emptyLabel: string;
  testIdPrefix: string;
  onToggle: (id: string, completed: boolean) => void;
  onApprove: (id: string) => void;
  onDelete: (id: string) => void;
  togglePending: boolean;
  approvePending: boolean;
  deletePending: boolean;
  meetingLabelFor?: (item: ObligationItem) => string | null;
  onHearIt?: (item: ObligationItem) => void;
}) {
  const completedCount = items.filter((i) => i.completed).length;

  return (
    <div
      className="flex flex-col min-w-0 rounded-lg border bg-muted/20"
      data-testid={`column-${testIdPrefix}`}
    >
      <div className="flex items-center justify-between gap-2 px-3 py-2.5 border-b bg-muted/40 rounded-t-lg">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Icon className="w-4 h-4 text-muted-foreground shrink-0" />
            <h3 className="text-sm font-semibold truncate">{title}</h3>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5 pl-6">{subtitle}</p>
        </div>
        <Badge variant="secondary" className="shrink-0 text-xs" data-testid={`badge-${testIdPrefix}-count`}>
          {completedCount}/{items.length}
        </Badge>
      </div>

      {/* Grows with its items: the page scrolls, not a box inside it. */}
      <div>
        <div className="space-y-2 p-3">
          {items.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <Icon className="w-7 h-7 mx-auto mb-2 opacity-40" />
              <p className="text-xs">{emptyLabel}</p>
            </div>
          ) : (
            items.map((item, idx) => (
              <ObligationItemRow
                key={item.id}
                item={item}
                idx={idx}
                testIdPrefix={testIdPrefix}
                onToggle={onToggle}
                onApprove={onApprove}
                onDelete={onDelete}
                togglePending={togglePending}
                approvePending={approvePending}
                deletePending={deletePending}
                meetingLabel={meetingLabelFor?.(item) ?? null}
                onHearIt={onHearIt}
              />
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export default function ActionItemsViewer({
  caseId,
  hasTranscript,
  matterKind,
  professionalLabel,
  meetings = [],
  meetingFilter = "all",
  onMeetingFilterChange,
  transcriptMeetingId = null,
  onHearIt,
}: ActionItemsViewerProps) {
  const internal = matterKind === "internal";
  const sideLabel = professionalLabel?.trim() || "Fee earner";
  const professionalColumnTitle = internal ? "Action points" : `${sideLabel} obligations`;
  const professionalEmpty = internal ? "No action points" : `No ${sideLabel.toLowerCase()} obligations`;
  const professionalSubtitle = internal ? "Who will do it" : "Actions for the fee earner";
  const [isExtracting, setIsExtracting] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [newDescription, setNewDescription] = useState("");
  const [newAssignee, setNewAssignee] = useState("Solicitor");
  const [newPriority, setNewPriority] = useState("medium");
  const { toast } = useToast();
  const actionItemsQueryKey = [`/api/cases/${caseId}/action-items`] as const;
  
  const { data: items, isLoading } = useQuery<ObligationItem[]>({
    queryKey: actionItemsQueryKey,
  });

  const markItemsApproved = (current: ObligationItem[] | undefined, ids: Set<string>) => {
    if (!current) return current;
    const approvedAt = new Date().toISOString();
    return current.map((item) =>
      ids.has(item.id)
        ? ({ ...item, status: 'approved', approvedAt } as unknown as ObligationItem)
        : item
    );
  };

  const extractMutation = useMutation({
    mutationFn: async (sessionId: string | null) => {
      setIsExtracting(true);
      const response = await apiRequest(
        'POST',
        `/api/cases/${caseId}/extract-action-items`,
        sessionId ? { sessionId } : undefined,
      );
      return response;
    },
    onSuccess: (data: any) => {
      setIsExtracting(false);
      queryClient.invalidateQueries({ queryKey: actionItemsQueryKey });
      toast({
        title: data?.skipped ? "Already done" : "Obligations found",
        description: data?.skipped
          ? "This meeting's obligations are already listed."
          : `Found ${data.items?.length || 0} obligations in this meeting.`,
      });
    },
    onError: (error: any) => {
      setIsExtracting(false);
      toast({
        title: "Extraction Failed",
        description: error.message || "Failed to extract obligations",
        variant: "destructive",
      });
    },
  });

  const toggleMutation = useMutation({
    mutationFn: async ({ id, completed }: { id: string; completed: boolean }) => {
      return await apiRequest('PATCH', `/api/action-items/${id}`, { completed });
    },
    onMutate: async ({ id, completed }) => {
      await queryClient.cancelQueries({ queryKey: actionItemsQueryKey });
      const previous = queryClient.getQueryData<ObligationItem[]>(actionItemsQueryKey);
      queryClient.setQueryData<ObligationItem[]>(actionItemsQueryKey, (current) =>
        current?.map((item) =>
          item.id === id
            ? {
                ...item,
                completed,
                completedAt: completed ? new Date().toISOString() : null,
              } as ActionItem
            : item
        )
      );
      return { previous };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: actionItemsQueryKey });
    },
    onError: (error: any, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(actionItemsQueryKey, context.previous);
      }
      toast({
        title: "Update Failed",
        description: error.message || "Failed to update obligation",
        variant: "destructive",
      });
    },
  });

  const approveMutation = useMutation({
    mutationFn: async (id: string) => {
      return await apiRequest('PATCH', `/api/action-items/${id}`, { status: 'approved' });
    },
    onMutate: async (id: string) => {
      await queryClient.cancelQueries({ queryKey: actionItemsQueryKey });
      const previous = queryClient.getQueryData<ObligationItem[]>(actionItemsQueryKey);
      queryClient.setQueryData<ObligationItem[]>(actionItemsQueryKey, (current) =>
        markItemsApproved(current, new Set([id]))
      );
      return { previous };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: actionItemsQueryKey });
      toast({
        title: "Obligation Approved",
        description: "The obligation has been approved and is now part of the case record.",
      });
    },
    onError: (error: any, _id, context) => {
      if (context?.previous) {
        queryClient.setQueryData(actionItemsQueryKey, context.previous);
      }
      toast({
        title: "Approval Failed",
        description: error.message || "Failed to approve obligation",
        variant: "destructive",
      });
    },
  });

  const bulkApproveMutation = useMutation({
    mutationFn: async () => {
      return await apiRequest<{ success: boolean; approvedCount: number; items?: ActionItem[] }>(
        'POST',
        `/api/cases/${caseId}/action-items/approve-all`
      );
    },
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: actionItemsQueryKey });
      const previous = queryClient.getQueryData<ObligationItem[]>(actionItemsQueryKey);
      const pendingIds = new Set(
        (previous || [])
          .filter((item) => (item as any).status !== 'approved')
          .map((item) => item.id)
      );
      queryClient.setQueryData<ObligationItem[]>(actionItemsQueryKey, (current) =>
        markItemsApproved(current, pendingIds)
      );
      return { previous, pendingCount: pendingIds.size };
    },
    onSuccess: (data, _vars, context) => {
      if (data.items?.length) {
        const approvedById = new Map(data.items.map((item) => [item.id, item]));
        queryClient.setQueryData<ObligationItem[]>(actionItemsQueryKey, (current) =>
          // Keep the meeting and moment: the approve route returns plain rows.
          current?.map((item) => {
            const approved = approvedById.get(item.id);
            return approved ? { ...item, ...approved } : item;
          })
        );
      }
      queryClient.invalidateQueries({ queryKey: actionItemsQueryKey });
      toast({
        title: "Obligations Approved",
        description: `${data.approvedCount || context?.pendingCount || 0} obligations have been approved.`,
      });
    },
    onError: (error: any, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(actionItemsQueryKey, context.previous);
      }
      toast({
        title: "Bulk Approval Failed",
        description: error.message || "Failed to approve obligations",
        variant: "destructive",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      return await apiRequest('DELETE', `/api/action-items/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: actionItemsQueryKey });
      toast({
        title: "Obligation Deleted",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Delete Failed",
        description: error.message || "Failed to delete obligation",
        variant: "destructive",
      });
    },
  });

  const createManualMutation = useMutation({
    mutationFn: async (data: { description: string; assignee?: string; priority?: string }) => {
      return await apiRequest('POST', `/api/cases/${caseId}/action-items/manual`, data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: actionItemsQueryKey });
      setShowAddForm(false);
      setNewDescription("");
      setNewAssignee("Solicitor");
      setNewPriority("medium");
      toast({
        title: "Obligation Created",
        description: "The obligation has been added as a draft.",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Creation Failed",
        description: error.message || "Failed to create obligation",
        variant: "destructive",
      });
    },
  });

  const handleAddActionItem = () => {
    if (!newDescription.trim()) return;
    createManualMutation.mutate({
      description: newDescription.trim(),
      assignee: internal ? (newAssignee.trim() || "Unassigned") : newAssignee,
      priority: newPriority,
    });
  };

  if (isLoading) {
    return (
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <ListTodo className="w-4 h-4" />
            Obligations
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-center py-4">
            <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
          </div>
        </CardContent>
      </Card>
    );
  }

  const allItems = items || [];
  // Meetings that have obligations, plus the one on screen, oldest first.
  const meetingsWithItems = meetings.filter(
    (m) => m.id === transcriptMeetingId || allItems.some((i) => i.meetingSessionId === m.id),
  );
  const meetingLabelById = new Map(meetings.map((m) => [m.id, m.label]));
  const activeFilter =
    meetingFilter !== "all" && meetings.some((m) => m.id === meetingFilter) ? meetingFilter : "all";
  const shownItems = sortObligations(
    activeFilter === "all" ? allItems : allItems.filter((i) => i.meetingSessionId === activeFilter),
  );
  const showMeetingFilter = meetings.length > 1 && !!onMeetingFilterChange;
  // On the list of all meetings, say which meeting each obligation came from.
  const meetingLabelFor =
    meetings.length > 1 && activeFilter === "all"
      ? (item: ObligationItem) => (item.meetingSessionId ? meetingLabelById.get(item.meetingSessionId) ?? null : null)
      : undefined;

  const completedCount = shownItems.filter(i => i.completed).length;
  const totalCount = shownItems.length;
  const shownDraftCount = shownItems.filter(i => (i as any).status !== 'approved').length;
  // Approve all acts on the whole matter, so it counts every draft, shown or not.
  const draftItems = allItems.filter(i => (i as any).status !== 'approved');
  const solicitorItems = shownItems.filter((item) => getObligationParty(item) === "solicitor");
  const clientItems = shownItems.filter((item) => getObligationParty(item) === "client");

  // The meeting to search for obligations: the one on screen, when it has a transcript and none yet.
  // A matter with no meetings keeps the old rule: search when there are no obligations at all.
  const extractMeetingId =
    transcriptMeetingId && (activeFilter === "all" || activeFilter === transcriptMeetingId)
      ? transcriptMeetingId
      : null;
  const canExtract = hasTranscript && (
    meetings.length === 0
      ? allItems.length === 0
      : !!extractMeetingId && !allItems.some((i) => i.meetingSessionId === extractMeetingId)
  );
  const extractLabel =
    extractMeetingId && meetings.length > 1
      ? `Find obligations in ${meetingLabelById.get(extractMeetingId) ?? "this meeting"}`
      : "Find obligations";

  const handleToggle = (id: string, completed: boolean) => {
    toggleMutation.mutate({ id, completed });
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <CardTitle className="text-base flex items-center gap-2">
            <ListTodo className="w-4 h-4" />
            Obligations
          </CardTitle>
          <div className="flex items-center gap-2 flex-wrap">
            {totalCount > 0 && (
              <div className="flex items-center gap-1.5">
                <Badge variant="secondary" data-testid="badge-action-item-count">
                  {completedCount}/{totalCount} complete
                </Badge>
                {shownDraftCount > 0 ? (
                  <Badge variant="outline" className="text-xs bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800" data-testid="badge-draft-count">
                    <FileEdit className="w-3 h-3 mr-1" />
                    {shownDraftCount} to approve
                  </Badge>
                ) : (
                  <Badge variant="outline" className="text-xs bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-400 border-green-200 dark:border-green-800" data-testid="badge-approved-count">
                    <ShieldCheck className="w-3 h-3 mr-1" />
                    All approved
                  </Badge>
                )}
              </div>
            )}
            {draftItems.length > 0 && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => bulkApproveMutation.mutate()}
                disabled={bulkApproveMutation.isPending}
                data-testid="button-approve-all"
              >
                {bulkApproveMutation.isPending ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-1 animate-spin" />
                    Approving...
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-4 h-4 mr-1" />
                    {draftItems.length > shownDraftCount
                      ? `Approve all ${draftItems.length} on this matter`
                      : `Approve all (${draftItems.length})`}
                  </>
                )}
              </Button>
            )}
            {canExtract && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => extractMutation.mutate(meetings.length === 0 ? null : extractMeetingId)}
                disabled={isExtracting}
                data-testid="button-extract-action-items"
              >
                {isExtracting ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-1 animate-spin" />
                    Searching the meeting...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4 mr-1" />
                    {extractLabel}
                  </>
                )}
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              onClick={() => setShowAddForm(!showAddForm)}
              data-testid="button-add-action-item"
            >
              {showAddForm ? (
                <>
                  <X className="w-4 h-4 mr-1" />
                  Cancel
                </>
              ) : (
                <>
                  <Plus className="w-4 h-4 mr-1" />
                  Add
                </>
              )}
            </Button>
          </div>
        </div>
        {showMeetingFilter && (
          <div className="flex items-center gap-1.5 flex-wrap pt-2" role="group" aria-label="Show obligations from" data-testid="filter-obligation-meetings">
            {[{ id: "all", label: "All meetings" }, ...meetingsWithItems].map((m) => {
              const count = m.id === "all" ? allItems.length : allItems.filter((i) => i.meetingSessionId === m.id).length;
              const selected = activeFilter === m.id;
              return (
                <Button
                  key={m.id}
                  size="sm"
                  variant={selected ? "default" : "outline"}
                  className="h-7 rounded-full px-3 text-xs"
                  aria-pressed={selected}
                  onClick={() => onMeetingFilterChange?.(m.id)}
                  data-testid={`filter-meeting-${m.id}`}
                >
                  {m.label}
                  <span className={cn("ml-1.5 tabular-nums", selected ? "opacity-80" : "text-muted-foreground")}>{count}</span>
                </Button>
              );
            })}
          </div>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        {showAddForm && (
          <div className="p-3 rounded-lg border bg-muted/30 space-y-3">
            <div className="flex items-center gap-2 text-sm font-medium">
              <PenLine className="w-4 h-4" />
              Add Manual Obligation
            </div>
            <div className="space-y-2">
              <div>
                <Label htmlFor="new-description" className="text-xs text-muted-foreground">Description</Label>
                <Input
                  id="new-description"
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Enter obligation description..."
                  data-testid="input-new-action-description"
                />
              </div>
              <div className="flex gap-2 flex-wrap">
                <div className="flex-1 min-w-[140px]">
                  <Label htmlFor="new-assignee" className="text-xs text-muted-foreground">
                    {internal ? "Owner" : "Assigned to"}
                  </Label>
                  {internal ? (
                    <Input
                      id="new-assignee"
                      value={newAssignee === "Solicitor" ? "" : newAssignee}
                      onChange={(e) => setNewAssignee(e.target.value)}
                      placeholder="Name"
                      data-testid="input-new-action-owner"
                    />
                  ) : (
                  <Select
                    value={newAssignee === "Client" ? "Client" : "Solicitor"}
                    onValueChange={setNewAssignee}
                  >
                    <SelectTrigger id="new-assignee" data-testid="select-new-action-assignee">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Solicitor">{sideLabel}</SelectItem>
                      <SelectItem value="Client">Client</SelectItem>
                    </SelectContent>
                  </Select>
                  )}
                </div>
                <div className="w-[120px]">
                  <Label htmlFor="new-priority" className="text-xs text-muted-foreground">Priority</Label>
                  <Select value={newPriority} onValueChange={setNewPriority}>
                    <SelectTrigger id="new-priority" data-testid="select-new-action-priority">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="high">High</SelectItem>
                      <SelectItem value="medium">Medium</SelectItem>
                      <SelectItem value="low">Low</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setShowAddForm(false);
                    setNewDescription("");
                  }}
                  data-testid="button-cancel-add-action"
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  onClick={handleAddActionItem}
                  disabled={!newDescription.trim() || createManualMutation.isPending}
                  data-testid="button-save-action-item"
                >
                  {createManualMutation.isPending ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-1 animate-spin" />
                      Adding...
                    </>
                  ) : (
                    <>
                      <Plus className="w-4 h-4 mr-1" />
                      Add Item
                    </>
                  )}
                </Button>
              </div>
            </div>
          </div>
        )}

        {totalCount === 0 && !showAddForm && (
          <div className="text-center py-6 text-muted-foreground">
            <ListTodo className="w-8 h-8 mx-auto mb-2 opacity-50" />
            <p className="text-sm">
              {activeFilter === "all" ? "No obligations found." : "No obligations from this meeting yet."}
            </p>
            {canExtract && (
              <p className="text-xs mt-1">Click "{extractLabel}" to search the meeting for them.</p>
            )}
            <p className="text-xs mt-1">Or click "Add" to create one manually.</p>
          </div>
        )}

        {totalCount > 0 && (
          <div className={internal ? "grid grid-cols-1 gap-3" : "grid grid-cols-1 lg:grid-cols-2 gap-3 items-start"}>
            <ObligationColumn
              title={professionalColumnTitle}
              subtitle={professionalSubtitle}
              icon={Scale}
              items={internal ? shownItems : solicitorItems}
              emptyLabel={professionalEmpty}
              testIdPrefix="solicitor-obligation"
              onToggle={handleToggle}
              onApprove={(id) => approveMutation.mutate(id)}
              onDelete={(id) => deleteMutation.mutate(id)}
              togglePending={toggleMutation.isPending}
              approvePending={approveMutation.isPending}
              deletePending={deleteMutation.isPending}
              meetingLabelFor={meetingLabelFor}
              onHearIt={onHearIt}
            />
            {!internal && (
            <ObligationColumn
              title="Client Obligations"
              subtitle="Actions for the client"
              icon={Users}
              items={clientItems}
              emptyLabel="No client obligations"
              testIdPrefix="client-obligation"
              onToggle={handleToggle}
              onApprove={(id) => approveMutation.mutate(id)}
              onDelete={(id) => deleteMutation.mutate(id)}
              togglePending={toggleMutation.isPending}
              approvePending={approveMutation.isPending}
              deletePending={deleteMutation.isPending}
              meetingLabelFor={meetingLabelFor}
              onHearIt={onHearIt}
            />
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
