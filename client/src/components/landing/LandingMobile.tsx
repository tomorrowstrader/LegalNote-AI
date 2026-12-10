/* The home page below 1024px wide. Same words and look as the desktop canvas, stacked for a phone,
 * with the screen loop, residency map and comparison redrawn for a phone in LandingMobileParts. */
import { useEffect, useState } from "react";
import { QUOTES, PRICE_FEATURES, RS_STEP_TEXT } from "./landingData";
import { MomentsPlayer, ResidencyMapLoop, CompareMobile } from "./LandingMobileParts";

const Arrow = () => (
  <span className="orb">
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#2E221B" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  </span>
);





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
        <MomentsPlayer />
      </section>

      <section className="lm-sec" id="m-security">
        <span className="cap">For COLPs and data protection leads</span>
        <h2 className="hd lm-h2">Your firm answers for client data. <em className="gilt">So here is exactly where it goes.</em></h2>
        <p className="lm-p">Where client data is held is one of the first questions a careful firm asks of new tech, and every DPA asks it too. So we answer it first: follow one client meeting city by city, see where it is processed, by whom, for how long, and when it is deleted.</p>
        <ResidencyMapLoop />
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
        <a href="/sub-processors" className="mono lm-sub">See our full sub-processor list →</a>
      </section>

      <section className="lm-sec" id="m-features">
        <span className="cap">The difference</span>
        <h2 className="hd lm-h2">How LegalNote <em className="gilt">compares.</em></h2>
        <CompareMobile />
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
