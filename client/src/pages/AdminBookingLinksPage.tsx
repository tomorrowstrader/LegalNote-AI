import { useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Loader2, Plus, Trash2, X } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, getApiErrorMessage } from "@/lib/queryClient";
import {
  PERSONAL_LINK_MAX_TIMES,
  PERSONAL_LINK_MAX_WINDOWS,
  PERSONAL_LINK_WINDOW_STEP_MINUTES,
  expandOfferedTimes,
} from "@shared/personalBookingLinks";

/** Personal booking links: send one person a /talk-style link in a few clicks. */

type Mode = "open" | "choose" | "fixed";
type LinkSummary = {
  id: string;
  mode: Mode;
  title: string;
  guestName: string | null;
  guestEmail: string | null;
  durationMinutes: number;
  recordCall: boolean;
  status: "waiting" | "booked" | "expired" | "cancelled";
  bookedStartsAt: string | null;
  expiresAt: string;
  createdAt: string;
  url: string | null;
};
type CreateResult =
  | { mode: "open" | "choose"; url: string; token: string; emailed: boolean; expiresAt: string }
  | { mode: "fixed"; startsAt: string; endsAt: string; platform: "teams" | "meet" };

const DURATIONS = [15, 20, 30, 45, 60];
const MODES: Array<{ value: Mode; label: string; hint: string }> = [
  { value: "open", label: "Any free time", hint: "They pick from your real availability." },
  { value: "choose", label: "Pick from my times", hint: "You offer times or windows; they choose one." },
  { value: "fixed", label: "Agreed time", hint: "Already agreed: the invitation goes straight out." },
];

const fmt = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));

/** datetime-local value (UK wall time on this machine) → ISO. */
const toIso = (local: string) => (local ? new Date(local).toISOString() : "");

/** One offered row: a single start, or a window when "until" is set (same day). */
type OfferRow = { at: string; until: string };
const emptyRow = (): OfferRow => ({ at: "", until: "" });

function rowToWindow(r: OfferRow): { start: Date; end: Date | null } | null {
  if (!r.at) return null;
  const start = new Date(r.at);
  if (Number.isNaN(start.getTime())) return null;
  if (!r.until) return { start, end: null };
  const end = new Date(`${r.at.slice(0, 10)}T${r.until}`);
  return Number.isNaN(end.getTime()) ? null : { start, end };
}

