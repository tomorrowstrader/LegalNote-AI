import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation, useParams } from "wouter";
import { ArrowRight, ArrowDown } from "lucide-react";
import "./talk.css";
import { DayTimePicker, HostCard, JAZZ_EMAIL, TalkFooter, TalkHeader, groupByDay, longWhen } from "./talkParts";

/** A personal booking link: one person, one link, booked in the /talk style. */

type LinkData =
  | {
      status: "unavailable";
      reason: "not_found" | "expired" | "booked" | "calendar";
      title?: string;
      note?: string | null;
      durationMinutes?: number;
      guestName?: string | null;
    }
  | {
      status: "open";
      mode: "open" | "choose";
      title: string;
      note: string | null;
      durationMinutes: number;
      timeZone: string;
      guestName: string | null;
      guestEmail: string | null;
      recordCall: boolean;
      slots: string[];
    };

const UNAVAILABLE: Record<string, { heading: string; body: string }> = {
  not_found: { heading: "This link isn't valid.", body: "Please check you used the whole link, or email me and I'll send another." },
  expired: { heading: "This link has expired.", body: "Booking links stay open for two weeks. Email me and I'll send a new one." },
  booked: { heading: "This link has already been used.", body: "If you've booked, the invitation is in your inbox. To change the time, reply to it." },
  calendar: {
    heading: "My diary is offline for a moment.",
    body: "Times couldn't be loaded just now, so nothing is shown rather than offering a time that might clash. Try again in a few minutes, or email me and I'll send you a time directly.",
  },
};

