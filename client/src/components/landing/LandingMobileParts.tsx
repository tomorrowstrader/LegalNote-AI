/* Phone-only animated parts of the home page: the screen loop, the residency map loop and the comparison.
 * Desktop never renders these (Home.tsx shows LandingMobile only below 1024px). */
import { useEffect, useRef, useState } from "react";
import { RS_LAND_PATH } from "./landingMapPath";
import { STEPS, MOMENTS, SCREENS, RS_STEPS, RS_STEP_TEXT, rsCam, COMPARE, RIVAL_NAMES, QUOTES, CONV, CONV_TURNS, CONV_W, CONV_END, convY, convSpeak } from "./landingData";

const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** True while the element is on screen (or once, with `once`). */
export function useInView<T extends Element>(once = false, margin = "0px 0px -12% 0px") {
  const ref = useRef<T>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") { setOn(true); return; }
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { setOn(true); if (once) io.disconnect(); } else if (!once) setOn(false);
    }, { rootMargin: margin });
    io.observe(el);
    return () => io.disconnect();
  }, [once, margin]);
  return [ref, on] as const;
}

/* ---------- Attendance records that evidence professional judgement ---------- */

const W = 1090, H = 681;
function zoomFor(i: number) {
  const st = STEPS[i];
  if (!st.z) return "translate(0%, 0%) scale(1)";
  const [x1, y1, x2, y2] = st.z;
  const Sc = Math.min(st.s || 2.2, 0.9 / (x2 - x1), 0.9 / (y2 - y1));
  const cx = ((x1 + x2) / 2) * W, cy = ((y1 + y2) / 2) * H;
  const tx = Math.min(0, Math.max(W - Sc * W, W / 2 - Sc * cx));
  const ty = Math.min(0, Math.max(H - Sc * H, H / 2 - Sc * cy));
  return `translate(${((tx / W) * 100).toFixed(2)}%, ${((ty / H) * 100).toFixed(2)}%) scale(${Sc.toFixed(3)})`;
}
const pct = (n: number) => (n * 100).toFixed(2) + "%";

/** The screen loop, shown in the phone hero. */
export function MomentsPlayer() {
  const [ref, seen] = useInView<HTMLDivElement>(false, "0px");
  const [i, setI] = useState(0);
  const [lastM, setLastM] = useState(0);
  const still = reduced();

  useEffect(() => {
    if (still) { setI(11); setLastM(2); return; }
    if (!seen) return;
    const t = window.setTimeout(() => setI((n) => (n + 1) % STEPS.length), STEPS[i].d);
    return () => window.clearTimeout(t);
  }, [i, seen, still]);
  useEffect(() => { const m = STEPS[i].m; if (m !== undefined) setLastM(m); else if (i === 0) setLastM(0); }, [i]);

  const st = STEPS[i];
  const r = st.r || [0.45, 0.45, 0.55, 0.55];
  return (
      <div ref={ref} className="lm-player lv-light" aria-label="LegalNote in use: consent, the meeting, the note, the reasoning check and the transcript" role="img">
        <div className="lm-player-bar" aria-hidden="true">
          <span className="lm-player-dots"><i /><i /><i /></span>
          <span className="lm-player-url">
            <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><rect x="6" y="11" width="12" height="9" rx="2" /><path d="M9 11V8a3 3 0 0 1 6 0v3" /></svg>
            legalnote.ai
          </span>
        </div>
        <div className="lm-player-screen">
          <div className="lm-player-zoom" style={{ transform: zoomFor(i) }}>
            {SCREENS.map((s, k) => (
              <img key={s.src} src={s.src} alt="" loading={k < 2 ? "eager" : "lazy"} style={{ opacity: k === st.f ? 1 : 0 }} />
            ))}
            <svg aria-hidden="true" viewBox="0 0 1090 681" preserveAspectRatio="none" className="lm-player-sel" style={{ opacity: st.sel ? 1 : 0 }}>
              <path fill="rgba(28,20,14,0.28)" fillRule="evenodd" d="M0 0H1090V681H0Z M496.9 319.5H844.5V338.5H496.9Z M271 341H375V360H271Z" />
              <path fill="none" stroke="#E6C987" strokeWidth="1" strokeLinejoin="round" d="M496.9 319.5H844.5V338.5H496.9Z M271 341H375V360H271Z" />
            </svg>
            <div aria-hidden="true" className="lm-player-ring" style={{ left: pct(r[0]), top: pct(r[1]), width: pct(r[2] - r[0]), height: pct(r[3] - r[1]), opacity: st.r ? 1 : 0 }} />
          </div>
        </div>
        <div className="lm-player-prog" aria-hidden="true">
          {MOMENTS.map((m, k) => <span key={m.a} data-on={k === lastM ? "1" : k < lastM ? "past" : "0"} />)}
        </div>
      </div>
  );
}