export default function AdminBookingLinksPage() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [mode, setMode] = useState<Mode>("open");
  const [guestName, setGuestName] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [title, setTitle] = useState("Call with Jazz");
  const [note, setNote] = useState("");
  const [duration, setDuration] = useState(30);
  const [recordCall, setRecordCall] = useState(false);
  const [rows, setRows] = useState<OfferRow[]>([emptyRow()]);
  const [fixedAt, setFixedAt] = useState("");
  const [result, setResult] = useState<CreateResult | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const enabled = useQuery<{ enabled: boolean }>({ queryKey: ["/api/booking-links/enabled"] });
  const links = useQuery<{ links: LinkSummary[] }>({
    queryKey: ["/api/booking-links"],
    enabled: !!enabled.data?.enabled,
  });

  const create = useMutation({
    mutationFn: (sendEmail: boolean) =>
      apiRequest<CreateResult>("POST", "/api/booking-links", {
        mode,
        guestName,
        guestEmail: guestEmail.trim() || null,
        title,
        note: note.trim() || null,
        durationMinutes: duration,
        recordCall,
        windows:
          mode === "choose"
            ? rows
                .map(rowToWindow)
                .filter((w): w is { start: Date; end: Date | null } => !!w)
                .map((w) => ({ start: w.start.toISOString(), end: w.end ? w.end.toISOString() : null }))
            : undefined,
        startsAt: mode === "fixed" ? toIso(fixedAt) : undefined,
        sendEmail,
      }),
    onSuccess: (r) => {
      setResult(r);
      qc.invalidateQueries({ queryKey: ["/api/booking-links"] });
      if (r.mode === "fixed") {
        toast({ title: "Invitation sent", description: `${fmt(r.startsAt)} on ${r.platform === "teams" ? "Teams" : "Google Meet"}.` });
      } else if (r.emailed) {
        toast({ title: "Link emailed", description: `Sent to ${guestEmail}.` });
      }
    },
    onError: (e) => toast({ title: "Couldn't create it", description: getApiErrorMessage(e), variant: "destructive" }),
  });

  const cancel = useMutation({
    mutationFn: (id: string) => apiRequest("POST", `/api/booking-links/${id}/cancel`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/booking-links"] }),
    onError: (e) => toast({ title: "Couldn't withdraw it", description: getApiErrorMessage(e), variant: "destructive" }),
  });

  async function copy(url: string) {
    await navigator.clipboard.writeText(url);
    setCopied(url);
    setTimeout(() => setCopied(null), 2000);
  }

  function reset() {
    setResult(null);
    setGuestName("");
    setGuestEmail("");
    setNote("");
    setRows([emptyRow()]);
    setFixedAt("");
  }

  if (enabled.isLoading) {
    return <div className="container mx-auto p-6"><div className="h-48 bg-muted rounded animate-pulse" /></div>;
  }
  if (!enabled.data?.enabled) {
    return (
      <div className="container mx-auto p-6">
        <Card>
          <CardHeader>
            <CardTitle>Booking links</CardTitle>
            <CardDescription>Only the account that runs legalnote.ai/talk can create booking links.</CardDescription>
          </CardHeader>
          <CardContent><Link href="/" className="text-sm underline">Back to dashboard</Link></CardContent>
        </Card>
      </div>
    );
  }

  const emailValid = /\S+@\S+\.\S+/.test(guestEmail);
  const windows = rows.map(rowToWindow);
  const badWindow = rows.some((r, i) => !!r.until && (!windows[i] || windows[i]!.end! <= windows[i]!.start));
  const offeredCount =
    mode === "choose"
      ? expandOfferedTimes(windows.filter((w): w is { start: Date; end: Date | null } => !!w), duration, new Date()).length
      : 0;
  const ready =
    guestName.trim().length >= 2 &&
    title.trim().length >= 2 &&
    (mode !== "choose" || (!badWindow && offeredCount >= 2 && offeredCount <= PERSONAL_LINK_MAX_TIMES)) &&
    (mode !== "fixed" || (!!fixedAt && emailValid));

  return (
    <div className="container mx-auto p-6 max-w-4xl space-y-6" data-testid="admin-booking-links">
      <div>
        <h1 className="text-2xl font-semibold">Booking links</h1>
        <p className="text-sm text-muted-foreground">
          Send one person a link to book a call with you, on the same page style as legalnote.ai/talk.
        </p>
      </div>

      {result ? (
        <Card>
          <CardHeader>
            <CardTitle>{result.mode === "fixed" ? "Invitation sent" : "Your link is ready"}</CardTitle>
            <CardDescription>
              {result.mode === "fixed"
                ? `${fmt(result.startsAt)} · ${result.platform === "teams" ? "Microsoft Teams" : "Google Meet"} · from your Google Calendar`
                : `Works once, until ${fmt(result.expiresAt)}.${result.emailed ? " Emailed to them." : ""}`}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {result.mode !== "fixed" && (
              <div className="flex gap-2">
                <Input readOnly value={result.url} onFocus={(e) => e.currentTarget.select()} data-testid="booking-link-url" />
                <Button onClick={() => copy(result.url)} data-testid="button-copy-booking-link">
                  {copied === result.url ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span className="ml-2">{copied === result.url ? "Copied" : "Copy"}</span>
                </Button>
              </div>
            )}
            <Button variant="outline" onClick={reset}>Create another</Button>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="pt-6 space-y-5">
            <RadioGroup value={mode} onValueChange={(v) => setMode(v as Mode)} className="grid gap-3 sm:grid-cols-3">
              {MODES.map((m) => (
                <Label
                  key={m.value}
                  htmlFor={`mode-${m.value}`}
                  className={`border rounded-lg p-3 cursor-pointer space-y-1 ${mode === m.value ? "border-primary ring-1 ring-primary" : ""}`}
                >
                  <div className="flex items-center gap-2">
                    <RadioGroupItem value={m.value} id={`mode-${m.value}`} />
                    <span className="font-medium">{m.label}</span>
                  </div>
                  <p className="text-xs text-muted-foreground font-normal">{m.hint}</p>
                </Label>
              ))}
            </RadioGroup>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="bl-name">Their name</Label>
                <Input id="bl-name" value={guestName} onChange={(e) => setGuestName(e.target.value)} maxLength={120} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="bl-email">Their email {mode === "fixed" ? "" : <span className="text-muted-foreground">(optional)</span>}</Label>
                <Input id="bl-email" type="email" value={guestEmail} onChange={(e) => setGuestEmail(e.target.value)} maxLength={255} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="bl-title">What the call is about</Label>
                <Input id="bl-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />
              </div>
              <div className="space-y-1.5">
                <Label>Length</Label>
                <div className="flex flex-wrap gap-2">
                  {DURATIONS.map((d) => (
                    <Button key={d} type="button" size="sm" variant={duration === d ? "default" : "outline"} onClick={() => setDuration(d)}>
                      {d} min
                    </Button>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="bl-note">Short note on their page <span className="text-muted-foreground">(optional)</span></Label>
              <Textarea id="bl-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={600} rows={2}
                placeholder="For example: Good to meet you at the event. Here's a time to pick up where we left off." />
            </div>

            {mode === "choose" && (
              <div className="space-y-2">
                <Label>Times to offer</Label>
                <p className="text-xs text-muted-foreground">
                  Add a single time, or set "until" to offer a window: they can start any time inside it, every{" "}
                  {PERSONAL_LINK_WINDOW_STEP_MINUTES} minutes, and anything already in your diary is hidden.
                </p>
                {rows.map((r, i) => (
                  <div key={i} className="flex flex-wrap items-center gap-2">
                    <Input
                      type="datetime-local"
                      value={r.at}
                      onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, at: e.target.value } : x)))}
                      className="w-auto min-w-[14rem]"
                      aria-label="From"
                    />
                    <span className="text-sm text-muted-foreground">until</span>
                    <Input
                      type="time"
                      value={r.until}
                      onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, until: e.target.value } : x)))}
                      className="w-auto"
                      aria-label="Until (optional)"
                    />
                    {r.until && (
                      <Button type="button" variant="ghost" size="sm" onClick={() => setRows(rows.map((x, j) => (j === i ? { ...x, until: "" } : x)))}>
                        Single time
                      </Button>
                    )}
                    {rows.length > 1 && (
                      <Button type="button" variant="ghost" size="icon" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label="Remove">
                        <X className="w-4 h-4" />
                      </Button>
                    )}
                  </div>
                ))}
                <div className="flex flex-wrap items-center gap-3">
                  {rows.length < PERSONAL_LINK_MAX_WINDOWS && (
                    <Button type="button" variant="outline" size="sm" onClick={() => setRows([...rows, emptyRow()])}>
                      <Plus className="w-4 h-4 mr-1" /> Add another
                    </Button>
                  )}
                  <span className="text-xs text-muted-foreground" data-testid="offered-count">
                    {badWindow
                      ? "An \"until\" time must be after the start."
                      : offeredCount > PERSONAL_LINK_MAX_TIMES
                        ? "Too many times for one link. Use shorter windows."
                        : offeredCount < 2
                          ? "Offer at least 2 start times."
                          : `They can choose from ${offeredCount} start times, less any already in your diary.`}
                  </span>
                </div>
              </div>
            )}

            {mode === "fixed" && (
              <div className="space-y-1.5">
                <Label htmlFor="bl-fixed">Agreed time (UK)</Label>
                <Input id="bl-fixed" type="datetime-local" value={fixedAt} onChange={(e) => setFixedAt(e.target.value)} className="max-w-xs" />
              </div>
            )}

            <div className="flex items-start justify-between gap-4 border rounded-lg p-3">
              <div>
                <p className="font-medium text-sm">LegalNote joins and takes a note</p>
                <p className="text-xs text-muted-foreground">
                  They get the consent email first, and can say no. Leave off for personal or sensitive calls.
                </p>
              </div>
              <Switch checked={recordCall} onCheckedChange={setRecordCall} aria-label="LegalNote joins and takes a note" />
            </div>

            <div className="flex flex-wrap gap-2">
              {mode === "fixed" ? (
                <Button disabled={!ready || create.isPending} onClick={() => create.mutate(false)} data-testid="button-send-invitation">
                  {create.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}Send invitation
                </Button>
              ) : (
                <>
                  <Button disabled={!ready || create.isPending} onClick={() => create.mutate(false)} data-testid="button-create-link">
                    {create.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}Create link
                  </Button>
                  <Button variant="outline" disabled={!ready || !emailValid || create.isPending} onClick={() => create.mutate(true)}>
                    Create and email it
                  </Button>
                </>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Recent links</CardTitle>
        </CardHeader>
        <CardContent>
          {links.isLoading ? (
            <div className="h-20 bg-muted rounded animate-pulse" />
          ) : !links.data?.links.length ? (
            <p className="text-sm text-muted-foreground">None yet.</p>
          ) : (
            <ul className="divide-y">
              {links.data.links.map((l) => (
                <li key={l.id} className="py-3 flex flex-wrap items-center gap-3 justify-between">
                  <div className="min-w-0">
                    <p className="font-medium text-sm truncate">{l.guestName || l.guestEmail || "Unnamed"} · {l.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {MODES.find((m) => m.value === l.mode)?.label} · {l.durationMinutes} min
                      {l.recordCall ? " · LegalNote joins" : ""} ·{" "}
                      {l.status === "booked" && l.bookedStartsAt
                        ? `Booked for ${fmt(l.bookedStartsAt)}`
                        : l.status === "waiting"
                          ? `Waiting, open until ${fmt(l.expiresAt)}`
                          : l.status === "expired"
                            ? "Expired"
                            : "Withdrawn"}
                    </p>
                  </div>
                  {l.url && (
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" onClick={() => copy(l.url!)}>
                        {copied === l.url ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => cancel.mutate(l.id)} aria-label="Withdraw link">
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
