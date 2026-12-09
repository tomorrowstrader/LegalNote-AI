import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Link } from "wouter";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import {
  CheckCircle2, Circle, AlertCircle, Clock, ArrowUpDown,
  ExternalLink, Filter, ChevronDown
} from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { format, isPast, isToday, isTomorrow } from "date-fns";

interface ActionItem {
  id: string;
  caseId: string;
  caseTitle?: string;
  clientName?: string;
  description: string;
  assignee?: string;
  dueDate?: string;
  priority: string;
  status: string;
  completed: boolean;
  completedAt?: string;
  createdAt: string;
}

export default function MyActions() {
  const { toast } = useToast();
  const [filterAssignee, setFilterAssignee] = useState<string>("all");
  const [filterPriority, setFilterPriority] = useState<string>("all");
  const [filterStatus, setFilterStatus] = useState<string>("pending");
  const [filterDue, setFilterDue] = useState<string>("all");
  const [filterCase, setFilterCase] = useState<string>("all");
  const [sortBy, setSortBy] = useState<string>("dueDate");
  const [searchTerm, setSearchTerm] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const { data: actionItems = [], isLoading } = useQuery<ActionItem[]>({
    queryKey: ['/api/action-items/all'],
  });

  const completeMutation = useMutation({
    mutationFn: async ({ itemId, completed }: { itemId: string; completed: boolean }) => {
      return await apiRequest('PATCH', `/api/action-items/${itemId}`, { completed });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/action-items/all'] });
      toast({ title: "Obligation updated", duration: 2000 });
    },
    onError: () => {
      toast({ title: "Failed to update obligation", variant: "destructive", duration: 3000 });
    }
  });

  const filtered = actionItems
    .filter(item => {
      if (filterAssignee !== "all" && item.assignee?.toLowerCase() !== filterAssignee) return false;
      if (filterPriority !== "all" && item.priority.toLowerCase() !== filterPriority.toLowerCase()) return false;
      if (filterStatus === "pending" && item.completed) return false;
      if (filterStatus === "completed" && !item.completed) return false;
      if (filterCase !== "all" && item.caseId !== filterCase) return false;
      if (filterDue === "overdue" && !(item.dueDate && isPast(new Date(item.dueDate)) && !isToday(new Date(item.dueDate)) && !item.completed)) return false;
      if (filterDue === "today" && !(item.dueDate && isToday(new Date(item.dueDate)))) return false;
      if (searchTerm && !item.description.toLowerCase().includes(searchTerm.toLowerCase())) return false;
      return true;
    })
    .sort((a, b) => {
      if (sortBy === "dueDate") {
        if (!a.dueDate && !b.dueDate) return 0;
        if (!a.dueDate) return 1;
        if (!b.dueDate) return -1;
        return new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime();
      }
      if (sortBy === "priority") {
        const order: Record<string, number> = { high: 0, medium: 1, low: 2 };
        return (order[a.priority.toLowerCase()] ?? 1) - (order[b.priority.toLowerCase()] ?? 1);
      }
      return 0;
    });

  const uniqueCases = Array.from(
    new Map(actionItems.map(i => [i.caseId, { id: i.caseId, title: i.caseTitle || 'Unknown case' }])).values()
  );

  const priorityConfig: Record<string, { label: string; className: string }> = {
    high: { label: "High", className: "text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800" },
    medium: { label: "Medium", className: "text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800" },
    low: { label: "Low", className: "text-green-600 dark:text-green-400 bg-green-50 dark:bg-green-950/30 border-green-200 dark:border-green-800" },
  };

  const getDueDateLabel = (dueDate?: string, completed?: boolean) => {
    if (!dueDate) return null;
    const date = new Date(dueDate);
    if (isPast(date) && !isToday(date) && !completed) {
      return { label: `Overdue · ${format(date, "d MMM")}`, className: "text-red-600 dark:text-red-400 font-medium" };
    }
    if (isToday(date)) return { label: "Due today", className: "text-amber-600 dark:text-amber-400" };
    if (isTomorrow(date)) return { label: "Due tomorrow", className: "text-amber-500 dark:text-amber-500" };
    return { label: format(date, "d MMM yyyy"), className: "text-muted-foreground" };
  };

  const stats = {
    total: actionItems.filter(i => !i.completed).length,
    overdue: actionItems.filter(i => !i.completed && i.dueDate && isPast(new Date(i.dueDate)) && !isToday(new Date(i.dueDate))).length,
    dueToday: actionItems.filter(i => !i.completed && i.dueDate && isToday(new Date(i.dueDate))).length,
    high: actionItems.filter(i => !i.completed && i.priority.toLowerCase() === 'high').length,
  };

  const handleStatClick = (statType: string) => {
    setFilterStatus("pending");
    setFilterAssignee("all");
    setFilterCase("all");
    setSearchTerm("");
    setFilterDue("all");
    setFilterPriority("all");
    setSortBy("dueDate");

    if (statType === "overdue") {
      setFilterDue("overdue");
    } else if (statType === "dueToday") {
      setFilterDue("today");
    } else if (statType === "high") {
      setFilterPriority("high");
      setSortBy("priority");
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">My Obligations</h1>
        <p className="text-sm text-muted-foreground mt-1">All outstanding obligations across your matters</p>
      </div>

      <div className="flex flex-wrap items-center gap-2" data-testid="obligation-stats">
        {([
          ["total", stats.total, "pending", "text-foreground"],
          ["overdue", stats.overdue, "overdue", "text-[#A8322D]"],
          ["dueToday", stats.dueToday, "due today", "text-amber-700 dark:text-amber-400"],
          ["high", stats.high, "high priority", "text-foreground"],
        ] as const).map(([key, n, label, tone]) => (
          <button
            key={key}
            type="button"
            onClick={() => handleStatClick(key)}
            className="inline-flex items-baseline gap-1.5 rounded-full border border-border bg-background px-3 py-1 text-sm hover:bg-muted"
            data-testid={`stat-card-${key === "dueToday" ? "due-today" : key === "high" ? "high-priority" : key}`}
          >
            <span className={`font-semibold tabular-nums ${tone}`}>{n}</span>
            <span className="text-muted-foreground">{label}</span>
          </button>
        ))}
      </div>

      <Card>
        <CardContent className="p-4">
          <div className="flex flex-wrap gap-3 items-center">
            <div className="flex items-center gap-1.5">
              <Filter className="w-4 h-4 text-muted-foreground" />
              <span className="text-sm text-muted-foreground">Filter:</span>
            </div>
            <Input
              placeholder="Search obligations..."
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className="w-48 h-8 text-sm"
              data-testid="input-search-obligations"
            />
            <Select value={filterStatus} onValueChange={setFilterStatus}>
              <SelectTrigger className="w-32 h-8 text-sm" data-testid="select-filter-status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All items</SelectItem>
                <SelectItem value="pending">Pending</SelectItem>
                <SelectItem value="completed">Completed</SelectItem>
              </SelectContent>
            </Select>
            <Select value={filterDue} onValueChange={setFilterDue}>
              <SelectTrigger className="w-32 h-8 text-sm" data-testid="select-filter-due">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All dates</SelectItem>
                <SelectItem value="overdue">Overdue</SelectItem>
                <SelectItem value="today">Due today</SelectItem>
              </SelectContent>
            </Select>
            <Select value={filterAssignee} onValueChange={setFilterAssignee}>
              <SelectTrigger className="w-36 h-8 text-sm" data-testid="select-filter-assignee">
                <SelectValue placeholder="Assignee" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All assignees</SelectItem>
                <SelectItem value="solicitor">Solicitor</SelectItem>
                <SelectItem value="client">Client</SelectItem>
              </SelectContent>
            </Select>
            <Select value={filterPriority} onValueChange={setFilterPriority}>
              <SelectTrigger className="w-32 h-8 text-sm" data-testid="select-filter-priority">
                <SelectValue placeholder="Priority" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All priorities</SelectItem>
                <SelectItem value="high">High</SelectItem>
                <SelectItem value="medium">Medium</SelectItem>
                <SelectItem value="low">Low</SelectItem>
              </SelectContent>
            </Select>
            {uniqueCases.length > 1 && (
              <Select value={filterCase} onValueChange={setFilterCase}>
                <SelectTrigger className="w-44 h-8 text-sm" data-testid="select-filter-case">
                  <SelectValue placeholder="Case" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All cases</SelectItem>
                  {uniqueCases.map(c => (
                    <SelectItem key={c.id} value={c.id}>{c.title}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <div className="flex items-center gap-1.5 ml-auto">
              <ArrowUpDown className="w-3 h-3 text-muted-foreground" />
              <Select value={sortBy} onValueChange={setSortBy}>
                <SelectTrigger className="w-32 h-8 text-sm" data-testid="select-sort">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="dueDate">By due date</SelectItem>
                  <SelectItem value="priority">By priority</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      {isLoading ? (
        <div className="space-y-3">
          {[1,2,3].map(i => (
            <Card key={i}>
              <CardContent className="p-4">
                <div className="h-4 bg-muted rounded animate-pulse w-3/4" />
                <div className="h-3 bg-muted rounded animate-pulse w-1/2 mt-2" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="py-12 flex flex-col items-center justify-center text-center">
            <CheckCircle2 className="w-10 h-10 text-muted-foreground mb-3" />
            <h3 className="text-base font-medium">No obligations found</h3>
            <p className="text-sm text-muted-foreground mt-1">
              {filterStatus === 'pending' ? "You're all caught up." : "No items match your filters."}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="rounded-xl border border-border bg-background divide-y divide-border overflow-hidden">
          {filtered.map(item => {
            const dueDateInfo = getDueDateLabel(item.dueDate, item.completed);
            const priorityCfg = priorityConfig[item.priority.toLowerCase()] ?? priorityConfig.medium;
            const isOverdue = item.dueDate && isPast(new Date(item.dueDate)) && !isToday(new Date(item.dueDate)) && !item.completed;
            const isExpanded = expandedId === item.id;

            return (
              <div
                key={item.id}
                className={`px-4 py-2.5 ${item.completed ? 'opacity-60' : ''}`}
                data-testid={`card-action-item-${item.id}`}
              >
                <div className="flex items-center gap-3">
                  <Checkbox
                    checked={item.completed}
                    onCheckedChange={checked => completeMutation.mutate({ itemId: item.id, completed: !!checked })}
                    className="shrink-0"
                    data-testid={`checkbox-action-${item.id}`}
                  />
                  <button
                    type="button"
                    className="flex-1 min-w-0 text-left"
                    onClick={() => setExpandedId(isExpanded ? null : item.id)}
                    aria-expanded={isExpanded}
                    data-testid={`toggle-expand-${item.id}`}
                  >
                    <p className={`text-sm truncate ${item.completed ? 'line-through text-muted-foreground' : 'text-foreground'}`}>
                      {item.description}
                    </p>
                    <p className="text-xs text-muted-foreground truncate">
                      {item.caseTitle || 'Unknown matter'}
                      {item.assignee ? ` · ${item.assignee}` : ''}
                      {item.priority.toLowerCase() === 'high' ? ' · High' : ''}
                    </p>
                  </button>
                  {dueDateInfo && (
                    <span className={`shrink-0 inline-flex items-center gap-1 text-xs ${dueDateInfo.className}`}>
                      {isOverdue ? <AlertCircle className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
                      {dueDateInfo.label}
                    </span>
                  )}
                  <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform ${isExpanded ? 'rotate-180' : ''}`} aria-hidden="true" />
                </div>

                {isExpanded && (
                  <div className="mt-2 ml-7 space-y-2 text-xs">
                    {item.description.length > 80 && <p className="text-sm text-foreground">{item.description}</p>}
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
                      <span className={`px-1.5 rounded border ${priorityCfg.className}`}>{priorityCfg.label}</span>
                      {item.clientName && <span>Client: <span className="text-foreground">{item.clientName}</span></span>}
                      <span>Created <span className="text-foreground">{format(new Date(item.createdAt), "d MMM yyyy")}</span></span>
                      {item.dueDate && <span>Due <span className="text-foreground">{format(new Date(item.dueDate), "d MMM yyyy")}</span></span>}
                    </div>
                    {item.caseId && (
                      <Link href={`/case/${item.caseId}?section=obligations`}>
                        <Button size="sm" variant="outline" className="h-7 gap-1.5 text-xs" data-testid={`button-go-to-matter-${item.id}`}>
                          <ExternalLink className="w-3 h-3" />
                          Go to matter
                        </Button>
                      </Link>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
