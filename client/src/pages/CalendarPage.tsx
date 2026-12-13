import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  addDays,
  addWeeks,
  differenceInCalendarDays,
  format,
  isSameDay,
  isToday,
  startOfDay,
  startOfWeek,
} from "date-fns";
import {
  AlertTriangle,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FolderOpen,
  List,
  MapPin,
  RefreshCw,
  Users,
  Video,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import {
  layoutDayEvents,
  type CalendarViewEvent,
  type CalendarViewResponse,
} from "@shared/calendarView";

type ViewMode = "week" | "agenda";

const HOUR_PX = 52;
const DAY_START_HOUR = 0;
const DAY_END_HOUR = 24;
const AGENDA_DAYS = 14;
const PLATFORM_LABEL: Record<string, string> = { meet: "Google Meet", teams: "Teams", zoom: "Zoom", webex: "Webex" };
const PROVIDER_LABEL = { google: "Google Calendar", outlook: "Outlook" } as const;

function useIsPhone() {
  const [phone, setPhone] = useState(() => typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const on = () => setPhone(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return phone;
}

function useNow(intervalMs = 60_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

function timeRange(ev: CalendarViewEvent): string {
  if (ev.allDay) {
    const days = ev.startDate && ev.endDate ? differenceInCalendarDays(new Date(`${ev.endDate}T12:00`), new Date(`${ev.startDate}T12:00`)) : 1;
    return days > 1 ? `All day, ${days} days` : "All day";
  }
  return `${format(new Date(ev.start), "HH:mm")} to ${format(new Date(ev.end), "HH:mm")}`;
}

/** Does an event fall on this local day? */
function onDay(ev: CalendarViewEvent, day: Date): boolean {
  if (ev.allDay && ev.startDate && ev.endDate) {
    const key = format(day, "yyyy-MM-dd");
    return key >= ev.startDate && key < ev.endDate;
  }
  const dayStart = startOfDay(day).getTime();
  const dayEnd = addDays(startOfDay(day), 1).getTime();
  return new Date(ev.start).getTime() < dayEnd && new Date(ev.end).getTime() > dayStart;
}

function consentLine(status: string): string | null {
  switch (status) {
    case "approved": return "Client agreed to recording";
    case "sent": return "Consent email sent";
    case "declined": return "Client declined recording";
    case "expired": return "Consent request expired";
    default: return null;
  }
}

function EventDetails({ ev }: { ev: CalendarViewEvent }) {
  const ln = ev.legalnote;
  const consent = ln ? consentLine(ln.consentStatus) : null;
  return (
    <div className="space-y-3" data-testid={`calendar-event-details-${ev.id}`}>
      <div>
        <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
          {format(new Date(ev.allDay && ev.startDate ? `${ev.startDate}T12:00` : ev.start), "EEEE d MMMM")}
        </p>
        <h3 className="font-heading text-lg leading-snug mt-1 break-words">{ev.title}</h3>
        <p className="text-sm text-muted-foreground mt-0.5">
          {timeRange(ev)}
          {ev.tentative ? " · Maybe" : ""}
          {ev.free ? " · Free" : ""}
        </p>
      </div>

      {(ev.location || ev.attendeeCount > 0) && (
        <div className="space-y-1.5 text-sm">
          {ev.location && !ev.location.startsWith("http") && (
            <p className="flex items-start gap-2"><MapPin className="h-4 w-4 mt-0.5 shrink-0 text-muted-foreground" /><span className="break-words">{ev.location}</span></p>
          )}
          {ev.attendeeCount > 0 && (
            <p className="flex items-center gap-2"><Users className="h-4 w-4 shrink-0 text-muted-foreground" />{ev.attendeeCount} {ev.attendeeCount === 1 ? "guest" : "guests"}</p>
          )}
        </div>
      )}

      {ln && (
        <div className="rounded-lg border border-accent/30 bg-accent/10 p-3 text-sm space-y-1">
          <p className="font-medium">
            {ln.autoRecordEnabled ? "LegalNote will join and take the note" : "In LegalNote, not set to join"}
          </p>
          {consent && <p className="text-muted-foreground">{consent}</p>}
          {ln.caseId && (
            <Link href={`/case/${ln.caseId}`} className="inline-flex items-center gap-1.5 text-foreground underline underline-offset-2 decoration-accent">
              <FolderOpen className="h-3.5 w-3.5" />{ln.matterTitle || "Open matter"}
            </Link>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-2 pt-1">
        {ev.meetingUrl && (
          <Button asChild size="sm" className="gap-1.5">
            <a href={ev.meetingUrl} target="_blank" rel="noopener noreferrer" data-testid="button-calendar-join">
              <Video className="h-4 w-4" />Join {ev.platform ? PLATFORM_LABEL[ev.platform] : "call"}
            </a>
          </Button>
        )}
        {ev.webLink && (
          <Button asChild size="sm" variant="outline" className="gap-1.5">
            <a href={ev.webLink} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="h-4 w-4" />Open in {PROVIDER_LABEL[ev.provider]}
            </a>
          </Button>
        )}
      </div>
    </div>
  );
}

function eventTone(ev: CalendarViewEvent): string {
  if (ev.legalnote?.autoRecordEnabled) return "bg-primary text-primary-foreground border-primary";
  if (ev.free) return "bg-card text-foreground border-dashed border-border";
  return "bg-accent/15 text-foreground border-accent/40";
}

function EventChip({ ev, children, className, style }: { ev: CalendarViewEvent; children: React.ReactNode; className?: string; style?: React.CSSProperties }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          style={style}
          className={cn(
            "text-left rounded-md border overflow-hidden transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            eventTone(ev),
            ev.tentative && "opacity-75",
            className,
          )}
          data-testid={`calendar-event-${ev.id}`}
        >
          {children}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-80" align="start">
        <EventDetails ev={ev} />
      </PopoverContent>
    </Popover>
  );
}

function WeekView({ days, events, now }: { days: Date[]; events: CalendarViewEvent[]; now: Date }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const allDay = events.filter((e) => e.allDay);
  const timed = events.filter((e) => !e.allDay);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    // Open on the working day, or earlier if something starts earlier this week.
    const firstHour = Math.min(
      ...timed.filter((e) => days.some((d) => onDay(e, d))).map((e) => new Date(e.start).getHours()),
      8,
    );
    el.scrollTop = Math.max(0, firstHour - DAY_START_HOUR) * HOUR_PX - 8;
    // Only on a new week, not on every refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days[0]?.getTime()]);

  const hours = Array.from({ length: DAY_END_HOUR - DAY_START_HOUR }, (_, i) => DAY_START_HOUR + i);
  const grid = "grid grid-cols-[3.25rem_repeat(7,minmax(0,1fr))]";

  return (
    <div className="rounded-xl border border-card-border bg-card shadow-sm overflow-hidden">
      {/* Day headings */}
      <div className={cn(grid, "border-b border-border")}>
        <div />
        {days.map((d) => (
          <div key={d.toISOString()} className="px-2 py-2.5 text-center border-l border-border/60">
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">{format(d, "EEE")}</p>
            <p className={cn(
              "mx-auto mt-1 flex h-8 w-8 items-center justify-center rounded-full font-heading text-lg",
              isToday(d) && "bg-primary text-primary-foreground",
            )}>{format(d, "d")}</p>
          </div>
        ))}
      </div>

      {/* All-day row */}
      {allDay.length > 0 && (
        <div className={cn(grid, "border-b border-border bg-muted/40")}>
          <div className="px-1.5 py-2 font-mono text-[9px] uppercase tracking-wider text-muted-foreground text-right">All day</div>
          {days.map((d) => (
            <div key={d.toISOString()} className="border-l border-border/60 p-1 space-y-1 min-w-0">
              {allDay.filter((e) => onDay(e, d)).map((e) => (
                <EventChip key={e.id} ev={e} className="block w-full px-2 py-0.5 text-xs truncate">
                  {e.title}
                </EventChip>
              ))}
            </div>
          ))}
        </div>
      )}

      {/* Hours */}
      <div ref={scrollRef} className="relative overflow-y-auto" style={{ height: "min(68vh, 720px)" }}>
        <div className={grid} style={{ height: hours.length * HOUR_PX }}>
          <div className="relative">
            {hours.map((h) => (
              <div key={h} className="absolute right-2 -translate-y-1/2 font-mono text-[10px] text-muted-foreground" style={{ top: (h - DAY_START_HOUR) * HOUR_PX }}>
                {h === 0 ? "" : `${String(h).padStart(2, "0")}:00`}
              </div>
            ))}
          </div>
          {days.map((d) => {
            const dayStart = startOfDay(d).getTime();
            const dayEvents = timed.filter((e) => onDay(e, d));
            const placed = layoutDayEvents(dayEvents);
            const today = isToday(d);
            return (
              <div key={d.toISOString()} className={cn("relative border-l border-border/60", today && "bg-accent/[0.04]")}>
                {hours.map((h) => (
                  <div key={h} className="absolute inset-x-0 border-t border-border/50" style={{ top: (h - DAY_START_HOUR) * HOUR_PX }} />
                ))}
                {placed.map(({ event: e, column, columns }) => {
                  const s = Math.max(new Date(e.start).getTime(), dayStart);
                  const en = Math.min(new Date(e.end).getTime(), dayStart + 86_400_000);
                  const top = ((s - dayStart) / 3_600_000 - DAY_START_HOUR) * HOUR_PX;
                  const height = Math.max(((en - s) / 3_600_000) * HOUR_PX - 2, 20);
                  const short = height < 38;
                  return (
                    <EventChip
                      key={e.id}
                      ev={e}
                      className="absolute px-1.5 py-1"
                      style={{
                        top: top + 1,
                        height,
                        left: `calc(${(column / columns) * 100}% + 2px)`,
                        width: `calc(${100 / columns}% - 4px)`,
                      }}
                    >
                      <p className={cn("text-xs font-medium leading-tight", short ? "truncate" : "line-clamp-2")}>
                        {e.legalnote?.autoRecordEnabled && <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-accent align-middle" />}
                        {e.title}
                      </p>
                      {!short && (
                        <p className="text-[10px] opacity-75 mt-0.5 truncate">
                          {format(new Date(e.start), "HH:mm")}
                          {e.meetingUrl ? ` · ${PLATFORM_LABEL[e.platform ?? ""] ?? "Online"}` : e.location ? ` · ${e.location}` : ""}
                        </p>
                      )}
                    </EventChip>
                  );
                })}
                {today && (
                  <div
                    className="pointer-events-none absolute inset-x-0 z-10 flex items-center"
                    style={{ top: ((now.getTime() - dayStart) / 3_600_000 - DAY_START_HOUR) * HOUR_PX }}
                    aria-hidden
                  >
                    <span className="-ml-1 h-2 w-2 rounded-full bg-accent" />
                    <span className="h-px flex-1 bg-accent" />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function AgendaView({ days, events, now }: { days: Date[]; events: CalendarViewEvent[]; now: Date }) {
  const withEvents = days.map((d) => ({ day: d, items: events.filter((e) => onDay(e, d)) }));
  if (withEvents.every((g) => g.items.length === 0)) {
    return (
      <div className="rounded-xl border border-card-border bg-card p-10 text-center">
        <p className="font-heading text-xl">Nothing in your calendar</p>
        <p className="text-sm text-muted-foreground mt-1">for these two weeks.</p>
      </div>
    );
  }
  return (
    <div className="space-y-5">
      {withEvents.filter((g) => g.items.length > 0).map(({ day, items }) => (
        <section key={day.toISOString()}>
          <div className="flex items-baseline gap-3 mb-2">
            <h2 className={cn("font-heading text-xl", isToday(day) && "text-accent")}>{format(day, "EEEE d MMMM")}</h2>
            {isToday(day) && <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">Today</span>}
          </div>
          <div className="rounded-xl border border-card-border bg-card divide-y divide-border overflow-hidden">
            {items.map((e) => {
              const past = !e.allDay && new Date(e.end) < now;
              const live = !e.allDay && new Date(e.start) <= now && new Date(e.end) > now;
              return (
                <Popover key={e.id}>
                  <PopoverTrigger asChild>
                    <button type="button" className={cn("flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-muted/50 transition-colors", past && "opacity-55")} data-testid={`calendar-agenda-${e.id}`}>
                      <div className="w-14 shrink-0 font-mono text-xs pt-0.5 text-muted-foreground">
                        {e.allDay ? "All day" : format(new Date(e.start), "HH:mm")}
                      </div>
                      <span className={cn(
                        "mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full",
                        e.legalnote?.autoRecordEnabled ? "bg-primary ring-2 ring-accent/60" : e.free ? "border border-muted-foreground" : "bg-accent",
                      )} />
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-sm leading-snug break-words">{e.title}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {e.allDay ? timeRange(e) : `to ${format(new Date(e.end), "HH:mm")}`}
                          {e.meetingUrl ? ` · ${PLATFORM_LABEL[e.platform ?? ""] ?? "Online"}` : e.location ? ` · ${e.location}` : ""}
                          {e.legalnote?.autoRecordEnabled ? " · LegalNote joins" : ""}
                        </p>
                      </div>
                      {live && e.meetingUrl && (
                        <a
                          href={e.meetingUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(ev) => ev.stopPropagation()}
                          className="shrink-0 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground"
                        >
                          Join
                        </a>
                      )}
                    </button>
                  </PopoverTrigger>
                  <PopoverContent className="w-80" align="start"><EventDetails ev={e} /></PopoverContent>
                </Popover>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

export default function CalendarPage() {
  const isPhone = useIsPhone();
  const now = useNow();
  const [mode, setMode] = useState<ViewMode>(() => (isPhone ? "agenda" : "week"));
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()));

  useEffect(() => {
    if (isPhone) setMode("agenda");
  }, [isPhone]);

  const rangeStart = mode === "week" ? startOfWeek(anchor, { weekStartsOn: 1 }) : anchor;
  const dayCount = mode === "week" ? 7 : AGENDA_DAYS;
  const days = useMemo(
    () => Array.from({ length: dayCount }, (_, i) => addDays(rangeStart, i)),
    [rangeStart.getTime(), dayCount],
  );
  const rangeEnd = addDays(rangeStart, dayCount);
  const url = `/api/calendar/view?from=${encodeURIComponent(rangeStart.toISOString())}&to=${encodeURIComponent(rangeEnd.toISOString())}`;

  const { data, isLoading, isFetching, isError, refetch } = useQuery<CalendarViewResponse>({
    queryKey: [url],
    refetchInterval: 120_000,
    refetchOnWindowFocus: true,
    staleTime: 60_000,
    placeholderData: (prev) => prev,
  });

  const step = (dir: 1 | -1) => setAnchor((a) => (mode === "week" ? addWeeks(a, dir) : addDays(a, dir * AGENDA_DAYS)));
  const lastDay = addDays(rangeEnd, -1);
  const heading = rangeStart.getMonth() === lastDay.getMonth()
    ? `${format(rangeStart, "d")} to ${format(lastDay, "d MMMM yyyy")}`
    : `${format(rangeStart, "d MMM")} to ${format(lastDay, "d MMM yyyy")}`;
  const onThisRange = days.some((d) => isSameDay(d, now));

  const connected = data?.connected;
  const noneConnected = data && !connected?.google && !connected?.outlook;
  const events = data?.events ?? [];
  const ahead = events.filter((e) => !e.allDay && new Date(e.start) > now && isSameDay(new Date(e.start), now));

  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between mb-5">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-muted-foreground">Your calendar</p>
            <h1 className="font-heading text-3xl sm:text-4xl leading-tight mt-1" data-testid="text-calendar-range">{heading}</h1>
            {onThisRange && data && (
              <p className="text-sm text-muted-foreground mt-1">
                {ahead.length === 0 ? "Nothing else today." : `${ahead.length} more today, next at ${format(new Date(ahead[0].start), "HH:mm")}.`}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <div className="hidden md:inline-flex rounded-lg border border-border bg-card p-0.5" role="tablist" aria-label="View">
              {([["week", "Week", CalendarDays], ["agenda", "List", List]] as const).map(([m, label, Icon]) => (
                <button
                  key={m}
                  role="tab"
                  aria-selected={mode === m}
                  onClick={() => setMode(m)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm transition-colors",
                    mode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                  data-testid={`button-calendar-${m}`}
                >
                  <Icon className="h-4 w-4" />{label}
                </button>
              ))}
            </div>
            <Button variant="outline" size="sm" onClick={() => setAnchor(startOfDay(new Date()))} disabled={onThisRange && (mode === "week" || isSameDay(anchor, now))}>
              Today
            </Button>
            <div className="inline-flex">
              <Button variant="ghost" size="icon" onClick={() => step(-1)} aria-label="Earlier"><ChevronLeft className="h-5 w-5" /></Button>
              <Button variant="ghost" size="icon" onClick={() => step(1)} aria-label="Later"><ChevronRight className="h-5 w-5" /></Button>
            </div>
            <Button variant="ghost" size="icon" onClick={() => refetch()} aria-label="Refresh" disabled={isFetching}>
              <RefreshCw className={cn("h-4 w-4", isFetching && "animate-spin")} />
            </Button>
          </div>
        </header>

        {data && data.providers.length > 0 && (
          <p className="mb-3 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
            From {data.providers.map((p) => PROVIDER_LABEL[p]).join(" and ")}
            {" · "}
            <span className="normal-case tracking-normal font-sans text-xs">
              <span className="mr-1 inline-block h-2 w-2 rounded-sm bg-primary align-middle" /> LegalNote joins
            </span>
          </p>
        )}

        {data?.failed.map((f) => (
          <div key={f.provider} className="mb-3 flex items-start gap-3 rounded-lg border border-amber-500/40 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-sm">
            <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-amber-600" />
            <p className="flex-1">
              {f.needsReconnect
                ? `${PROVIDER_LABEL[f.provider]} needs signing in again before LegalNote can show it.`
                : `${PROVIDER_LABEL[f.provider]} could not be read just now. Showing everything else.`}
            </p>
            {f.needsReconnect && (
              <Link href="/settings?tab=integrations" className="shrink-0 font-medium underline underline-offset-2">Reconnect</Link>
            )}
          </div>
        ))}

        {isError && !data && (
          <div className="rounded-xl border border-card-border bg-card p-10 text-center">
            <p className="font-heading text-xl">Your calendar could not be loaded</p>
            <Button className="mt-4" variant="outline" onClick={() => refetch()}>Try again</Button>
          </div>
        )}

        {noneConnected && (
          <div className="rounded-xl border border-card-border bg-card p-10 text-center max-w-xl mx-auto">
            <CalendarDays className="mx-auto h-8 w-8 text-accent" />
            <p className="font-heading text-2xl mt-3">Connect your calendar</p>
            <p className="text-sm text-muted-foreground mt-2">
              Connect Google Calendar or Outlook to see your week here, alongside the meetings LegalNote will join.
            </p>
            <Button asChild className="mt-5"><Link href="/settings?tab=integrations">Connect a calendar</Link></Button>
          </div>
        )}

        {isLoading && !data && <Skeleton className="h-[70vh] w-full rounded-xl" />}

        {data && !noneConnected && (
          mode === "week"
            ? <WeekView days={days} events={events} now={now} />
            : <AgendaView days={days} events={events} now={now} />
        )}
      </div>
    </div>
  );
}