export default function CallLinkPage() {
  const { token } = useParams<{ token: string }>();
  const [, setLocation] = useLocation();

  const { data, isLoading, refetch } = useQuery<LinkData>({
    queryKey: ["/api/public/call", token],
    queryFn: async () => {
      const res = await fetch(`/api/public/call/${encodeURIComponent(token ?? "")}`, { credentials: "omit" });
      if (!res.ok) throw new Error("link");
      return res.json();
    },
    staleTime: 30_000,
    retry: 1,
  });

  const open = data?.status === "open" ? data : null;

  useEffect(() => {
    document.title = open ? `${open.title} | Book a call with Jazz` : "Book a call with Jazz | LegalNote";
  }, [open]);

  const days = useMemo(() => (open ? groupByDay(open.slots) : []), [open]);
  const [day, setDay] = useState<string | null>(null);
  const [slot, setSlot] = useState<string | null>(null);
  const [form, setForm] = useState({ name: "", email: "", website: "" });
  const [prefilled, setPrefilled] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!day && days.length) setDay(days[0].key);
  }, [days, day]);

  useEffect(() => {
    if (open && !prefilled) {
      setForm((f) => ({ ...f, name: open.guestName ?? "", email: open.guestEmail ?? "" }));
      setPrefilled(true);
    }
  }, [open, prefilled]);

  const canSubmit = !!slot && form.name.trim().length >= 2 && /\S+@\S+\.\S+/.test(form.email) && !submitting;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!slot || !canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/public/call/${encodeURIComponent(token ?? "")}`, {
        method: "POST",
        credentials: "omit",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ startsAt: slot, name: form.name, email: form.email, website: form.website }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body?.message || "Something went wrong. Please try again.");
        if (res.status === 409) {
          setSlot(null);
          refetch();
        }
        if (res.status === 410) refetch();
        return;
      }
      const via = body?.platform === "meet" ? "meet" : "teams";
      const mins = open?.durationMinutes ?? 20;
      setLocation(
        `/booked?at=${encodeURIComponent(body.startsAt)}&via=${via}&kind=link&mins=${mins}&rec=${body.recordCall ? 1 : 0}`,
      );
    } catch {
      setError("We couldn't reach LegalNote. Please check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const unavailable = data?.status === "unavailable" ? UNAVAILABLE[data.reason] : null;
  // A paused link still shows what the call is about.
  const shown = open ?? (data?.status === "unavailable" && data.title ? data : null);
  const firstName = shown?.guestName?.trim().split(/\s+/)[0];

  return (
    <div className="lnb">
      <TalkHeader showroom={false} />

      <main>
        <section className="lnb-in lnb-hero">
          <div className="lnb-hero-copy">
            <span className="lnb-cap">{firstName ? `For ${firstName}` : "A call with Jazz"}</span>
            <h1 className="lnb-disp lnb-h1">{shown?.title ?? "Book a call with Jazz."}</h1>
            {shown?.durationMinutes && (
              <span className="lnb-cursorline">
                {shown.durationMinutes} minutes · video call · UK time
              </span>
            )}
            {shown?.note && <p className="lnb-p">{shown.note}</p>}
            {open && (
              <a className="lnb-cta" href="#book">
                Choose a time
                <span className="lnb-orb" aria-hidden><ArrowDown size={18} strokeWidth={2} /></span>
              </a>
            )}
          </div>
          <HostCard>
            <p className="lnb-sm">Founder of LegalNote, the attendance-note platform for UK solicitors.</p>
          </HostCard>
        </section>

        <div className="lnb-in"><div className="lnb-rule" aria-hidden><span /><i /><span /></div></div>

        <section id="book" className="lnb-in" style={{ display: "flex", flexDirection: "column", gap: 24, scrollMarginTop: 24, paddingBlock: "clamp(32px,5vw,56px)" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <span className="lnb-cap">Book the call</span>
            <h2 className="lnb-disp lnb-h2">
              {open?.mode === "choose" ? "Pick one of these times." : "Pick a time that suits you."}
            </h2>
            <p className="lnb-sm">Times are in UK time.</p>
          </div>

          {isLoading ? (
            <div className="lnb-wg" style={{ padding: 26, display: "grid", gap: 10 }}>
              <div className="lnb-skel" /><div className="lnb-skel" /><div className="lnb-skel" />
            </div>
          ) : !open || days.length === 0 ? (
            <div className="lnb-wg lnb-paused">
              <div className="lnb-paused-copy">
                <span className="lnb-cap">{data?.status === "unavailable" && data.reason === "calendar" ? "Back shortly" : "Can't book this link"}</span>
                <h3 className="lnb-disp lnb-h2">
                  {unavailable?.heading ?? (open ? "None of these times are free any more." : "This link isn't working.")}
                </h3>
                <p className="lnb-p">{unavailable?.body ?? "Email me and I'll find another time."}</p>
              </div>
              <div className="lnb-paused-actions">
                <a className="lnb-cta" href={`mailto:${JAZZ_EMAIL}?subject=${encodeURIComponent(shown?.title ?? "Booking a call")}`}>
                  Email Jazz
                  <span className="lnb-orb" aria-hidden><ArrowRight size={18} strokeWidth={2} /></span>
                </a>
                {data?.status === "unavailable" && data.reason === "calendar" && (
                  <button type="button" className="lnb-cta cream" onClick={() => refetch()}>
                    Try again
                    <span className="lnb-orb" aria-hidden><ArrowRight size={18} strokeWidth={2} /></span>
                  </button>
                )}
                <span className="lnb-sm">{JAZZ_EMAIL}</span>
              </div>
            </div>
          ) : (
            <div className="lnb-wg lnb-book">
              <DayTimePicker
                days={days}
                day={day}
                slot={slot}
                onDay={(key) => {
                  setDay(key);
                  setSlot(null);
                }}
                onSlot={setSlot}
              />

              <form className="lnb-times lnb-form" onSubmit={submit} noValidate>
                <span className="lnb-cap">3 · Your details</span>
                <div className="lnb-chosen" aria-live="polite">
                  {slot ? longWhen(slot) : "Choose a day and time first."}
                </div>
                <div className="lnb-row">
                  <div className="lnb-field">
                    <label htmlFor="call-name">Your name</label>
                    <input id="call-name" className="lnb-input" autoComplete="name" value={form.name} maxLength={120}
                      onChange={(e) => setForm({ ...form, name: e.target.value })} required />
                  </div>
                  <div className="lnb-field">
                    <label htmlFor="call-email">Email</label>
                    <input id="call-email" type="email" className="lnb-input" autoComplete="email" value={form.email} maxLength={255}
                      onChange={(e) => setForm({ ...form, email: e.target.value })} required />
                  </div>
                </div>
                <div className="lnb-hp" aria-hidden>
                  <label htmlFor="call-website">Website</label>
                  <input id="call-website" tabIndex={-1} autoComplete="off" value={form.website}
                    onChange={(e) => setForm({ ...form, website: e.target.value })} />
                </div>
                {error && <p className="lnb-error" role="alert">{error}</p>}
                <button type="submit" className="lnb-cta" disabled={!canSubmit}>
                  {submitting ? "Booking…" : "Book the call"}
                  <span className="lnb-orb" aria-hidden><ArrowRight size={18} strokeWidth={2} /></span>
                </button>
                {open.recordCall && (
                  <p className="lnb-sm" style={{ fontSize: 13 }}>
                    LegalNote will ask to join and take a note of the call, so you'll get our consent email. Saying no is
                    fine and the call still goes ahead.
                  </p>
                )}
                <p className="lnb-sm" style={{ fontSize: 13 }}>
                  We'll use your details to arrange the call, and keep them for up to 24 months after it. See our{" "}
                  <a href="/privacy" style={{ textDecoration: "underline" }} target="_blank" rel="noopener noreferrer">privacy policy</a>.
                </p>
              </form>
            </div>
          )}
        </section>
      </main>

      <TalkFooter />
    </div>
  );
}
