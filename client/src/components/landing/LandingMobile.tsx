/* The home page below 1024px wide. Same words and look as the desktop canvas, stacked for a phone,
 * with the scroll sequences shown at rest (the residency map at bird's-eye view). */
import { useEffect, useState } from "react";
import { RS_LAND_PATH } from "./landingMapPath";
import { MOMENTS, SCREENS, QUOTES, PRICE_FEATURES, RS_STEP_TEXT, COMPARE, RIVAL_NAMES } from "./landingData";

const Arrow = () => (
  <span className="orb">
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#2E221B" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  </span>
);

const RIVAL_LOGO: Partial<Record<"a" | "b" | "c" | "d" | "e", string>> = {
  a: "/assets/landing/otter.svg", b: "/assets/landing/fireflies.svg", c: "/assets/landing/fathom.svg", d: "/assets/landing/granola.svg",
};

/* Which screenshot goes with each moment card, as on the desktop loop. */
const MOMENT_SCREEN = [0, 5, 7, 8];

const PINS: { n: string; x: number; y: number; t: string }[] = [
  { n: "Frankfurt", x: 594, y: 387.9, t: "Joins · audio only" },
  { n: "Amsterdam", x: 476.3, y: 271, t: "Audio · 7 days" },
  { n: "Dublin", x: 128.9, y: 220.3, t: "Transcription" },
  { n: "London", x: 319.7, y: 315.5, t: "Transcript and note" },
];
const ARCS = ["M594.0 387.9 Q507.0 357.8 476.3 271.0", "M476.3 271.0 Q311.0 188.3 128.9 220.3", "M128.9 220.3 Q208.2 300.1 319.7 315.5"];

const RIVALS = ["e", "a", "b", "c", "d"] as const;

/* Floating "Get started": shows once the hero has gone, hides while pricing or the closing panel is on screen. */
function useFloat() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const fn = () => {
      const vh = window.innerHeight;
      const hero = document.querySelector(".lm-hero .lm-ctas");
      const past = hero ? hero.getBoundingClientRect().bottom < 0 : false;
      const pr = document.getElementById("m-pricing");
      const prOn = pr ? pr.getBoundingClientRect().top < vh : false;
      setOn(past && !prOn);
    };
    fn();
    window.addEventListener("scroll", fn, { passive: true });
    window.addEventListener("resize", fn);
    return () => { window.removeEventListener("scroll", fn); window.removeEventListener("resize", fn); };
  }, []);
  return on;
}