/** The moments under "Attendance records that evidence professional judgement": all shown, no player beside them. */
export function MomentsList() {
  const [listRef, listIn] = useInView<HTMLOListElement>(true);
  return (
    <ol ref={listRef} className="lm-moments lm-moments-still" data-in={listIn ? "1" : "0"}>
      {MOMENTS.map((m, k) => (
        <li key={m.a} className="lm-moment" style={{ transitionDelay: `${k * 110}ms` }}>
          <span className="lm-moment-rule" aria-hidden="true"><span /></span>
          <h3 className="hd">{m.a} <em className="gilt">{m.b}</em></h3>
          <p className="lm-p">{m.d}</p>
        </li>
      ))}
    </ol>
  );
}

/* ---------- Built for privileged conversations: the meeting as two voice lines ---------- */

const CONV_MS = 15000, CONV_HOLD_MS = 3500, MEET_SECS = 62;
const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** The desktop's solicitor and client voice lines, drawn left to right in a loop, with the words being said beneath. */
export function MeetingWave() {
  const [ref, seen] = useInView<HTMLDivElement>(false, "0px");
  const [hx, setHx] = useState<number>(() => (reduced() ? CONV_W : 0));
  useEffect(() => {
    if (reduced() || !seen) return;
    let raf = 0;
    const start = performance.now() - (hx / CONV_W) * CONV_MS;
    const tick = (now: number) => {
      const el = (now - start) % (CONV_MS + CONV_HOLD_MS);
      setHx(Math.min(CONV_W, (el / CONV_MS) * CONV_W));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seen]);

  let turn = -1; CONV_TURNS.forEach((t, k) => { if (hx >= t[1]) turn = k; });
  const ended = hx >= CONV_END + 20;
  const who = turn >= 0 ? CONV_TURNS[turn][0] : 0;
  const sA = ended ? 1 : convSpeak(hx, 0), cA = ended ? 1 : convSpeak(hx, 1);
  const secs = Math.min(MEET_SECS, (hx / CONV_END) * MEET_SECS);
  const q = !ended && turn >= 0 ? QUOTES[turn] : null;
  return (
    <div ref={ref} className="wg lm-conv" role="img" aria-label="A meeting drawn as two voice lines, solicitor and client, which join into one record when the meeting ends">
      <div className="lm-conv-head" aria-hidden="true">
        <span className="lm-conv-rec" data-on={ended ? "0" : "1"}><i />{ended ? "Recorded" : "Recording"}</span>
        <span className="mono lm-conv-time">{mmss(secs)}</span>
      </div>
      <div className="lm-conv-stage" aria-hidden="true">
        <span className="lm-conv-who" style={{ top: "2%", opacity: 0.5 + 0.5 * sA }}><i style={{ background: "#9C6B43" }} />Solicitor</span>
        <span className="lm-conv-who" style={{ top: "50%", opacity: 0.5 + 0.5 * cA }}><i style={{ background: "#4E3E32" }} />Client</span>
        <svg viewBox="0 40 880 250" preserveAspectRatio="none">
          <defs><clipPath id="lmConvClip"><rect x="0" y="0" width={hx} height="340" /></clipPath></defs>
          <g clipPath="url(#lmConvClip)">
            <path d={CONV.b} fill="none" stroke="#4E3E32" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" opacity="0.85" />
            <path d={CONV.a} fill="none" stroke="#9C6B43" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            <path d={CONV.g} fill="none" stroke="#B08A45" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" className="lm-conv-gold" />
          </g>
        </svg>
        {hx > 4 && hx < CONV_W - 2 ? (
          <span className="lm-conv-head-dot" style={{ left: pct(hx / CONV_W), top: pct((convY(hx, hx >= CONV_END ? 0 : who) - 40) / 250) }} />
        ) : null}
      </div>
      <div className="lm-conv-quote" aria-live="off">
        {q ? (
          <div key={turn} className="lm-conv-q">
            <span className="mono">{q.t}</span>
            <span className="lm-conv-said">{q.q}</span>
          </div>
        ) : ended ? (
          <div key="end" className="lm-conv-q">
            <span className="mono">01:02 · MEETING ENDS</span>
            <span className="lm-conv-end">One record of what was said, ready to review.</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* ---------- Your firm answers for client data: the map, as a steady loop ---------- */

const MAP_PINS = [
  { n: "FRANKFURT", x: 594, y: 387.9, lf: true, held: "Joins · audio only", del: "Copy deleted" },
  { n: "AMSTERDAM", x: 476.3, y: 271, lf: false, held: "Audio · 7 days", del: "Audio deleted, day 7" },
  { n: "DUBLIN", x: 128.9, y: 220.3, lf: true, held: "Transcription", del: "Copy deleted" },
  { n: "LONDON", x: 319.7, y: 315.5, lf: false, held: "Transcript and note", del: "", con: "Consent, sealed" },
];
const MAP_ARCS: [number, number][][] = [
  [[594, 387.9], [507, 357.8], [476.3, 271]],
  [[476.3, 271], [311, 188.3], [128.9, 220.3]],
  [[128.9, 220.3], [208.2, 300.1], [319.7, 315.5]],
];
const STEP_MS = 3400, END_HOLD_MS = 3200;
const bez = (a: [number, number][], t: number) => { const m = 1 - t; return [m * m * a[0][0] + 2 * m * t * a[1][0] + t * t * a[2][0], m * m * a[0][1] + 2 * m * t * a[1][1] + t * t * a[2][1]]; };

export function ResidencyMapLoop() {
  const [ref, seen] = useInView<HTMLDivElement>(false, "0px");
  const [u, setU] = useState<number | null>(null);
  useEffect(() => {
    if (reduced() || !seen) return;
    let raf = 0, start = performance.now() - (u ?? 0) * STEP_MS;
    const total = 8 * STEP_MS + END_HOLD_MS;
    const tick = (now: number) => {
      const el = (now - start) % total;
      setU(Math.min(7.999, el / STEP_MS));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seen]);

  const cam = rsCam(u);
  // A phone frame is half the desktop map's width: zoom in less so the coast stays in view.
  const soft = 1 + (cam.cz - 1) * 0.6;
  cam.cx = Math.min(660 - 330 / soft, Math.max(330 / soft, cam.cx)); cam.cy = Math.min(570 - 285 / soft, Math.max(285 / soft, cam.cy)); cam.cz = soft;
  const s = u === null ? 7 : Math.min(7, Math.floor(u));
  const pins = RS_STEPS[s].p;
  const vw = 660 / cam.cz, vh = 570 / cam.cz;
  const txt = s < 7 ? RS_STEP_TEXT[s] : null;
  return (
    <div ref={ref} className="wg lm-map lm-map-live" data-sum={s === 7 ? "1" : "0"} role="img" aria-label="Map: LegalNote joining from Frankfurt, audio in Amsterdam, transcription in Dublin, transcript and notes kept in London, notes written within the UK and EU">
      <svg viewBox={`${(cam.cx - vw / 2).toFixed(2)} ${(cam.cy - vh / 2).toFixed(2)} ${vw.toFixed(2)} ${vh.toFixed(2)}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
          <linearGradient id="lmLand" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stopColor="#F1E6D3" /><stop offset="1" stopColor="#E7D6BA" /></linearGradient>
          <linearGradient id="lmArc" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#9C6B43" /><stop offset="0.5" stopColor="#E6C987" /><stop offset="1" stopColor="#B08A45" /></linearGradient>
        </defs>
        <path d={RS_LAND_PATH} fill="url(#lmLand)" stroke="rgba(176,138,69,0.45)" strokeWidth={0.8 / cam.cz} className="lm-land" />
        {MAP_ARCS.map((a, k) => {
          const kk = cam["rk" + k];
          const d = `M${a[0][0]} ${a[0][1]} Q${a[1][0]} ${a[1][1]} ${a[2][0]} ${a[2][1]}`;
          const dot = cam["rdo" + k] > 0 ? bez(a, kk) : null;
          return (
            <g key={k}>
              <path d={d} fill="none" stroke="url(#lmArc)" strokeWidth={2.6 / cam.cz} strokeLinecap="round" pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - kk} />
              {dot ? <circle cx={dot[0]} cy={dot[1]} r={5 / cam.cz} fill="#E6C987" stroke="#2E221B" strokeWidth={1.4 / cam.cz} opacity={cam["rdo" + k]} /> : null}
            </g>
          );
        })}
      </svg>
      <div className="lm-map-pins" aria-hidden="true">
        {MAP_PINS.map((p, k) => (
          <div key={p.n} className={"rpin" + (p.lf ? " lf" : "")} data-s={pins[k]}
            style={{ left: pct(0.5 + ((p.x - cam.cx) * cam.cz) / 660), top: pct(0.5 + ((p.y - cam.cy) * cam.cz) / 570) }}>
            <span className="rp-ring" /><span className="rp-core" />
            <span className="rp-lab">{p.n}</span>
            <span className="rp-tag rp-held">{p.held}</span>
            <span className="rp-tag rp-del">{p.del}</span>
            {p.con ? <span className="rp-tag rp-con">{p.con}</span> : null}
          </div>
        ))}
      </div>
      <div className="lm-map-cap mono" aria-hidden="true">
        {txt ? <><b>{String(s + 1).padStart(2, "0")} · {txt.city}</b><span>{txt.t}</span></> : <><b>Kept · London</b><span>Deleted · Frankfurt, Dublin, Amsterdam after 7 days</span></>}
      </div>
    </div>
  );
}

/* ---------- How LegalNote compares ---------- */

const RIVAL_LOGO: Partial<Record<"a" | "b" | "c" | "d" | "e", string>> = {
  a: "/assets/landing/otter.svg", b: "/assets/landing/fireflies.svg", c: "/assets/landing/fathom.svg", d: "/assets/landing/granola.svg",
};
const RIVALS = ["e", "a", "b", "c", "d"] as const;
type RK = (typeof RIVALS)[number];
const RivalName = ({ k }: { k: RK }) =>
  RIVAL_LOGO[k] ? <img src={RIVAL_LOGO[k]} alt={RIVAL_NAMES[k]} className="lm-cmp-logo" />
    : <span className="lm-cmp-name">{RIVAL_NAMES[k]}<span className="lm-cmp-sub">Now with Claude</span></span>;
const partly = (k: RK) => COMPARE.filter((r) => r[k][0] === "p").length;

export function CompareMobile() {
  const [boardRef, boardIn] = useInView<HTMLDivElement>(true);
  const [idx, setIdx] = useState(0);
  const railRef = useRef<HTMLDivElement>(null);
  const onScroll = () => {
    const el = railRef.current; if (!el) return;
    const w = el.firstElementChild ? (el.firstElementChild as HTMLElement).offsetWidth + 12 : el.clientWidth;
    setIdx(Math.max(0, Math.min(COMPARE.length - 1, Math.round(el.scrollLeft / w))));
  };
  const go = (n: number) => {
    const el = railRef.current; const card = el?.children[n] as HTMLElement | undefined;
    if (el && card) el.scrollTo({ left: card.offsetLeft - el.offsetLeft - 24, behavior: reduced() ? "auto" : "smooth" });
  };
  return (
    <>
      <div ref={boardRef} className="wg lm-board" data-in={boardIn ? "1" : "0"}>
        <div className="lm-board-head">
          <span className="cap">What a regulated firm needs</span>
          <span className="mono">{COMPARE.length} checks</span>
        </div>
        <div className="lm-board-row lm-board-ln">
          <span className="lm-board-who">LegalNote</span>
          <span className="lm-pips">{COMPARE.map((r, j) => <i key={r.f} data-k="y" style={{ transitionDelay: `${j * 90}ms` }} />)}</span>
          <span className="lm-board-score">All {COMPARE.length}</span>
        </div>
        {RIVALS.map((k, ri) => (
          <div className="lm-board-row" key={k}>
            <span className="lm-board-who"><RivalName k={k} /></span>
            <span className="lm-pips">{COMPARE.map((r, j) => <i key={r.f} data-k={r[k][0]} style={{ transitionDelay: `${(ri + 1) * 120 + j * 70}ms` }} />)}</span>
            <span className="lm-board-score">{partly(k) ? `${partly(k)} partly` : "None"}</span>
          </div>
        ))}
      </div>

      <div className="lm-cards-head">
        <span className="cap">Check by check</span>
        <span className="mono">{idx + 1} / {COMPARE.length} · swipe</span>
      </div>
      <div ref={railRef} className="lm-cards" onScroll={onScroll} tabIndex={0} role="region" aria-label="Each check in turn, scrolls sideways">
        {COMPARE.map((r, j) => (
          <article key={r.f} className="wg lm-card" aria-label={`${j + 1} of ${COMPARE.length}: ${r.f}`}>
            <span className="mono lm-card-n">{String(j + 1).padStart(2, "0")}</span>
            <h3 className="hd">{r.f}</h3>
            <div className="lm-card-ln">
              <span className="lm-card-tick" aria-hidden="true">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#2E221B" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
              </span>
              <span><b>LegalNote</b> · {r.l}</span>
            </div>
            <ul className="lm-card-rivals">
              {RIVALS.map((k) => (
                <li key={k}>
                  <span className="lm-card-who"><RivalName k={k} /></span>
                  <span className="lm-card-v">
                    <span className="lm-dot" data-k={r[k][0]} aria-label={r[k][0] === "p" ? "Partly, or on some plans" : "Not found"} />
                    <span>{r[k][1] || (r[k][0] === "p" ? "Partly" : "Not found")}</span>
                  </span>
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
      <div className="lm-cards-dots" role="tablist" aria-label="Choose a check">
        {COMPARE.map((r, j) => <button key={r.f} type="button" role="tab" aria-selected={j === idx} aria-label={r.f} data-on={j === idx ? "1" : "0"} onClick={() => go(j)} />)}
      </div>
    </>
  );
}
