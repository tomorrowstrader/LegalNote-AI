import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Loader2, Pencil, Plus, Trash2, X } from "lucide-react";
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
  PERSONAL_LINK_MAX_EXTRA_GUESTS,
  PERSONAL_LINK_MAX_TIMES,
  PERSONAL_LINK_MAX_WINDOWS,
  PERSONAL_LINK_MIN_NOTICE_MINUTES,
  PERSONAL_LINK_WINDOW_STEP_MINUTES,
  expandOfferedTimes,
} from "@shared/personalBookingLinks";

/** Personal booking links: send one person a /talk-style link in a few clicks. */

type Mode = "open" | "choose" | "fixed";
type LinkSummary = {
  id: string;
  mode: Mode;
  title: string;
  note: string | null;
  guestName: string | null;
  guestEmail: string | null;
  extraGuests: Array<{ name: string; email: string }>;
  windows: Array<{ start: string; end: string | null }>;
  durationMinutes: number;
  recordCall: boolean;
  status: "waiting" | "booked" | "expired" | "cancelled";
  bookedStartsAt: string | null;
  expiresAt: string;
  createdAt: string;
  url: string | null;
  email: { status: "none" | "scheduled" | "sent" | "failed"; at: string | null };
};
type CreateResult =
  | { mode: "open" | "choose"; url: string; token: string; emailed: boolean; emailScheduledFor: string | null; expiresAt: string }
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

