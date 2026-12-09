import { useState } from "react";
import { ArrowLeft, Download, Clock, BarChart3 } from "lucide-react";
import { OverviewSection } from "@/components/OverviewSection";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import type { TimeEntry } from "@shared/schema";

type TimeEntryWithMeta = TimeEntry & {
  caseTitle?: string;
  clientName?: string;
  userName?: string;
  sessionTitle?: string;
  sessionRecordingType?: string;
};

export default function TimeSummary() {
  const [, setLocation] = useLocation();
  const today = new Date();
  const thirtyDaysAgo = new Date(today);
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  const [startDate, setStartDate] = useState(thirtyDaysAgo.toISOString().split("T")[0]);
  const [endDate, setEndDate] = useState(today.toISOString().split("T")[0]);

  const queryParams = new URLSearchParams();
  if (startDate) queryParams.set("startDate", new Date(startDate).toISOString());
  if (endDate) queryParams.set("endDate", new Date(endDate + "T23:59:59").toISOString());

  const { data: entries = [], isLoading } = useQuery<TimeEntryWithMeta[]>({
    queryKey: ["/api/time-entries", startDate, endDate],
    queryFn: async () => {
      const res = await fetch(`/api/time-entries?${queryParams.toString()}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch time entries");
      return res.json();
    },
  });

  const totalMinutes = entries.reduce((sum, e) => sum + e.durationMinutes, 0);
  const totalUnits = entries.reduce((sum, entry) => sum + Math.ceil(entry.durationMinutes / 6), 0);

  // What kind of meeting the time came from (helps write the narrative), not the session number.
  const meetingKind = (entry: TimeEntryWithMeta) => {
    if (entry.sessionRecordingType) {
      const t = entry.sessionRecordingType.replace(/_/g, " ");
      return t.charAt(0).toUpperCase() + t.slice(1);
    }
    return null;
  };
  const formatDuration = (minutes: number) => {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return h > 0 ? `${h}h ${m}m` : `${m}m`;
  };
  // Fee earner only matters when the list mixes people (supervisors, firm admins).
  const showFeeEarner = new Set(entries.map((e) => e.userName || "")).size > 1;
  const matterCount = new Set(entries.map((e) => e.caseId)).size;

  const handleExportCSV = () => {
    const params = new URLSearchParams();
    if (startDate) params.set("startDate", new Date(startDate).toISOString());
    if (endDate) params.set("endDate", new Date(endDate + "T23:59:59").toISOString());
    window.open(`/api/time-entries/export-csv?${params.toString()}`, "_blank");
  };

  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-5xl mx-auto px-6 lg:px-8 py-8">
        <Button
          variant="ghost"
          onClick={() => setLocation("/")}
          className="mb-6 gap-2"
          data-testid="button-back"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Dashboard
        </Button>

        <div className="mb-8">
          <h1 className="text-3xl font-semibold text-foreground flex items-center gap-3">
            <BarChart3 className="w-8 h-8" />
            Summary
          </h1>
          <p className="text-sm text-muted-foreground mt-1 max-w-xl">
            How your matters stand, and the time your recorded meetings took up.
          </p>
        </div>

        <OverviewSection />

        <div className="flex items-start justify-between gap-4 mb-4 flex-wrap">
          <div>
            <h2 className="text-xl font-semibold text-foreground flex items-center gap-2">
              <Clock className="w-5 h-5" />
              Recorded time
            </h2>
            <p className="text-sm text-muted-foreground mt-1 max-w-xl">
              Time taken up by your recorded meetings and calls, ready to copy into your time recording system. It covers recordings only, not your whole day.
            </p>
          </div>
          <Button
            variant="outline"
            onClick={handleExportCSV}
            className="gap-2"
            data-testid="button-export-csv"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </Button>
        </div>

        <Card className="mb-6">
          <CardContent className="pt-6">
            <div className="flex items-end gap-4 flex-wrap">
              <div className="space-y-2">
                <Label>Start Date</Label>
                <Input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  data-testid="input-start-date"
                />
              </div>
              <div className="space-y-2">
                <Label>End Date</Label>
                <Input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  data-testid="input-end-date"
                />
              </div>
            </div>
          </CardContent>
        </Card>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
          <Card>
            <CardContent className="pt-6 text-center">
              <p className="text-2xl font-semibold text-foreground" data-testid="text-total-entries">{matterCount}</p>
              <p className="text-xs text-muted-foreground">{matterCount === 1 ? "Matter" : "Matters"}, {entries.length} {entries.length === 1 ? "recording" : "recordings"}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6 text-center">
              <p className="text-2xl font-semibold text-foreground" data-testid="text-total-hours">{formatDuration(totalMinutes)}</p>
              <p className="text-xs text-muted-foreground">Recorded time</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6 text-center">
              <p className="text-2xl font-semibold text-foreground" data-testid="text-total-units">{totalUnits}</p>
              <p className="text-xs text-muted-foreground">Six-minute units</p>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>By recording</CardTitle>
            <CardDescription>Each recorded meeting or call, rounded up to six-minute units.</CardDescription>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <div className="space-y-3">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ) : entries.length === 0 ? (
              <p className="text-sm text-muted-foreground italic py-6 text-center" data-testid="text-no-entries">
                No time entries found for the selected date range
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left">
                      <th className="pb-2 pr-4 font-medium text-muted-foreground w-20">Date</th>
                      <th className="pb-2 pr-4 font-medium text-muted-foreground">Matter</th>
                      {showFeeEarner && <th className="pb-2 pr-4 font-medium text-muted-foreground">Fee earner</th>}
                      <th className="pb-2 pr-4 font-medium text-muted-foreground text-right">Duration</th>
                      <th className="pb-2 font-medium text-muted-foreground text-right">Units</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {entries.map((entry) => {
                      const kind = meetingKind(entry);
                      return (
                        <tr key={entry.id} className="align-top" data-testid={`row-time-entry-${entry.id}`}>
                          <td className="py-3 pr-4 whitespace-nowrap">
                            {new Date(entry.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
                          </td>
                          <td className="py-3 pr-4">
                            <button
                              type="button"
                              onClick={() => entry.caseId && setLocation(`/case/${entry.caseId}`)}
                              className="text-left font-medium text-foreground hover:underline"
                            >
                              {entry.caseTitle || "Matter"}
                            </button>
                            <p className="text-xs text-muted-foreground mt-0.5">
                              {[entry.clientName, kind].filter(Boolean).join(" · ")}
                            </p>
                          </td>
                          {showFeeEarner && <td className="py-3 pr-4 whitespace-nowrap">{entry.userName || "-"}</td>}
                          <td className="py-3 pr-4 text-right whitespace-nowrap tabular-nums">{formatDuration(entry.durationMinutes)}</td>
                          <td className="py-3 text-right tabular-nums">{Math.ceil(entry.durationMinutes / 6)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t font-medium">
                      <td colSpan={showFeeEarner ? 3 : 2} className="py-3">Total</td>
                      <td className="py-3 pr-4 text-right tabular-nums">{formatDuration(totalMinutes)}</td>
                      <td className="py-3 text-right tabular-nums">{totalUnits}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