export function LandingMobile({ v }: { v: { startHref: string; dark: boolean; toggleDark: () => void } }) {
  const float = useFloat();
  return (
    <div className="lm">
      <a href={v.startHref} data-nav="start" className="cta sm lm-float" data-on={float ? "1" : "0"} aria-hidden={float ? undefined : "true"} tabIndex={float ? 0 : -1}>Get started<Arrow /></a>
      <header className="lm-nav wg">
        <img src="/assets/landing/logo.png" alt="LegalNote" className="lm-logo" />
        <div className="lm-nav-r">
          <a href="/login" className="lm-login">Log in</a>
          <button type="button" className="lv-moon lm-moon" aria-label="Dark mode" aria-pressed={v.dark ? "true" : "false"} onClick={v.toggleDark}>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#6B5444" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
            </svg>
          </button>
        </div>
      </header>
      <nav className="lm-links" aria-label="Sections">
        <a href="#for-solicitors" data-nav="solicitors" className="lv-navpill">For Solicitors</a>
        <a href="#for-colps" data-nav="colps" className="lv-navpill">For COLPs</a>
        <a href="#how" data-nav="how">How It Works</a>
        <a href="#pricing" data-nav="pricing">Pricing</a>
        <a href="#security" data-nav="security">Security</a>
      </nav>

      <section className="lm-hero">
        <span className="cap">For SRA-regulated firms</span>
        <h1 className="disp">Meeting to Matter, <em className="gilt">Contemporaneously.</em></h1>
        <p className="lm-lead">For fee earners in back-to-back client appointments. LegalNote has the attendance note ready to adopt in between, and flags any advice recorded without its reason.</p>
        <div className="lm-ctas">
          <a href={v.startHref} data-nav="start" className="cta">Get started<Arrow /></a>
          <a href="#how" data-nav="how" className="lm-ghost">See how it works</a>
        </div>
        <figure className="lm-shot lv-light">
          <img src="/assets/landing/screen-note-gap.jpg" alt="Attendance note with one reasoning gap flagged" loading="eager" />
        </figure>
      </section>

      <section className="lm-sec">
        <h2 className="disp lm-h2">Built for <em className="gilt">privileged conversations.</em></h2>
        <p className="lm-p">In the room or on Teams, Zoom and Google Meet. Consent comes first, and your client is told what it means: what the recording is for, and that it is deleted within 7 days. Their answer is sealed to the file.</p>
        <span className="cap lm-cap-sm">Works with the tools you already use</span>
        <div className="lm-tools">
          <span className="lm-tool lm-tool-txt">Microsoft 365</span>
          <img src="/assets/landing/google-workspace.svg" alt="Google Workspace" className="lm-tool" />
          <img src="/assets/landing/clio.png" alt="Clio" className="lm-tool" />
        </div>
        <ol className="lm-quotes">
          {QUOTES.map((q) => (
            <li key={q.t}><span className="mono">{q.t}</span><span>{q.q}</span></li>
          ))}
          <li className="lm-quote-end"><span className="mono">01:02 · MEETING ENDS</span><span>One record of what was said, ready to review.</span></li>
        </ol>
      </section>

      <section className="lm-sec" id="m-how">
        <h2 className="hd lm-h2">Attendance records that evidence <em className="gilt">professional judgement.</em></h2>
        <div className="lm-moments">
          {MOMENTS.map((m, i) => (
            <article key={m.a} className="lm-moment">
              <figure className="lm-shot lv-light"><img src={SCREENS[MOMENT_SCREEN[i]].src} alt={SCREENS[MOMENT_SCREEN[i]].alt} loading="lazy" /></figure>
              <h3 className="hd">{m.a} <em className="gilt">{m.b}</em></h3>
              <p className="lm-p">{m.d}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="lm-sec" id="m-security">
        <span className="cap">For COLPs and data protection leads</span>
        <h2 className="hd lm-h2">Your firm answers for client data. <em className="gilt">So here is exactly where it goes.</em></h2>
        <p className="lm-p">Where client data is held is one of the first questions a careful firm asks of new tech, and every DPA asks it too. So we answer it first: follow one client meeting city by city, see where it is processed, by whom, for how long, and when it is deleted.</p>
        <div className="wg lm-map" role="img" aria-label="Map: LegalNote joining from Frankfurt, audio in Amsterdam, transcription in Dublin, transcript and notes kept in London, notes written within the UK and EU">
          <svg viewBox="40 120 620 340" aria-hidden="true">
            <defs>
              <linearGradient id="lmLand" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stopColor="#F1E6D3" /><stop offset="1" stopColor="#E7D6BA" /></linearGradient>
              <linearGradient id="lmArc" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#9C6B43" /><stop offset="0.5" stopColor="#E6C987" /><stop offset="1" stopColor="#B08A45" /></linearGradient>
            </defs>
            <path d={RS_LAND_PATH} fill="url(#lmLand)" stroke="rgba(176,138,69,0.45)" strokeWidth="0.8" className="lm-land" />
            {ARCS.map((d) => <path key={d} d={d} fill="none" stroke="url(#lmArc)" strokeWidth="2.4" strokeLinecap="round" />)}
            {PINS.map((p) => (
              <g key={p.n}>
                <circle cx={p.x} cy={p.y} r="9" fill="rgba(230,201,135,0.35)" />
                <circle cx={p.x} cy={p.y} r="4.5" fill="#2E221B" stroke="#E6C987" strokeWidth="1.5" />
                <text x={p.x} y={p.y - 15} textAnchor="middle" className="lm-pin">{p.n.toUpperCase()}</text>
              </g>
            ))}
          </svg>
        </div>
        <ol className="lm-res">
          {RS_STEP_TEXT.map((s, i) => (
            <li key={i}>
              <span className="rs-node">{i + 1}</span>
              <div>
                <span className="rs-num">{s.city}</span>
                <span className="rs-t">{s.t}</span>
                <p>{s.d}</p>
                <span className="rs-chip" data-k={s.chip}>{s.chipT}</span>
              </div>
            </li>
          ))}
        </ol>
        <a href="/sub-processors" className="mono lm-sub">Each provider has a US parent: see our sub-processor list →</a>
      </section>

      <section className="lm-sec" id="m-features">
        <span className="cap">The difference</span>
        <h2 className="hd lm-h2">How LegalNote <em className="gilt">compares.</em></h2>
        <div className="lm-cmp-wrap" tabIndex={0} role="region" aria-label="Comparison table, scrolls sideways">
          <table className="lm-cmp">
            <thead>
              <tr>
                <th scope="col">What a regulated firm needs</th>
                <th scope="col" className="lm-cmp-ln">LegalNote</th>
                {RIVALS.map((k) => <th scope="col" key={k}>{RIVAL_LOGO[k] ? <img src={RIVAL_LOGO[k]} alt={RIVAL_NAMES[k]} className="lm-cmp-logo" /> : k === "e" ? <span className="lm-cmp-name">{RIVAL_NAMES[k]}<span className="lm-cmp-sub">Now with Claude</span></span> : RIVAL_NAMES[k]}</th>)}
              </tr>
            </thead>
            <tbody>
              {COMPARE.map((r) => (
                <tr key={r.f}>
                  <th scope="row">{r.f}</th>
                  <td className="lm-cmp-ln">{r.l}</td>
                  {RIVALS.map((k) => (
                    <td key={k}>
                      <span className="lm-dot" data-k={r[k][0]} aria-label={r[k][0] === "p" ? "Partly, or on some plans" : "Not found"} />
                      {r[k][1] ? <span className="lm-cmp-note">{r[k][1]}</span> : null}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="lm-small">
          <span className="lm-dot" data-k="p" aria-hidden="true" /> Partly, or on some plans &nbsp; <span className="lm-dot" data-k="n" aria-hidden="true" /> Not found
        </p>
        <p className="lm-small">From public vendor documents, checked November 2026. “Not found” means not seen in those documents. *Transcription and note generation; see our privacy policy for sign-in, billing and messaging.</p>
      </section>

      <section className="lm-sec" id="m-pricing">
        <span className="cap">Pricing</span>
        <h2 className="hd lm-h2">One price, <em className="gilt">every fee earner.</em></h2>
        <div className="wg lm-price">
          <span className="cap">Every firm · one price</span>
          <div className="lm-amount"><span className="hd">£149</span><span>per fee earner<br />per month</span></div>
          <p className="lm-p">The same price for every firm, whatever its size. Add colleagues whenever you are ready.</p>
          <div className="lm-ctas">
            <a href={v.startHref} data-nav="start" className="cta">Get started<Arrow /></a>
            <a href="/talk" className="cta cream">Book a demo<Arrow /></a>
          </div>
          <span className="cap lm-cap-sm">Every seat includes</span>
          <ul className="lm-feat">{PRICE_FEATURES.map((f) => <li key={f}>{f}</li>)}</ul>
        </div>
        <p className="lm-small">Not right for your firm? Cancel in your first month for a full refund.</p>
      </section>

      <section className="lm-sec">
        <div className="lv-close lm-close">
          <h2 className="hd lm-h2">Every meeting, <em className="gilt">on the file.</em></h2>
          <p className="lm-p">Contemporaneous attendance notes in legal register, ready for you to review and adopt.</p>
          <div className="lm-ctas">
            <a href={v.startHref} data-nav="start" className="cta">Get started<Arrow /></a>
            <a href="/talk" className="cta cream">Book a demo<Arrow /></a>
          </div>
        </div>
      </section>

      <footer className="lm-foot lv-light">
        <div className="lm-foot-brand">
          <span className="glassb dk" aria-hidden="true" style={{ width: "44px", height: "44px", flex: "none" }}>
            <span className="foilicon" style={{ position: "relative", width: "20px", height: "20px" }} />
            <span className="coinsheen" />
          </span>
          <div role="img" aria-label="LegalNote" className="foilword" style={{ width: "160px", height: "39px" }} />
        </div>
        <p>Contemporaneous attendance records for UK solicitors.</p>
        <div className="lm-foot-cols">
          <div><span className="cap">Product</span><a href="#how" data-nav="how">How it works</a><a href="#pricing" data-nav="pricing">Pricing</a></div>
          <div><span className="cap">Trust</span><a href="/security">Security</a><a href="/dpa">DPA</a><a href="/privacy">Privacy</a></div>
          <div><span className="cap">Company</span><a href="/talk">Contact</a><a href="/terms">Terms</a></div>
        </div>
        <div className="lm-foot-legal">
          <span>LegalNote records and structures what was said. It does not provide legal advice.</span>
          <span>Stored and processed in UK and EU data centres · © 2026 LegalNote</span>
        </div>
      </footer>
    </div>
  );
}