/** ISO → datetime-local / time input values, in this machine's time (UK). */
const pad = (n: number) => String(n).padStart(2, "0");
const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const toLocalTime = (iso: string) => {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

type PersonRow = { name: string; email: string };

const looksLikeEmail = (v: string) => /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(v.trim());
/** "a@x.com, b@y.com; c@z.com" → each address, in order. */
const splitEmails = (v: string) => v.split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);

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
  const [people, setPeople] = useState<PersonRow[]>([]);
  const [editing, setEditing] = useState<LinkSummary | null>(null);
  const [fixedAt, setFixedAt] = useState("");
  /** Send the email later, at sendAt (datetime-local). */
  const [sendLater, setSendLater] = useState(false);
  const [sendAt, setSendAt] = useState("");
  const [result, setResult] = useState<CreateResult | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const enabled = useQuery<{ enabled: boolean }>({ queryKey: ["/api/booking-links/enabled"] });
  const links = useQuery<{ links: LinkSummary[] }>({
    queryKey: ["/api/booking-links"],
    enabled: !!enabled.data?.enabled,
  });

  const linkFields = () => ({
    guestName,
    guestEmail: guestEmail.trim() || null,
    title,
    note: note.trim() || null,
    durationMinutes: duration,
    recordCall,
    extraGuests: people
      .filter((p) => p.email.trim())
      .map((p) => ({ name: p.name.trim() || null, email: p.email.trim() })),
    windows:
      mode === "choose"
        ? rows
            .map(rowToWindow)
            .filter((w): w is { start: Date; end: Date | null } => !!w)
            .map((w) => ({ start: w.start.toISOString(), end: w.end ? w.end.toISOString() : null }))
        : undefined,
  });

  const create = useMutation({
    mutationFn: (sendEmail: boolean) =>
      apiRequest<CreateResult>("POST", "/api/booking-links", {
        ...linkFields(),
        mode,
        startsAt: mode === "fixed" ? toIso(fixedAt) : undefined,
        sendEmail,
        emailSendAt: sendEmail && sendLater ? toIso(sendAt) : null,
      }),
    onSuccess: (r) => {
      setResult(r);
      qc.invalidateQueries({ queryKey: ["/api/booking-links"] });
      if (r.mode === "fixed") {
        toast({ title: "Invitation sent", description: `${fmt(r.startsAt)} on ${r.platform === "teams" ? "Teams" : "Google Meet"}.` });
      } else if (r.emailScheduledFor) {
        toast({ title: "Email scheduled", description: `It goes to ${guestEmail} on ${fmt(r.emailScheduledFor)}.` });
      } else if (r.emailed) {
        toast({ title: "Link emailed", description: `Sent to ${guestEmail}.` });
      }
    },
    onError: (e) => toast({ title: "Couldn't create it", description: getApiErrorMessage(e), variant: "destructive" }),
  });

  const save = useMutation({
    mutationFn: () =>
      apiRequest<{ expiresAt: string }>("PATCH", `/api/booking-links/${editing!.id}`, {
        ...linkFields(),
        // Only a link whose email is still waiting can have its schedule changed.
        ...(editing!.email.status === "scheduled" ? { emailSendAt: sendLater && sendAt ? toIso(sendAt) : null } : {}),
      }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["/api/booking-links"] });
      toast({ title: "Link updated", description: `Same link, now open until ${fmt(r.expiresAt)}.` });
      reset();
    },
    onError: (e) => toast({ title: "Couldn't save it", description: getApiErrorMessage(e), variant: "destructive" }),
  });

  /**
   * Several addresses typed or pasted into one email box: keep the first there
   * and give each of the others its own row.
   */
  function splitInto(value: string, keep: (first: string) => void, at: number) {
    const emails = splitEmails(value);
    if (emails.length < 2) return;
    keep(emails[0]);
    setPeople((prev) => {
      const known = new Set([guestEmail, ...prev.map((p) => p.email)].map((e) => e.trim().toLowerCase()));
      const added = emails.slice(1).filter((e) => !known.has(e.toLowerCase())).map((email) => ({ name: "", email }));
      return [...prev.slice(0, at), ...added, ...prev.slice(at)].slice(0, PERSONAL_LINK_MAX_EXTRA_GUESTS);
    });
  }

  function startEdit(l: LinkSummary) {
    setResult(null);
    setEditing(l);
    setMode(l.mode);
    setGuestName(l.guestName ?? "");
    setGuestEmail(l.guestEmail ?? "");
    setTitle(l.title);
    setNote(l.note ?? "");
    setDuration(l.durationMinutes);
    setRecordCall(l.recordCall);
    setSendLater(l.email.status === "scheduled");
    setSendAt(l.email.status === "scheduled" && l.email.at ? toLocalInput(l.email.at) : "");
    setPeople(l.extraGuests.map((g) => ({ name: g.name === g.email ? "" : g.name, email: g.email })));
    setRows(
      l.windows.length
        ? l.windows.map((w) => ({ at: toLocalInput(w.start), until: w.end ? toLocalTime(w.end) : "" }))
        : [emptyRow()],
    );
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // Opened from the dashboard's Edit button (?edit=<id>): open that link in the editor once.
  const openedFromUrl = useRef(false);
  useEffect(() => {
    if (openedFromUrl.current || !links.data) return;
    const id = new URLSearchParams(window.location.search).get("edit");
    if (!id) return;
    openedFromUrl.current = true;
    const target = links.data.links.find((l) => l.id === id && l.status === "waiting" && l.mode !== "fixed");
    if (target) startEdit(target);
    else toast({ title: "Can't edit that link", description: "It has been booked, withdrawn or has expired." });
    window.history.replaceState(null, "", window.location.pathname);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [links.data]);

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
    setPeople([]);
    setEditing(null);
    setFixedAt("");
    setSendLater(false);
    setSendAt("");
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

  const emailValid = looksLikeEmail(guestEmail);
  const emailBad = guestEmail.trim() !== "" && !emailValid;
  const windows = rows.map(rowToWindow);
  const badWindow = rows.some((r, i) => !!r.until && (!windows[i] || windows[i]!.end! <= windows[i]!.start));
  const offeredCount =
    mode === "choose"
      ? expandOfferedTimes(windows.filter((w): w is { start: Date; end: Date | null } => !!w), duration, new Date()).length
      : 0;
  const peopleValid = people.every((p) => !p.email.trim() || looksLikeEmail(p.email));
  const sendLaterValid = !!sendAt && new Date(sendAt).getTime() > Date.now();
  const ready =
    (!editing || editing.email.status !== "scheduled" || !sendLater || (sendLaterValid && emailValid)) &&
    peopleValid &&
    !emailBad &&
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
                : `Works once, until ${fmt(result.expiresAt)}.${
                    result.emailScheduledFor
                      ? ` The email goes to them on ${fmt(result.emailScheduledFor)}.`
                      : result.emailed
                        ? " Emailed to them."
                        : ""
                  }`}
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
            {editing && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted px-3 py-2 text-sm">
                <span>
                  Editing the link for <strong>{editing.guestName || editing.guestEmail || "Unnamed"}</strong>. The link stays the same.
                </span>
                <Button type="button" variant="ghost" size="sm" onClick={reset}>Stop editing</Button>
              </div>
            )}
            <RadioGroup value={mode} onValueChange={(v) => setMode(v as Mode)} className="grid gap-3 sm:grid-cols-3">
              {MODES.filter((m) => !editing || m.value === editing.mode).map((m) => (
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

            <div className="space-y-2">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="bl-name">Their name</Label>
                  <Input id="bl-name" value={guestName} onChange={(e) => setGuestName(e.target.value)} maxLength={120} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bl-email">Their email {mode === "fixed" ? "" : <span className="text-muted-foreground">(optional)</span>}</Label>
                  <Input
                    id="bl-email"
                    type="text"
                    inputMode="email"
                    autoComplete="off"
                    value={guestEmail}
                    onChange={(e) => setGuestEmail(e.target.value)}
                    onBlur={(e) => splitInto(e.target.value, setGuestEmail, 0)}
                    maxLength={1000}
                    aria-invalid={emailBad}
                  />
                </div>
              </div>
              {people.map((p, i) => (
                <div key={i} className="grid gap-2 sm:gap-4 sm:grid-cols-2">
                  <Input
                    placeholder="Their name"
                    value={p.name}
                    onChange={(e) => setPeople(people.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
                    maxLength={120}
                    aria-label={`Person ${i + 2} name`}
                  />
                  <div className="flex gap-2">
                    <Input
                      type="text"
                      inputMode="email"
                      autoComplete="off"
                      placeholder="Their email"
                      value={p.email}
                      onChange={(e) => setPeople(people.map((x, j) => (j === i ? { ...x, email: e.target.value } : x)))}
                      onBlur={(e) =>
                        splitInto(e.target.value, (first) => setPeople((prev) => prev.map((x, j) => (j === i ? { ...x, email: first } : x))), i + 1)
                      }
                      maxLength={1000}
                      aria-label={`Person ${i + 2} email`}
                      aria-invalid={!!p.email.trim() && !looksLikeEmail(p.email)}
                    />
                    <Button type="button" variant="ghost" size="icon" onClick={() => setPeople(people.filter((_, j) => j !== i))} aria-label="Remove person">
                      <X className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              ))}
              <div className="flex flex-wrap items-center gap-3">
                {people.length < PERSONAL_LINK_MAX_EXTRA_GUESTS && (
                  <Button type="button" variant="outline" size="sm" onClick={() => setPeople([...people, { name: "", email: "" }])} data-testid="button-add-person">
                    <Plus className="w-4 h-4 mr-1" /> Add another person
                  </Button>
                )}
                {people.length > 0 && !emailBad && peopleValid && (
                  <span className="text-xs text-muted-foreground">
                    {mode === "fixed"
                      ? "Everyone gets the calendar invitation."
                      : "The link goes to the first person. Once a time is booked, everyone gets the calendar invitation."}
                  </span>
                )}
                {(emailBad || !peopleValid) && (
                  <span className="text-xs text-destructive">One email address per box. Use Add another person for the others.</span>
                )}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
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
                  {PERSONAL_LINK_WINDOW_STEP_MINUTES} minutes. Anything already in your diary is hidden, and so is any time
                  less than {PERSONAL_LINK_MIN_NOTICE_MINUTES / 60} hour away.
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
                {recordCall && people.some((p) => p.email.trim()) && (
                  <p className="text-xs text-muted-foreground mt-1">
                    The consent email goes to {guestName.trim() || "the main person"} only. Everyone else is asked when LegalNote joins.
                  </p>
                )}
              </div>
              <Switch checked={recordCall} onCheckedChange={setRecordCall} aria-label="LegalNote joins and takes a note" />
            </div>

            {mode !== "fixed" && (!editing || editing.email.status === "scheduled") && (
              <div className="space-y-2 border rounded-lg p-3">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="font-medium text-sm">Send the email later</p>
                    <p className="text-xs text-muted-foreground">
                      {editing
                        ? "The email hasn't gone yet. Change when it goes, or turn this off so it isn't sent."
                        : "Choose when the email goes. Until then, nothing is sent and you can still edit or withdraw it."}
                    </p>
                  </div>
                  <Switch checked={sendLater} onCheckedChange={setSendLater} aria-label="Send the email later" />
                </div>
                {sendLater && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Label htmlFor="bl-send-at" className="text-sm font-normal">Send on (UK)</Label>
                    <Input
                      id="bl-send-at"
                      type="datetime-local"
                      value={sendAt}
                      onChange={(e) => setSendAt(e.target.value)}
                      className="w-auto min-w-[14rem]"
                    />
                    {sendAt && new Date(sendAt).getTime() <= Date.now() && (
                      <span className="text-xs text-destructive">Choose a time in the future.</span>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {editing ? (
                <>
                  <Button disabled={!ready || save.isPending} onClick={() => save.mutate()} data-testid="button-save-link">
                    {save.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}Save changes
                  </Button>
                  <Button variant="outline" onClick={reset}>Cancel</Button>
                </>
              ) : mode === "fixed" ? (
                <Button disabled={!ready || create.isPending} onClick={() => create.mutate(false)} data-testid="button-send-invitation">
                  {create.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}Send invitation
                </Button>
              ) : (
                <>
                  <Button disabled={!ready || create.isPending} onClick={() => create.mutate(false)} data-testid="button-create-link">
                    {create.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}Create link
                  </Button>
                  <Button
                    variant={sendLater ? "default" : "outline"}
                    disabled={!ready || !emailValid || create.isPending || (sendLater && !sendLaterValid)}
                    onClick={() => create.mutate(true)}
                    data-testid="button-email-link"
                  >
                    {sendLater ? "Create and schedule email" : "Create and email it"}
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
                    <p className="font-medium text-sm truncate">
                      {l.guestName || l.guestEmail || "Unnamed"}
                      {l.extraGuests.length ? ` + ${l.extraGuests.length} more` : ""} · {l.title}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {MODES.find((m) => m.value === l.mode)?.label} · {l.durationMinutes} min
                      {l.recordCall ? " · LegalNote joins" : ""} ·{" "}
                      {l.status === "booked" && l.bookedStartsAt
                        ? `Booked for ${fmt(l.bookedStartsAt)}`
                        : l.status === "waiting"
                          ? `${
                              l.email.status === "scheduled" && l.email.at
                                ? `Email goes ${fmt(l.email.at)}, `
                                : l.email.status === "failed"
                                  ? "Email didn't send, "
                                  : l.email.status === "sent"
                                    ? "Emailed, "
                                    : ""
                            }waiting, open until ${fmt(l.expiresAt)}`
                          : l.status === "expired"
                            ? "Expired"
                            : "Withdrawn"}
                    </p>
                  </div>
                  {l.url && (
                    <div className="flex gap-2">
                      <Button size="sm" variant="ghost" onClick={() => startEdit(l)} aria-label="Edit link" data-testid={`button-edit-link-${l.id}`}>
                        <Pencil className="w-4 h-4" />
                      </Button>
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
