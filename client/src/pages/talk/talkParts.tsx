import Logo from "@/components/Logo";

/** Shared pieces of the /talk booking page and personal booking links (/call/:token). */

export const TZ = "Europe/London";
export const JAZZ_EMAIL = "jazz.dennis@legalnote.ai";
export const SUPPORT_EMAIL = "support@legalnote.ai";

export const dayKey = (iso: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
export const dayName = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "short" }).format(new Date(iso));
export const dayDate = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, day: "numeric", month: "short" }).format(new Date(iso));
export const timeOf = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
export const longWhen = (iso: string) =>
  `${new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" }).format(new Date(iso))} at ${timeOf(iso)} UK time`;

/** Group ISO start times by UK day, in order. */
export function groupByDay(slots: string[]): Array<{ key: string; slots: string[] }> {
  const map = new Map<string, string[]>();
  for (const s of slots) {
    const k = dayKey(s);
    map.set(k, [...(map.get(k) ?? []), s]);
  }
  return Array.from(map.entries()).map(([key, list]) => ({ key, slots: list }));
}

export function TalkHeader({ showroom = true }: { showroom?: boolean }) {
  return (
    <header className="lnb-in lnb-nav">
      <a href="/" aria-label="LegalNote home">
        <Logo variant="wordmark" size="md" tone="light" />
      </a>
      {showroom && <a className="lnb-navlink" href="/demo/family">See the showroom</a>}
    </header>
  );
}

/** Jazz's bio, the same on /talk and every booking link. */
export const HOST_BIO =
  "I've spent my career in technology inside law firms and regulated institutions, including Clifford Chance, " +
  "Charles Russell Speechlys, Coutts and Lloyd's of London. I'm not a solicitor, so I'll ask how your process works " +
  "rather than tell you how to run it.";

export function HostCard({ children }: { children?: React.ReactNode }) {
  return (
    <aside className="lnb-wg lnb-host">
      <img src="/images/jazz-dennis-portrait.jpg" alt="Jazz Dennis" width={936} height={1030} />
      <div className="lnb-host-name">
        <h2 className="lnb-disp lnb-h3">Jazz Dennis</h2>
        <span className="lnb-cap">Founder, LegalNote</span>
      </div>
      <p className="lnb-sm">{HOST_BIO}</p>
      {children}
    </aside>
  );
}

export function TalkFooter() {
  return (
    <footer className="lnb-foot">
      <div className="lnb-in">
        <span>LegalNote Technologies Ltd, 71-75 Shelton Street, London WC2H 9JQ</span>
        <span>
          <a href="/privacy" target="_blank" rel="noopener noreferrer">Privacy</a> ·{" "}
          <a href="/security" target="_blank" rel="noopener noreferrer">Security</a> ·{" "}
          <a href={`mailto:${SUPPORT_EMAIL}`} target="_blank" rel="noopener noreferrer">{SUPPORT_EMAIL}</a>
        </span>
      </div>
    </footer>
  );
}

/** Steps 1 and 2: choose a day, then a time. */
export function DayTimePicker(props: {
  days: Array<{ key: string; slots: string[] }>;
  day: string | null;
  slot: string | null;
  onDay: (key: string) => void;
  onSlot: (iso: string) => void;
}) {
  const daySlots = props.days.find((d) => d.key === props.day)?.slots ?? [];
  return (
    <div className="lnb-days">
      <span className="lnb-cap">1 · Day</span>
      <div className="lnb-daylist" role="group" aria-label="Choose a day">
        {props.days.map((d) => (
          <button
            key={d.key}
            type="button"
            className="lnb-pill lnb-day"
            aria-pressed={props.day === d.key}
            onClick={() => props.onDay(d.key)}
          >
            {dayName(d.slots[0])}
            <small>{dayDate(d.slots[0])}</small>
          </button>
        ))}
      </div>
      <span className="lnb-cap" style={{ marginTop: 8 }}>2 · Time</span>
      <div className="lnb-timelist" role="group" aria-label="Choose a time">
        {daySlots.map((s) => (
          <button key={s} type="button" className="lnb-pill" aria-pressed={props.slot === s} onClick={() => props.onSlot(s)}>
            <span className="lnb-mono" style={{ fontSize: 14 }}>{timeOf(s)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
