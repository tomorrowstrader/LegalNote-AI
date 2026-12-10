/* Generated from the MainV2 board on the Claude Design canvas, then hand-edited. */
import { Fragment, type CSSProperties } from "react";
import { RS_LAND_PATH } from "./landingMapPath";

/* eslint-disable @typescript-eslint/no-explicit-any */
export function LandingCanvas({ v }: { v: Record<string, any> }) {
  return (
    <div id="pg" style={{ width: "1440px", height: "calc(7580px + var(--rsx) + var(--cmx))", boxSizing: "border-box", position: "relative", overflow: "clip", zoom: v.pz, background: "linear-gradient(180deg,#FBF8F3 0%,#F4ECE1 30%,#FBF8F3 55%,#F1E8DC 100%)", fontFamily: "'Inter Tight',system-ui,sans-serif", color: "var(--lv-2E221B,#2E221B)" }}>
      <div aria-hidden="true" style={{ position: "absolute", inset: "0", filter: "blur(100px)" }}>
        <div style={{ position: "absolute", width: "760px", height: "760px", right: "-200px", top: "-220px", borderRadius: "50%", background: "rgba(236,204,146,0.7)" }}>
        </div>
        <div style={{ position: "absolute", width: "620px", height: "620px", left: "-240px", top: "520px", borderRadius: "50%", background: "rgba(234,196,178,0.55)" }}>
        </div>
        <div style={{ position: "absolute", width: "700px", height: "600px", right: "-220px", top: "1900px", borderRadius: "50%", background: "rgba(222,190,140,0.5)" }}>
        </div>
        <div style={{ position: "absolute", width: "640px", height: "600px", left: "-200px", top: "calc(4850px + var(--rsx))", borderRadius: "50%", background: "rgba(236,204,146,0.5)" }}>
        </div>
        <div style={{ position: "absolute", width: "700px", height: "640px", right: "-220px", top: "calc(6550px + var(--rsx) + var(--cmx))", borderRadius: "50%", background: "rgba(234,196,178,0.5)" }}>
        </div>
        <div style={{ position: "absolute", width: "760px", height: "620px", left: "240px", top: "calc(6150px + var(--rsx) + var(--cmx))", borderRadius: "50%", background: "rgba(236,204,146,0.55)" }}>
        </div>
      </div>
      <div aria-hidden="true" style={{ position: "absolute", inset: "0", pointerEvents: "none", opacity: "0.06", mixBlendMode: "multiply", backgroundImage: "url(data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIyNDAiIGhlaWdodD0iMjQwIj48ZmlsdGVyIGlkPSJuIj48ZmVUdXJidWxlbmNlIHR5cGU9ImZyYWN0YWxOb2lzZSIgYmFzZUZyZXF1ZW5jeT0iMC45IiBudW1PY3RhdmVzPSIyIiBzdGl0Y2hUaWxlcz0ic3RpdGNoIi8+PGZlQ29sb3JNYXRyaXggdmFsdWVzPSIwIDAgMCAwIDAuMzIgIDAgMCAwIDAgMC4yMiAgMCAwIDAgMCAwLjEyICAwIDAgMCAwLjg1IDAiLz48L2ZpbHRlcj48cmVjdCB3aWR0aD0iMTAwJSIgaGVpZ2h0PSIxMDAlIiBmaWx0ZXI9InVybCgjbikiLz48L3N2Zz4=)", backgroundSize: "240px 240px" }}>
      </div>
      <div style={{ position: "sticky", top: v.fbTop, height: "0", zIndex: "49", pointerEvents: "none" }}>
        <a href={v.startHref} data-nav="start" className="cta sm" aria-hidden={v.fbHidden} tabIndex={v.fbTab} style={{ position: "absolute", right: "44px", top: "0", pointerEvents: v.fbPe, opacity: v.fbO, transform: `translateY(${v.fbY})`, transition: "opacity .45s ease,transform .45s cubic-bezier(.2,.8,.2,1)" }}>Get started<span style={{ fontWeight: "500", opacity: ".78", marginLeft: "-6px" }}>· £149 per fee earner</span><span className="orb">
  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#2E221B" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
</span></a>
      </div>
      <div style={{ position: "sticky", top: "0", height: "0", zIndex: "50" }}>
        <nav className="wg" style={{ position: "absolute", left: v.navX, right: v.navX, top: v.navTop, height: v.navH, borderRadius: v.navR, padding: v.navPad, display: "flex", alignItems: "center", justifyContent: "space-between", boxSizing: "border-box", transition: "left 0.55s cubic-bezier(0.4,0,0.2,1),right 0.55s cubic-bezier(0.4,0,0.2,1),top 0.55s cubic-bezier(0.4,0,0.2,1),height 0.55s cubic-bezier(0.4,0,0.2,1),border-radius 0.55s cubic-bezier(0.4,0,0.2,1),padding 0.55s cubic-bezier(0.4,0,0.2,1)" }}>
          <div aria-hidden="true" className="lv-navfill" style={{ position: "absolute", inset: "0", background: "rgba(251,248,243,0.88)", opacity: v.navFill, transition: "opacity 0.4s ease", pointerEvents: "none" }}>
          </div>
          <div aria-hidden="true" style={{ position: "absolute", left: "0", right: "0", bottom: "0", height: "1px", background: "rgba(176,138,69,0.4)", opacity: v.navFill, transition: "opacity 0.4s ease", pointerEvents: "none" }}>
          </div>
          <div className="gloss">
          </div>
          <img src="/assets/landing/logo.png" alt="LegalNote" style={{ position: "relative", height: "28px", width: "auto", mixBlendMode: "multiply", opacity: "0.9" }} />
          <div style={{ position: "relative", display: "flex", gap: "28px", alignItems: "center", fontSize: "14px", letterSpacing: "0.03em" }}>
            <a href="#for-solicitors" data-nav="solicitors" className="lv-navpill">For Solicitors</a>
            <a href="#for-colps" data-nav="colps" className="lv-navpill">For COLPs</a>
            <a href="#how" data-nav="how">How It Works</a>
            <a href="#pricing" data-nav="pricing">Pricing</a>
            <a href="#security" data-nav="security">Security</a>
          </div>
          <div style={{ position: "relative", display: "flex", gap: "6px", alignItems: "center" }}>
            <a href="/login" style={{ padding: "12px 16px", fontSize: "14px" }}>Log in</a>
            <button type="button" className="lv-moon" aria-label="Dark mode" aria-pressed={v.dark ? "true" : "false"} onClick={v.toggleDark} style={{ width: "44px", height: "44px", borderRadius: "50%", border: "1px solid rgba(176,138,69,0.4)", background: "rgba(255,253,248,0.7)", boxShadow: "inset 0 1px 0 #FFFFFF", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#6B5444" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
              </svg>
            </button>
            <a href={v.startHref} data-nav="start" className="cta sm">Get started<span className="orb">
  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#2E221B" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
</span></a>
          </div>
        </nav>
      </div>
      <div id="morph" style={{ position: "relative", height: "4630px" }}>
        <div className="mo-in" style={{ position: "sticky", top: "0", height: "1230px" }}>
          <section style={{ position: "relative", height: "1000px" }}>
            <div aria-hidden="true" style={{ position: "absolute", inset: "0", filter: "blur(90px)" }}>
              <div style={{ position: "absolute", width: "720px", height: "720px", right: "-160px", top: "-260px", borderRadius: "50%", background: "rgba(255,236,196,0.9)" }}>
              </div>
              <div style={{ position: "absolute", width: "560px", height: "520px", left: "-200px", top: "120px", borderRadius: "50%", background: "rgba(236,204,184,0.6)" }}>
              </div>
              <div style={{ position: "absolute", width: "520px", height: "420px", left: "620px", top: "640px", borderRadius: "50%", background: "rgba(222,190,140,0.5)" }}>
              </div>
            </div>
            <div aria-hidden="true" style={{ position: "absolute", inset: "0", filter: "blur(4px)" }}>
              <div style={{ position: "absolute", width: "56px", height: "56px", left: "1250px", top: "110px", borderRadius: "50%", background: "radial-gradient(circle,rgba(255,252,240,1),rgba(255,252,240,0) 70%)" }}>
              </div>
              <div style={{ position: "absolute", width: "26px", height: "26px", left: "1365px", top: "250px", borderRadius: "50%", background: "radial-gradient(circle,rgba(255,248,225,1),rgba(255,248,225,0) 70%)" }}>
              </div>
              <div style={{ position: "absolute", width: "80px", height: "80px", left: "850px", top: "70px", borderRadius: "50%", background: "radial-gradient(circle,rgba(255,240,205,0.8),rgba(255,240,205,0) 70%)" }}>
              </div>
              <div style={{ position: "absolute", width: "36px", height: "36px", left: "700px", top: "880px", borderRadius: "50%", background: "radial-gradient(circle,rgba(255,236,200,0.9),rgba(255,236,200,0) 70%)" }}>
              </div>
            </div>
            <svg aria-hidden="true" width="1440" height="960" style={{ position: "absolute", inset: "0", opacity: "0.08", mixBlendMode: "multiply" }}>
              <filter id="g3h">
                <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" stitchTiles="stitch" />
                <feColorMatrix values="0 0 0 0 0.3  0 0 0 0 0.2  0 0 0 0 0.1  0 0 0 0.9 0" />
              </filter>
              <rect width="100%" height="100%" filter="url(#g3h)" />
            </svg>
            <div aria-hidden="true" className="ln-polish" style={{ position: "absolute", left: "0", right: "0", top: "0", height: "1230px", pointerEvents: "none", overflow: "hidden" }}>
              <div style={{ position: "absolute", inset: "0", background: "linear-gradient(180deg,rgba(255,253,247,0.55) 0%,rgba(255,253,247,0) 26%)" }}>
              </div>
              <div style={{ position: "absolute", width: "640px", height: "520px", left: "150px", top: "230px", borderRadius: "50%", background: "radial-gradient(closest-side,rgba(214,168,124,0.30),rgba(214,168,124,0))", opacity: "var(--mo-cvo,0)" }}>
              </div>
              <div style={{ position: "absolute", width: "640px", height: "600px", left: "840px", top: "170px", borderRadius: "50%", background: "radial-gradient(closest-side,rgba(238,203,140,0.42),rgba(238,203,140,0))", opacity: "var(--mo-cvo,0)" }}>
              </div>
              <div className="ln-sweep">
              </div>
              <div style={{ position: "absolute", inset: "0", background: "radial-gradient(ellipse 80% 72% at 50% 44%,rgba(120,78,44,0) 58%,rgba(120,78,44,0.12) 100%)" }}>
              </div>
              <div style={{ position: "absolute", left: "0", right: "0", top: "0", height: "1px", background: "linear-gradient(90deg,rgba(255,255,255,0),rgba(255,255,255,0.9),rgba(255,255,255,0))" }}>
              </div>
            </div>
            <div className="mo-h" style={{ position: "absolute", left: "76px", top: "170px", width: "620px", zIndex: "3", display: "flex", flexDirection: "column", gap: "20px" }}>
              <div style={{ display: "flex", gap: "14px", alignItems: "center" }}>
                <span className="cap">Attendance notes</span>
                <span style={{ width: "7px", height: "7px", transform: "rotate(45deg)", background: "#B08A45" }}>
                </span>
                <span className="cap">For SRA-regulated firms</span>
              </div>
              <h1 className="disp" style={{ margin: "0", fontSize: "70px", lineHeight: "1.04", color: "var(--lv-2E221B,#2E221B)" }}>Meeting to Matter,<br /><em className="gilt">Contemporaneously.</em></h1>
            </div>
            <div className="mo-b" style={{ position: "absolute", left: "76px", top: "440px", width: "600px", zIndex: "3", display: "flex", flexDirection: "column", gap: "26px" }}>
              <p className="mono" style={{ margin: "0", fontSize: "13px", color: "var(--lv-7A5032,#7A5032)", letterSpacing: "0.04em" }}>❧ Document with confidence<span style={{ display: "inline-block", width: "2px", height: "15px", background: "#7A5032", marginLeft: "4px", verticalAlign: "-2px" }}>
</span></p>
              <p style={{ margin: "0", fontSize: "20px", lineHeight: "1.58", color: "var(--lv-2A1F18,#2A1F18)", fontWeight: "400", letterSpacing: "-0.004em" }}>For fee earners in back-to-back client appointments. LegalNote has the attendance note ready to adopt in between, and flags any advice recorded without its reason.</p>
              <div style={{ display: "flex", gap: "12px", alignItems: "center" }}>
                <a href={v.startHref} data-nav="start" className="cta">Get started<span className="orb">
  <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#2E221B" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
</span></a>
                <a href="#how" data-nav="how" className="sh" style={{ marginLeft: "18px" }}>See how it works</a>
              </div>
            </div>
          </section>
          <div id="flyer" className="lv-light" aria-hidden="true" style={{ position: "absolute", left: "0", top: "0", width: "1090px", height: "733px", borderRadius: "12px", overflow: "hidden", background: "#FAF8F4", zIndex: "6", pointerEvents: "none", transformOrigin: "50% 40%", transform: "translate(calc(665.5px + var(--mo-wx,0px)),calc(100.7px + var(--mo-wy,0px))) perspective(3000px) rotateX(4deg) rotateY(var(--mo-wry,-7deg)) rotateZ(0.4deg) scale(var(--mo-ws,0.9))", opacity: "var(--mo-wo,1)", willChange: "transform,opacity", boxShadow: "0 0 0 0.5px rgba(0,0,0,0.28),inset 0 0.5px 0 rgba(255,255,255,0.9),0 12px 24px -8px rgba(0,0,0,0.18),0 40px 70px -20px rgba(40,28,18,0.35),0 90px 120px -50px rgba(40,28,18,0.4)" }}>
            <div style={{ height: "52px", display: "flex", alignItems: "center", gap: "14px", padding: "0 16px", background: "linear-gradient(180deg,#F7F6F4,#EFEDEA)", borderBottom: "0.5px solid rgba(0,0,0,0.16)", fontFamily: "-apple-system,'SF Pro Text','Helvetica Neue',sans-serif" }}>
              <span style={{ display: "flex", gap: "8px" }}>
                <span style={{ width: "12px", height: "12px", borderRadius: "50%", background: "#FF5F57", boxShadow: "inset 0 0 0 0.5px rgba(0,0,0,0.18)" }}>
                </span>
                <span style={{ width: "12px", height: "12px", borderRadius: "50%", background: "#FEBC2E", boxShadow: "inset 0 0 0 0.5px rgba(0,0,0,0.18)" }}>
                </span>
                <span style={{ width: "12px", height: "12px", borderRadius: "50%", background: "#28C840", boxShadow: "inset 0 0 0 0.5px rgba(0,0,0,0.18)" }}>
                </span>
              </span>
              <span style={{ marginLeft: "10px", display: "flex", gap: "14px" }}>
                <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#6E6E73" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="4" width="18" height="16" rx="3" />
                  <path d="M9 4v16" />
                </svg>
                <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#6E6E73" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M15 6l-6 6 6 6" />
                </svg>
                <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#B5B5B9" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9 6l6 6-6 6" />
                </svg>
              </span>
              <div style={{ flex: "1", display: "flex", justifyContent: "center" }}>
                <div style={{ width: "420px", height: "30px", borderRadius: "8px", background: "rgba(0,0,0,0.055)", display: "flex", alignItems: "center", justifyContent: "center", gap: "6px", fontSize: "12.5px", color: "#1D1D1F" }}><svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#6E6E73" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
  <rect x="6" y="11" width="12" height="9" rx="2" />
  <path d="M9 11V8a3 3 0 0 1 6 0v3" />
</svg>legalnote.ai</div>
              </div>
              <span style={{ display: "flex", gap: "16px" }}>
                <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#6E6E73" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 3v12M8 7l4-4 4 4" />
                  <path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
                </svg>
                <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#6E6E73" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 5v14M5 12h14" />
                </svg>
                <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#6E6E73" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="4" y="4" width="7" height="7" rx="1.5" />
                  <rect x="13" y="4" width="7" height="7" rx="1.5" />
                  <rect x="4" y="13" width="7" height="7" rx="1.5" />
                  <rect x="13" y="13" width="7" height="7" rx="1.5" />
                </svg>
              </span>
            </div>
            <img src="/assets/landing/screen-note-gap.jpg" alt="" style={{ display: "block", width: "1090px", height: "681px", objectFit: "cover", objectPosition: "top" }} />
            <div style={{ position: "absolute", left: "166px", right: "0", top: "446px", bottom: "0", background: "#F7F6F3", fontFamily: "'Inter Tight',Arial,sans-serif", color: "#1F1F1F" }}>
              <div style={{ position: "absolute", left: "24px", right: "24px", top: "10px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                  <span style={{ fontFamily: "'Gilda Display',Georgia,serif", fontSize: "19px", color: "#111" }}>Attendance Note</span>
                  <span style={{ fontSize: "9.5px", padding: "3px 7px", border: "1px solid #E2DED6", borderRadius: "5px", background: "#fff" }}>Initial Consultation</span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <span style={{ fontSize: "9.5px", padding: "3px 7px", border: "1px solid #E2DED6", borderRadius: "5px", background: "#fff" }}>Version 1</span>
                  <span style={{ display: "flex", alignItems: "center", gap: "5px", fontSize: "9.5px", padding: "3px 8px", border: "1px solid #F0C98B", borderRadius: "5px", background: "#FFF6E6", color: "#B4610E" }}><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#B4610E" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
  <path d="M12 3l10 18H2z" />
  <path d="M12 10v5M12 18v.5" />
</svg>1 reasoning gap</span>
                </div>
              </div>
              <div style={{ position: "absolute", left: "110px", right: "110px", top: "46px", bottom: "-20px", background: "#fff", boxShadow: "0 1px 3px rgba(0,0,0,0.08)", padding: "22px 46px 0", boxSizing: "border-box", fontSize: "10.5px", lineHeight: "1.55" }}>
                <p style={{ margin: "0 0 9px", fontWeight: "700", color: "#111", textAlign: "center", marginBottom: "12px" }}>ATTENDANCE NOTE</p>
                <p style={{ margin: "0 0 9px" }}><span style={{ fontWeight: "700", color: "#111" }}>Date:</span> 17 September 2026 · <span style={{ fontWeight: "700", color: "#111" }}>Duration:</span> 55 minutes</p>
                <p style={{ margin: "0 0 9px", fontWeight: "700", color: "#111", marginTop: "12px" }}>MATTERS DISCUSSED</p>
                <p style={{ margin: "0 0 9px", fontWeight: "700", color: "#111" }}>1. Proposed shared care arrangement</p>
                <p style={{ margin: "0 0 9px", fontWeight: "700", color: "#111" }}>Advice given:</p>
                <p style={{ margin: "0 0 9px" }}>I advised the client that the court’s paramount consideration is the welfare of the children, and that the proposed week-on week-off arrangement would be assessed against their established school routine.</p>
                <p style={{ margin: "0 0 9px", fontWeight: "700", color: "#111" }}>Reasoning behind advice and decisions:</p>
                <div style={{ margin: "0 0 9px", padding: "7px 9px", borderLeft: "2px solid #E59B3A", background: "#FFF6E6", borderRadius: "0 5px 5px 0", display: "flex", gap: "8px", alignItems: "flex-start" }}>
                  <span style={{ flex: "none", fontSize: "9px", fontWeight: "600", color: "#B4610E", padding: "1px 6px", border: "1px solid #F0C98B", borderRadius: "4px", background: "#fff" }}>Reasoning gap</span>
                  <span style={{ color: "#7A5A2E" }}>The note records the advice to decline mediation at this stage, but not the reason given for it.</span>
                </div>
                <p style={{ margin: "0 0 9px", fontWeight: "700", color: "#111" }}>Client’s instructions and response:</p>
                <p style={{ margin: "0 0 9px" }}>The client instructed me to respond to the proposal in writing and to set out the children’s current routine.</p>
              </div>
            </div>
          </div>
          <div className="mo-cv" role="img" aria-label="A solicitor and client in conversation, drawn as two lines that become one record" style={{ position: "absolute", left: "0", right: "0", top: "0", height: "800px", zIndex: "5", pointerEvents: "none", opacity: "var(--mo-cvo,0)", transform: "translateY(var(--mo-cvy,0px))", willChange: "transform,opacity" }}>
            <div style={{ position: "absolute", left: "0", right: "0", top: "76px", display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: "11px" }}>
              <div className="foilicon" aria-hidden="true" style={{ width: "46px", height: "46px" }}>
              </div>
              <h2 className="disp" style={{ margin: "0", fontSize: "42px", lineHeight: "1.1", color: "var(--lv-2E221B,#2E221B)", fontWeight: "400" }}>Built for <em className="gilt">privileged conversations.</em></h2>
              <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: "18px", fontFamily: "'Inter Tight',sans-serif", marginTop: "2px" }}>
                <span className="cap">Works with the tools you already use</span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: "7px" }}>
                  <svg aria-hidden="true" width="15" height="15" viewBox="0 0 23 23">
                    <path fill="#F25022" d="M1 1h10v10H1z" /><path fill="#7FBA00" d="M12 1h10v10H12z" />
                    <path fill="#00A4EF" d="M1 12h10v10H1z" /><path fill="#FFB900" d="M12 12h10v10H12z" />
                  </svg>
                  <span style={{ fontSize: "15px", fontWeight: "500", color: "var(--lv-2E221B,#2E221B)", letterSpacing: "-0.005em" }}>Microsoft 365</span>
                </span>
                <span aria-hidden="true" style={{ width: "4px", height: "4px", borderRadius: "50%", background: "rgba(176,138,69,0.6)" }}>
                </span>
                <img src="/assets/landing/google-workspace.svg" alt="Google Workspace" style={{ height: "18px", width: "auto" }} />
                <span aria-hidden="true" style={{ width: "4px", height: "4px", borderRadius: "50%", background: "rgba(176,138,69,0.6)" }}>
                </span>
                <img src="/assets/landing/clio.png" alt="Clio" style={{ height: "21px", width: "auto" }} />
              </div>
              <p style={{ margin: "0", fontFamily: "'Inter Tight',sans-serif", fontSize: "17px", lineHeight: "1.5", color: "var(--lv-6E5A4B,#6E5A4B)", maxWidth: "880px" }}>In the room or on Teams, Zoom and Google Meet. Consent comes first, and your client is told what it means: what the recording is for, and that it is deleted within 7 days. Their answer is sealed to the file.</p>
            </div>
            <div style={{ position: "absolute", left: "56px", top: "300px", width: "1040px", height: "340px", transform: "scale(0.8)", transformOrigin: "0 0", background: "radial-gradient(ellipse 60% 62% at 50% 50%,rgba(236,204,146,0.32),rgba(236,204,146,0) 70%)" }}>
              <div aria-hidden="true" className="foilicon" style={{ position: "absolute", left: "420px", top: "40px", width: "260px", height: "260px", opacity: "0.09", filter: "saturate(0.6)" }}>
              </div>
              <div aria-hidden="true" style={{ position: "absolute", left: "0", width: "116px", top: "87px", height: "36px", display: "flex", justifyContent: "flex-end", alignItems: "center" }}>
                <div className="lv-pill" style={{ position: "relative", display: "flex", alignItems: "center", gap: "9px", height: "36px", padding: "0 16px 0 13px", borderRadius: "999px", background: "linear-gradient(180deg,rgba(255,253,248,0.96),rgba(250,243,232,0.9))", border: "1px solid rgba(156,107,67,0.28)", boxShadow: "0 1px 0 rgba(255,255,255,0.9) inset,0 4px 14px rgba(74,52,36,0.08)", fontFamily: "'Inter Tight',sans-serif", fontSize: "13px", fontWeight: "600", letterSpacing: "0.14em", textTransform: "uppercase", color: "var(--lv-9C6B43,#9C6B43)", opacity: "var(--mo-sbo,1)", transform: "scale(var(--mo-sbs,1))", transformOrigin: "100% 50%", willChange: "transform,opacity" }}> <span style={{ position: "absolute", inset: "-1px", borderRadius: "999px", boxShadow: "0 0 0 1.5px rgba(176,138,69,0.55),0 0 20px rgba(230,201,135,0.8)", opacity: "var(--mo-sbg,0)" }}>
</span> <span style={{ width: "8px", height: "8px", borderRadius: "50%", background: "#9C6B43", boxShadow: "0 0 0 3px rgba(176,138,69,0.14)" }}>
</span>Solicitor </div>
              </div>
              <div aria-hidden="true" style={{ position: "absolute", left: "0", width: "116px", top: "207px", height: "36px", display: "flex", justifyContent: "flex-end", alignItems: "center" }}>
                <div className="lv-pill" style={{ position: "relative", display: "flex", alignItems: "center", gap: "9px", height: "36px", padding: "0 16px 0 13px", borderRadius: "999px", background: "linear-gradient(180deg,rgba(255,253,248,0.96),rgba(250,243,232,0.9))", border: "1px solid rgba(156,107,67,0.28)", boxShadow: "0 1px 0 rgba(255,255,255,0.9) inset,0 4px 14px rgba(74,52,36,0.08)", fontFamily: "'Inter Tight',sans-serif", fontSize: "13px", fontWeight: "600", letterSpacing: "0.14em", textTransform: "uppercase", color: "var(--lv-4E3E32,#4E3E32)", opacity: "var(--mo-cbo2,1)", transform: "scale(var(--mo-cbs,1))", transformOrigin: "100% 50%", willChange: "transform,opacity" }}> <span style={{ position: "absolute", inset: "-1px", borderRadius: "999px", boxShadow: "0 0 0 1.5px rgba(176,138,69,0.55),0 0 20px rgba(230,201,135,0.8)", opacity: "var(--mo-cbg,0)" }}>
</span> <span style={{ width: "8px", height: "8px", borderRadius: "50%", background: "#4E3E32", boxShadow: "0 0 0 3px rgba(176,138,69,0.14)" }}>
</span>Client </div>
              </div>
              <div style={{ position: "absolute", left: "130px", top: "0", width: "880px", height: "340px", clipPath: "inset(-20px calc((1 - var(--mo-cd,1)) * 100%) -20px -20px)" }}>
                <svg width="880" height="340" viewBox="0 0 880 340" style={{ overflow: "visible", display: "block" }}>
                  <path d={v.convB} fill="none" stroke="#4E3E32" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: "var(--mo-cbo,1)" }} />
                  <path d={v.convA} fill="none" stroke="#9C6B43" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: "var(--mo-cao,1)" }} />
                  <path d={v.convG} fill="none" stroke="#B08A45" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--mo-gcol,#B08A45)", filter: "drop-shadow(0 0 3px rgba(230,201,135,0.9)) drop-shadow(0 0 12px rgba(230,201,135,0.6))" }} />
                  <path className="ln-shim" d={v.convG} fill="none" stroke="#FFF4D2" strokeWidth="3" strokeLinecap="round" strokeDasharray="34 420" style={{ opacity: "var(--mo-psh,0)" }} />
                </svg>
                <div aria-hidden="true" style={{ position: "absolute", left: "0", top: "0", width: "690px", height: "340px" }}>
                  <div style={{ position: "absolute", left: "0", top: "299px", width: "690px", height: "0", borderTop: "1px dashed rgba(122,102,86,0.32)" }}>
                  </div>
                  <div className="mono" style={{ position: "absolute", left: "0", top: "308px", fontSize: "12px", letterSpacing: "0.06em", color: "var(--lv-8A7766,#8A7766)" }}>00:00</div>
                  <div style={{ position: "absolute", left: "166.9px", top: "296px", width: "1px", height: "7px", background: "rgba(122,102,86,0.45)" }}>
                  </div>
                  <div className="mono" style={{ position: "absolute", left: "166.9px", top: "308px", transform: "translateX(-50%)", fontSize: "12px", letterSpacing: "0.06em", color: "var(--lv-8A7766,#8A7766)" }}>00:15</div>
                  <div style={{ position: "absolute", left: "333.9px", top: "296px", width: "1px", height: "7px", background: "rgba(122,102,86,0.45)" }}>
                  </div>
                  <div className="mono" style={{ position: "absolute", left: "333.9px", top: "308px", transform: "translateX(-50%)", fontSize: "12px", letterSpacing: "0.06em", color: "var(--lv-8A7766,#8A7766)" }}>00:30</div>
                  <div style={{ position: "absolute", left: "500.8px", top: "296px", width: "1px", height: "7px", background: "rgba(122,102,86,0.45)" }}>
                  </div>
                  <div className="mono" style={{ position: "absolute", left: "500.8px", top: "308px", transform: "translateX(-50%)", fontSize: "12px", letterSpacing: "0.06em", color: "var(--lv-8A7766,#8A7766)" }}>00:45</div>
                </div>
                <div aria-hidden="true" style={{ position: "absolute", left: "689px", top: "24px", width: "3px", height: "292px", marginLeft: "-1.5px", borderRadius: "2px", background: "#D0392E", boxShadow: "0 0 12px rgba(208,57,46,0.45)", opacity: "var(--mo-rlo,1)", transform: "scaleY(var(--mo-rls,1))" }}>
                </div>
                <div aria-hidden="true" className="mono" style={{ position: "absolute", left: "702px", top: "14px", fontSize: "14px", letterSpacing: "0.08em", color: "#BF3328", whiteSpace: "nowrap", opacity: "var(--mo-rlo,1)" }}>01:02 · STOPPED</div>
                <div aria-hidden="true" className="mono" style={{ position: "absolute", left: "728px", top: "112px", display: "flex", alignItems: "center", gap: "7px", fontSize: "14px", letterSpacing: "0.08em", whiteSpace: "nowrap", opacity: "var(--mo-plo,1)" }}>
                  <span style={{ display: "inline-grid" }}>
                    <span className="ln-spin" style={{ gridArea: "1/1", display: "flex", color: "#B8901F", opacity: "calc(1 - var(--mo-prd,1))" }}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                        <path d="M21 12a9 9 0 1 1-6.219-8.56" />
                      </svg>
                    </span>
                    <span style={{ gridArea: "1/1", display: "flex", color: "#2F8A4F", opacity: "var(--mo-prd,1)" }}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M20 6 9 17l-5-5" />
                      </svg>
                    </span>
                  </span>
                  <span style={{ display: "inline-grid" }}>
                    <span style={{ gridArea: "1/1", color: "#A9821C", opacity: "calc(1 - var(--mo-prd,1))" }}>PROCESSING</span>
                    <span style={{ gridArea: "1/1", color: "#2F8A4F", opacity: "var(--mo-prd,1)" }}>READY</span>
                  </span>
                </div>
              </div>
              <div aria-hidden="true" style={{ position: "absolute", left: "0", top: "0", width: "12px", height: "12px", margin: "-6px 0 0 -6px", borderRadius: "50%", background: "#E6C987", boxShadow: "0 0 0 1.5px #9C6B43,0 0 0 5px rgba(176,138,69,0.18),0 0 16px rgba(230,201,135,0.95)", transform: "translate(var(--mo-nx,0px),var(--mo-ny,0px))", opacity: "var(--mo-no,0)", willChange: "transform" }}>
              </div>
            </div>
            <div aria-hidden="true" style={{ position: "absolute", left: "56px", width: "832px", top: "604px", display: "flex", flexDirection: "column", alignItems: "center", gap: "12px", textAlign: "center", opacity: "var(--mo-q0o,0)", transform: "translateY(var(--mo-q0y,0px))", willChange: "transform,opacity" }}>
              <span className="mono" style={{ fontSize: "12px", letterSpacing: "0.08em", color: "var(--lv-7A6656,#7A6656)" }}>00:02 · CLIENT</span>
              <span className="disp" style={{ fontSize: "28px", lineHeight: "1.25", color: "var(--lv-2E221B,#2E221B)", maxWidth: "760px" }}>“Yes, that’s fine. I consent.”</span>
            </div>
            <div aria-hidden="true" style={{ position: "absolute", left: "56px", width: "832px", top: "604px", display: "flex", flexDirection: "column", alignItems: "center", gap: "12px", textAlign: "center", opacity: "var(--mo-q1o,0)", transform: "translateY(var(--mo-q1y,0px))", willChange: "transform,opacity" }}>
              <span className="mono" style={{ fontSize: "12px", letterSpacing: "0.08em", color: "var(--lv-9C6B43,#9C6B43)" }}>00:11 · SOLICITOR</span>
              <span className="disp" style={{ fontSize: "28px", lineHeight: "1.25", color: "var(--lv-2E221B,#2E221B)", maxWidth: "760px" }}>“Can you tell me about the circumstances that have brought you here today?”</span>
            </div>
            <div aria-hidden="true" style={{ position: "absolute", left: "56px", width: "832px", top: "604px", display: "flex", flexDirection: "column", alignItems: "center", gap: "12px", textAlign: "center", opacity: "var(--mo-q2o,0)", transform: "translateY(var(--mo-q2y,0px))", willChange: "transform,opacity" }}>
              <span className="mono" style={{ fontSize: "12px", letterSpacing: "0.08em", color: "var(--lv-7A6656,#7A6656)" }}>00:23 · CLIENT</span>
              <span className="disp" style={{ fontSize: "28px", lineHeight: "1.25", color: "var(--lv-2E221B,#2E221B)", maxWidth: "760px" }}>“We separated about three months ago. He moved out of the family home.”</span>
            </div>
            <div aria-hidden="true" style={{ position: "absolute", left: "56px", width: "832px", top: "604px", display: "flex", flexDirection: "column", alignItems: "center", gap: "12px", textAlign: "center", opacity: "var(--mo-q3o,0)", transform: "translateY(var(--mo-q3y,0px))", willChange: "transform,opacity" }}>
              <span className="mono" style={{ fontSize: "12px", letterSpacing: "0.08em", color: "var(--lv-9C6B43,#9C6B43)" }}>00:34 · SOLICITOR</span>
              <span className="disp" style={{ fontSize: "28px", lineHeight: "1.25", color: "var(--lv-2E221B,#2E221B)", maxWidth: "760px" }}>“Have you explored mediation at all?”</span>
            </div>
            <div aria-hidden="true" style={{ position: "absolute", left: "56px", width: "832px", top: "604px", display: "flex", flexDirection: "column", alignItems: "center", gap: "12px", textAlign: "center", opacity: "var(--mo-q4o,0)", transform: "translateY(var(--mo-q4y,0px))", willChange: "transform,opacity" }}>
              <span className="mono" style={{ fontSize: "12px", letterSpacing: "0.08em", color: "var(--lv-7A6656,#7A6656)" }}>00:43 · CLIENT</span>
              <span className="disp" style={{ fontSize: "28px", lineHeight: "1.25", color: "var(--lv-2E221B,#2E221B)", maxWidth: "760px" }}>“I did look into mediation. My husband refused to go.”</span>
            </div>
            <div aria-hidden="true" style={{ position: "absolute", left: "56px", width: "832px", top: "604px", display: "flex", flexDirection: "column", alignItems: "center", gap: "12px", textAlign: "center", opacity: "var(--mo-q5o,0)", transform: "translateY(var(--mo-q5y,0px))", willChange: "transform,opacity" }}>
              <span className="mono" style={{ fontSize: "12px", letterSpacing: "0.08em", color: "var(--lv-9C6B43,#9C6B43)" }}>00:53 · SOLICITOR</span>
              <span className="disp" style={{ fontSize: "28px", lineHeight: "1.25", color: "var(--lv-2E221B,#2E221B)", maxWidth: "760px" }}>“Then you’ll need to attend a MIAM yourself, ideally this week.”</span>
            </div>
            <div aria-hidden="true" style={{ position: "absolute", left: "56px", width: "832px", top: "604px", display: "flex", flexDirection: "column", alignItems: "center", gap: "12px", textAlign: "center", opacity: "var(--mo-eo2,0)", transform: "translateY(var(--mo-ey2,0px))" }}>
              <span className="mono" style={{ fontSize: "12px", letterSpacing: "0.08em", color: "var(--lv-8A6A4E,#8A6A4E)" }}>01:02 · MEETING ENDS</span>
              <span className="disp" style={{ fontSize: "28px", lineHeight: "1.25", color: "var(--lv-2E221B,#2E221B)" }}>One record of what was said, <em className="gilt">ready to review.</em></span>
            </div>
            <div className="lnapp lv-light" aria-hidden="true">
              <div style={{ position: "absolute", left: "1160px", top: "470px", width: "560px", transform: "translate(-50%,-50%) scale(0.8)" }}>
                <div className="ln-dlg" style={{ opacity: "var(--mo-mdo,0)", transform: "translateY(var(--mo-mdy,0px)) scale(var(--mo-mds,1))" }}>
                  <span className="ln-close">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M18 6 6 18" />
                      <path d="m6 6 12 12" />
                    </svg>
                  </span>
                  <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                    <p className="ln-title"><span style={{ color: "hsl(45 85% 55%)", display: "flex" }}>
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="10" />
    <line x1="12" x2="12" y1="8" y2="12" />
    <line x1="12" x2="12.01" y1="16" y2="16" />
  </svg>
</span>Client Consent Required</p>
                    <p className="ln-sm ln-mf">Recording is now active. Read the disclaimer below to your client and confirm their response.</p>
                  </div>
                  <div style={{ padding: "16px 0", display: "flex", flexDirection: "column", gap: "16px" }}>
                    <div style={{ background: "hsl(0 0% 92%)", padding: "16px", borderRadius: "8px", border: "1px solid hsl(36 20% 90%)" }}>
                      <p className="ln-sm" style={{ fontWeight: "500", marginBottom: "8px" }}>READ TO CLIENT:</p>
                      <p className="ln-sm" style={{ lineHeight: "1.625", fontStyle: "italic" }}>"I'm recording this meeting to create accurate attendance notes and evidence proper client care. The audio stays confidential in your case file only, used by me or my direct team if needed, and is retained for 7 days, then deleted. Do you consent?"</p>
                    </div>
                    <div style={{ background: "rgba(245,158,11,0.1)", border: "1px solid rgba(245,158,11,0.3)", padding: "12px", borderRadius: "8px" }}>
                      <p className="ln-xs ln-mf"><strong>Important:</strong> The client's verbal response is being captured on this recording. Only click "Client Consented" if you clearly heard their agreement.</p>
                    </div>
                  </div>
                  <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
                    <span className="ln-btn ln-out"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
  <path d="M18 6 6 18" />
  <path d="m6 6 12 12" />
</svg>Client Declined</span>
                    <span className="ln-btn ln-acc" style={{ position: "relative", boxShadow: "0 0 0 calc(var(--mo-kp,0) * 3px) hsl(45 85% 55% / 0.45)", transform: "scale(calc(1 - var(--mo-kp,0) * 0.03))" }}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
  <path d="M20 6 9 17l-5-5" />
</svg>Client Consented<span className="ln-cur" style={{ opacity: "var(--mo-cro,0)", transform: "translate(var(--mo-crx,0px),var(--mo-cry,0px)) scale(var(--mo-crs,1))" }}>
  <svg width="28" height="28" viewBox="0 0 24 24">
    <path d="M4 2.5v17.2l4.6-4.3 3 6.9 3-1.3-3-6.8h6.3z" fill="#1A1410" stroke="#fff" strokeWidth="1.4" strokeLinejoin="round" />
  </svg>
</span></span>
                  </div>
                </div>
              </div>
              <div style={{ position: "absolute", left: "1160px", top: "470px", width: "340px", display: "grid", transform: "translate(-50%,-50%) scale(calc(1.14 + 0.06 * var(--mo-pno,0))) translateY(var(--mo-pny,0px))", opacity: "var(--mo-pno,0)" }}>
                <div className="ln-cc" style={{ opacity: "var(--mo-prc,1)" }}>
                  <div className="ln-glow" style={{ background: "linear-gradient(to bottom right,hsl(0 70% 50% / 0.15),transparent,transparent)" }}>
                  </div>
                  <div style={{ position: "relative", padding: "16px" }}>
                    <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "12px" }}>
                      <div style={{ minWidth: "0", flex: "1" }}>
                        <span className="ln-pill ln-pulse" style={{ background: "hsl(0 70% 50%)", color: "#fff" }}><span className="ln-dot">
</span>Recording</span>
                        <div className="ln-row">
                          <span className="ln-ic">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
                              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                              <line x1="12" x2="12" y1="19" y2="22" />
                            </svg>
                          </span>
                          <div style={{ minWidth: "0" }}>
                            <p className="ln-tt">Child Arrangements Order - L. Morgan</p>
                            <p className="ln-st">Recording for L. Morgan</p>
                          </div>
                        </div>
                      </div>
                      <div style={{ display: "flex", flexShrink: "0", flexDirection: "column", alignItems: "flex-end", gap: "4px", paddingTop: "2px" }}>
                        <span className="ln-mini">
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="4 14 10 14 10 20" />
                            <polyline points="20 10 14 10 14 4" />
                            <line x1="14" x2="21" y1="10" y2="3" />
                            <line x1="3" x2="10" y1="21" y2="14" />
                          </svg>
                        </span>
                        <p className="ln-timer">
                        </p>
                      </div>
                    </div>
                    <div style={{ marginTop: "12px", display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px" }}>
                      <span className="ln-chip" style={{ border: "1px solid rgba(16,185,129,0.25)", background: "rgba(16,185,129,0.1)", color: "#047857", fontWeight: "500" }}><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
  <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
</svg>Protected</span>
                      <span className="ln-chip" style={{ border: "1px solid hsl(36 20% 90% / 0.6)", background: "rgba(16,185,129,0.1)", color: "#059669", gap: "6px", padding: "2px 8px" }}>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z" />
                        </svg>
                        <span style={{ fontWeight: "500" }}>Just now</span>
                      </span>
                    </div>
                    <div style={{ marginTop: "14px" }}>
                      <span className="ln-stop" style={{ position: "relative", boxShadow: "0 0 0 calc(var(--mo-sp,0) * 3px) hsl(0 70% 50% / 0.35)", transform: "scale(calc(1 - var(--mo-sp,0) * 0.02))" }}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
  <rect width="18" height="18" x="3" y="3" rx="2" />
</svg>Stop recording<span className="ln-cur" style={{ opacity: "var(--mo-cro2,0)", transform: "translate(var(--mo-crx2,0px),var(--mo-cry2,0px)) scale(var(--mo-crs2,1))" }}>
  <svg width="28" height="28" viewBox="0 0 24 24">
    <path d="M4 2.5v17.2l4.6-4.3 3 6.9 3-1.3-3-6.8h6.3z" fill="#1A1410" stroke="#fff" strokeWidth="1.4" strokeLinejoin="round" />
  </svg>
</span></span>
                    </div>
                  </div>
                </div>
                <div className="ln-cc" style={{ opacity: "var(--mo-ppc,0)" }}>
                  <div className="ln-glow" style={{ background: "linear-gradient(to bottom right,hsl(45 85% 55% / 0.2),transparent,transparent)" }}>
                  </div>
                  <div style={{ position: "relative", padding: "16px" }}>
                    <span className="ln-pill" style={{ position: "relative", overflow: "hidden", isolation: "isolate", background: "hsl(45 85% 55%)", color: "hsl(0 0% 10%)" }}>
                      <span aria-hidden="true" style={{ position: "absolute", inset: "0", zIndex: "-1", background: "hsl(142 64% 36%)", opacity: "var(--mo-prd,0)" }}>
                      </span>
                      <span style={{ display: "inline-grid" }}>
                        <span className="ln-spin" style={{ gridArea: "1/1", display: "flex", opacity: "calc(1 - var(--mo-prd,0))" }}>
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M21 12a9 9 0 1 1-6.219-8.56" />
                          </svg>
                        </span>
                        <span style={{ gridArea: "1/1", display: "flex", color: "#fff", opacity: "var(--mo-prd,0)" }}>
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M20 6 9 17l-5-5" />
                          </svg>
                        </span>
                      </span>
                      <span style={{ display: "inline-grid" }}>
                        <span style={{ gridArea: "1/1", opacity: "calc(1 - var(--mo-prd,0))" }}>Processing</span>
                        <span style={{ gridArea: "1/1", color: "#fff", opacity: "var(--mo-prd,0)" }}>Ready</span>
                      </span>
                    </span>
                    <div className="ln-row">
                      <span className="ln-ic">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
                          <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                          <line x1="12" x2="12" y1="19" y2="22" />
                        </svg>
                      </span>
                      <div style={{ minWidth: "0" }}>
                        <p className="ln-tt">Child Arrangements Order - L. Morgan</p>
                        <p className="ln-st">Meeting to Matter in progress</p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              <div style={{ position: "absolute", left: "1160px", top: "466px", width: "420px", height: "270px", transform: "translateX(-50%) translateY(var(--mo-nty,0px))", opacity: "var(--mo-nto,0)" }}>
                <div className="ln-doc">
                  <p>
                    <b>ATTENDANCE NOTE</b>
                  </p>
                  <p><b>File Ref:</b> FAM/2025/0412<br /><b>Advisor:</b> A. Shah</p>
                  <p><b>Client Name:</b> L. Morgan<br /><b>Date:</b> 3 December 2026</p>
                  <p><b>Time Spent (Units):</b> 1<br /><b>Duration:</b> 1 minute</p>
                  <p>
                    <b>MATTERS DISCUSSED</b>
                  </p>
                  <p>Client consent to audio recording obtained.</p>
                  <p>
                    <b>1. BACKGROUND AND SAFEGUARDING</b>
                  </p>
                  <p>
                    <b>What was discussed:</b>
                  </p>
                  <p>The client and her husband separated approximately 3 months ago and the husband has left the family home.</p>
                </div>
              </div>
            </div>
          </div>
          <section id="ev-sec" className="sec mo-ev" style={{ position: "absolute", left: "0", right: "0", top: "0", zIndex: "7", height: "1230px", paddingTop: "36px" }}>
            <div className="rule mo-er" aria-hidden="true">
              <span style={{ flex: "1", height: "1px", background: "linear-gradient(90deg,rgba(176,138,69,0),rgba(176,138,69,0.7))" }}>
              </span>
              <svg width="120" height="28" viewBox="0 0 120 28" fill="none" stroke="#B08A45" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="M0 14h34l5-9 6 18 5-13 4 8 4-4h62" />
              </svg>
              <span style={{ flex: "1", height: "1px", background: "linear-gradient(90deg,rgba(176,138,69,0.7),rgba(176,138,69,0))" }}>
              </span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "12px", textAlign: "center", marginTop: "22px" }}>
              <h2 className="hd mo-eh" style={{ fontSize: "60px", lineHeight: "1.02", maxWidth: "900px" }}>Attendance records that evidence <em className="gilt">professional judgement.</em></h2>
              <div className="mo-eb" hidden={!v.narrEnabled} style={{ marginTop: "10px" }}>
                <button type="button" onClick={v.narrToggle} aria-pressed={v.narrPressed} className="cta cream sm" style={{ marginTop: "0", cursor: "pointer" }}>{v.narrLabel}<span className="orb esp-orb" style={{ position: "relative" }}>
  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" style={{ position: "absolute", opacity: v.narrPlay, transition: "opacity 0.2s ease" }}>
    <path d="M8 5.5v13l11-6.5z" fill="#E6C987" />
  </svg>
  <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" style={{ position: "absolute", opacity: v.narrStop, transition: "opacity 0.2s ease" }}>
    <rect x="5" y="5" width="14" height="14" rx="2" fill="#E6C987" />
  </svg>
</span></button>
              </div>
            </div>
            <div id="ev-stage" className="mo-es" style={{ position: "relative", height: "790px", marginTop: "0" }}>
              <div aria-live="polite" style={{ position: "absolute", left: "350px", width: "520px", bottom: "62px", display: "flex", justifyContent: "center", pointerEvents: "none", zIndex: "4", opacity: v.narrCapOp, transition: "opacity 0.35s ease" }}>
                <span style={{ textAlign: "center", padding: "10px 18px", borderRadius: "12px", background: "rgba(30,21,15,0.86)", color: "#FBF3E4", fontSize: "17px", lineHeight: "1.4", boxShadow: "0 10px 30px -10px rgba(0,0,0,0.5)" }}>{v.narrCap}</span>
              </div>
              <div aria-hidden="true" style={{ position: "absolute", left: "120px", right: "120px", bottom: "20px", height: "120px", borderRadius: "50%", background: "radial-gradient(ellipse,rgba(70,45,25,0.35),rgba(70,45,25,0) 70%)", filter: "blur(20px)", transform: v.shadowT, transition: `transform 1.1s cubic-bezier(0.65,0,0.25,1) ${v.winD}` }}>
              </div>
              <div className="lv-light" style={{ position: "absolute", left: "40px", top: "4px", width: "1090px", height: "733px", borderRadius: "12px", overflow: "hidden", background: "#FAF8F4", transform: v.winT, transition: `transform 1.1s cubic-bezier(0.65,0,0.25,1) ${v.winD}`, transformOrigin: "50% 40%", boxShadow: "0 0 0 0.5px rgba(0,0,0,0.28),inset 0 0.5px 0 rgba(255,255,255,0.9),0 1px 2px rgba(0,0,0,0.08),0 12px 24px -8px rgba(0,0,0,0.18),0 40px 70px -20px rgba(40,28,18,0.35),0 90px 120px -50px rgba(40,28,18,0.4)", fontFamily: "'Lora',Georgia,serif", color: "#1A1A1A" }}>
                <div style={{ height: "52px", display: "flex", alignItems: "center", gap: "14px", padding: "0 16px", background: "linear-gradient(180deg,#F7F6F4,#EFEDEA)", borderBottom: "0.5px solid rgba(0,0,0,0.16)", fontFamily: "-apple-system,'SF Pro Text','Helvetica Neue',sans-serif" }}>
                  <span style={{ display: "flex", gap: "8px" }}>
                    <span style={{ width: "12px", height: "12px", borderRadius: "50%", background: "#FF5F57", boxShadow: "inset 0 0 0 0.5px rgba(0,0,0,0.18)" }}>
                    </span>
                    <span style={{ width: "12px", height: "12px", borderRadius: "50%", background: "#FEBC2E", boxShadow: "inset 0 0 0 0.5px rgba(0,0,0,0.18)" }}>
                    </span>
                    <span style={{ width: "12px", height: "12px", borderRadius: "50%", background: "#28C840", boxShadow: "inset 0 0 0 0.5px rgba(0,0,0,0.18)" }}>
                    </span>
                  </span>
                  <span style={{ marginLeft: "10px", display: "flex", gap: "14px" }}>
                    <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#6E6E73" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="4" width="18" height="16" rx="3" />
                      <path d="M9 4v16" />
                    </svg>
                    <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#6E6E73" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M15 6l-6 6 6 6" />
                    </svg>
                    <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#B5B5B9" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M9 6l6 6-6 6" />
                    </svg>
                  </span>
                  <div style={{ flex: "1", display: "flex", justifyContent: "center" }}>
                    <div style={{ width: "420px", height: "30px", borderRadius: "8px", background: "rgba(0,0,0,0.055)", display: "flex", alignItems: "center", justifyContent: "center", gap: "6px", fontSize: "12.5px", color: "#1D1D1F" }}><svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#6E6E73" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
  <rect x="6" y="11" width="12" height="9" rx="2" />
  <path d="M9 11V8a3 3 0 0 1 6 0v3" />
</svg>legalnote.ai</div>
                  </div>
                  <span style={{ display: "flex", gap: "16px" }}>
                    <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#6E6E73" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 3v12M8 7l4-4 4 4" />
                      <path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
                    </svg>
                    <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#6E6E73" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 5v14M5 12h14" />
                    </svg>
                    <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#6E6E73" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="4" y="4" width="7" height="7" rx="1.5" />
                      <rect x="13" y="4" width="7" height="7" rx="1.5" />
                      <rect x="4" y="13" width="7" height="7" rx="1.5" />
                      <rect x="13" y="13" width="7" height="7" rx="1.5" />
                    </svg>
                  </span>
                </div>
                <div style={{ position: "relative", height: "681px", background: "#FAF8F4", overflow: "hidden" }}>
                  <div style={{ position: "absolute", left: "0", top: "0", width: "1090px", height: "681px", transformOrigin: "0 0", transform: v.zoomT, transition: `transform 1.1s cubic-bezier(0.65,0,0.25,1) ${v.winD}` }}>
                    <img src="/assets/landing/screen-consent.jpg" alt="Consent prompt during a live recording" style={{ position: "absolute", inset: "0", width: "100%", height: "100%", objectFit: "cover", objectPosition: "top", opacity: v.op0, transition: "opacity 0.45s ease" }} />
                    <img src="/assets/landing/screen-live.jpg" alt="Live recording with transcript" style={{ position: "absolute", inset: "0", width: "100%", height: "100%", objectFit: "cover", objectPosition: "top", opacity: v.op1, transition: "opacity 0.45s ease" }} />
                    <img src="/assets/landing/screen-transcribing.jpg" alt="Meeting to Matter: transcribing" style={{ position: "absolute", inset: "0", width: "100%", height: "100%", objectFit: "cover", objectPosition: "top", opacity: v.op2, transition: "opacity 0.45s ease" }} />
                    <img src="/assets/landing/screen-checking.jpg" alt="Meeting to Matter: checking the note" style={{ position: "absolute", inset: "0", width: "100%", height: "100%", objectFit: "cover", objectPosition: "top", opacity: v.op3, transition: "opacity 0.45s ease" }} />
                    <img src="/assets/landing/screen-ready.jpg" alt="Matter record ready" style={{ position: "absolute", inset: "0", width: "100%", height: "100%", objectFit: "cover", objectPosition: "top", opacity: v.op4, transition: "opacity 0.45s ease" }} />
                    <img src="/assets/landing/screen-note.jpg" alt="Attendance note in the case page" style={{ position: "absolute", inset: "0", width: "100%", height: "100%", objectFit: "cover", objectPosition: "top", opacity: v.op5, transition: "opacity 0.45s ease" }} />
                    <img src="/assets/landing/screen-note-gap.jpg" alt="Attendance note with one reasoning gap flagged" style={{ position: "absolute", inset: "0", width: "100%", height: "100%", objectFit: "cover", objectPosition: "top", opacity: v.op6, transition: "opacity 0.45s ease" }} />
                    <img src="/assets/landing/screen-reasoning.jpg" alt="Reasoning needed, highlighted in the note" style={{ position: "absolute", inset: "0", width: "100%", height: "100%", objectFit: "cover", objectPosition: "top", opacity: v.op7, transition: "opacity 0.45s ease" }} />
                    <img src="/assets/landing/screen-transcript.jpg" alt="The transcript, at the moment the client explains mediation was refused" style={{ position: "absolute", inset: "0", width: "100%", height: "100%", objectFit: "cover", objectPosition: "top", opacity: v.op8, transition: "opacity 0.45s ease" }} />
                    <img src="/assets/landing/screen-audio.jpg" alt="The meeting audio, retained for 7 days" style={{ position: "absolute", inset: "0", width: "100%", height: "100%", objectFit: "cover", objectPosition: "top", opacity: v.op9, transition: "opacity 0.45s ease" }} />
                    <svg aria-hidden="true" viewBox="0 0 1090 681" style={{ position: "absolute", inset: "0", width: "100%", height: "100%", opacity: v.selOp, transition: "opacity 0.5s ease", pointerEvents: "none" }}>
                      <path fill="rgba(28,20,14,0.28)" fillRule="evenodd" d="M0 0H1090V681H0Z M496.9 319.5H844.5V338.5H496.9Z M271 341H375V360H271Z" />
                      <path fill="none" stroke="#E6C987" strokeWidth="1" strokeLinejoin="round" d="M496.9 319.5H844.5V338.5H496.9Z M271 341H375V360H271Z" style={{ filter: "drop-shadow(0 0 2px rgba(230,201,135,0.9)) drop-shadow(0 0 9px rgba(230,201,135,0.7))" }} />
                    </svg>
                    <div aria-hidden="true" style={{ position: "absolute", left: v.ringL, top: v.ringT, width: v.ringW, height: v.ringH, borderRadius: "6px", border: "1px solid #E6C987", boxShadow: "0 0 0 2px rgba(230,201,135,0.35),0 0 18px rgba(230,201,135,0.7),0 0 0 3000px rgba(28,20,14,0.28)", opacity: v.ringOp, transition: "opacity 0.5s ease, left 0.6s ease, top 0.6s ease, width 0.6s ease, height 0.6s ease" }}>
                    </div>
                  </div>
                </div>
              </div>
              <div style={{ position: "absolute", left: "892px", top: "130px", width: "356px", height: "450px", zIndex: "2" }}>
                {v.moments.map((m: any, mi: number) => (
                  <Fragment key={mi}>
                    <div style={{ position: "absolute", inset: "0", display: "flex", flexDirection: "column", justifyContent: "center", gap: "16px", pointerEvents: "none" }}>
                      <div aria-hidden="true" style={{ position: "relative", height: "1px", background: "rgba(176,138,69,0.35)", opacity: m.op, transition: `opacity ${m.lineT}` }}>
                        <div style={{ position: "absolute", left: "0", top: "-0.5px", height: "2px", width: m.fill, background: "linear-gradient(90deg,#9C6B43,#E6C987)", boxShadow: "0 0 6px rgba(230,201,135,0.6)", transition: `width ${m.fillT}` }}>
                        </div>
                      </div>
                      <h3 className="hd" style={{ fontSize: "38px", lineHeight: "1.06", opacity: m.op, transform: `translateX(${m.x})`, transition: `opacity ${m.headT},transform ${m.headX}` }}>{m.a} <em className="gilt">{m.b}</em></h3>
                      <p style={{ margin: "0", fontSize: "16px", lineHeight: "1.5", color: "var(--lv-5E4C3E,#5E4C3E)", opacity: m.op, transform: `translateX(${m.x})`, transition: `opacity ${m.lineCopyT},transform ${m.lineCopyX}` }}>{m.d}</p>
                    </div>
                  </Fragment>
                ))}
              </div>
            </div>
            <div className="rule" aria-hidden="true" style={{ marginTop: "112px" }}>
              <span style={{ flex: "1", height: "1px", background: "linear-gradient(90deg,rgba(176,138,69,0),rgba(176,138,69,0.7))" }}>
              </span>
              <svg width="120" height="28" viewBox="0 0 120 28" fill="none" stroke="#B08A45" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="M0 14h34l5-9 6 18 5-13 4 8 4-4h62" />
              </svg>
              <span style={{ flex: "1", height: "1px", background: "linear-gradient(90deg,rgba(176,138,69,0.7),rgba(176,138,69,0))" }}>
              </span>
            </div>
          </section>
        </div>
      </div>
      <section id="res-sec" className="sec" data-rs={v.rsMode} style={{ height: "calc(760px + var(--rsx))", paddingBottom: "70px" }}>
        <div id="res-pin" style={{ position: "sticky", top: v.rsTop, height: "810px", paddingTop: "22px", boxSizing: "border-box", transform: `scale(${v.rsSc})`, transformOrigin: "50% 0" }}>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "12px", textAlign: "center" }}>
            <span className="cap">For COLPs and data protection leads</span>
            <h2 className="hd" style={{ fontSize: "54px", lineHeight: "1.04", maxWidth: "1100px" }}>Your firm answers for client data. <em className="gilt">So here is exactly where it goes.</em></h2>
            <p style={{ margin: "0", maxWidth: "1060px", fontSize: "17px", lineHeight: "1.55", color: "var(--lv-5E4C3E,#5E4C3E)" }}>Where client data is held is one of the first questions a careful firm asks of new tech, and every DPA asks it too. So we answer it first: follow one client meeting city by city, see where it is processed, by whom, for how long, and when it is deleted.</p>
          </div>
          <div id="res-wrap" style={{ position: "relative", margin: "30px -20px 0", height: "520px" }}>
            <div id="res-stage" style={{ position: "relative", height: "520px" }}>
              <div className="wg rs-card">
                <ol className="rs-ol">
                  <li aria-hidden="true" className="rs-rail">
                    <div className="rs-fill" style={{ height: v.rsFill }}>
                    </div>
                  </li>
                  <li className="rs-li" data-a={v.rb0s}>
                    <span className="rs-node">01</span>
                    <div>
                      <span className="rs-num">London</span>
                      <span className="rs-t">Consent comes first.</span>
                      <div className="rs-bw" style={{ gridTemplateRows: v.rb0h }}>
                        <div className="rs-b">
                          <p>Your client is told what the recording is for and that it is deleted within 7 days. Their answer is logged with the exact wording you read and sealed, so it cannot be changed.</p>
                        </div>
                      </div>
                    </div>
                    <span className="rs-chip" data-k="kept">Sealed</span>
                  </li>
                  <li className="rs-li" data-a={v.rb1s}>
                    <span className="rs-node">02</span>
                    <div>
                      <span className="rs-num">Frankfurt</span>
                      <span className="rs-t">LegalNote joins your meeting.</span>
                      <div className="rs-bw" style={{ gridTemplateRows: v.rb1h }}>
                        <div className="rs-b">
                          <p>LegalNote joins from Frankfurt and records audio only, never video. Meeting in the room? Your browser records it instead.</p>
                        </div>
                      </div>
                    </div>
                    <span className="rs-chip" data-k="del">Deleted</span>
                  </li>
                  <li className="rs-li" data-a={v.rb2s}>
                    <span className="rs-node">03</span>
                    <div>
                      <span className="rs-num">Amsterdam</span>
                      <span className="rs-t">Your audio is stored.</span>
                      <div className="rs-bw" style={{ gridTemplateRows: v.rb2h }}>
                        <div className="rs-b">
                          <p>In Amsterdam. Once our copy is checked against the original, Frankfurt’s copy is deleted.</p>
                        </div>
                      </div>
                    </div>
                    <span className="rs-chip" data-k="time">7 days</span>
                  </li>
                  <li className="rs-li" data-a={v.rb3s}>
                    <span className="rs-node">04</span>
                    <div>
                      <span className="rs-num">Dublin</span>
                      <span className="rs-t">Speech becomes a transcript.</span>
                      <div className="rs-bw" style={{ gridTemplateRows: v.rb3h }}>
                        <div className="rs-b">
                          <p>Each speaker labelled, in Dublin. Its copy is deleted once the transcript is saved.</p>
                        </div>
                      </div>
                    </div>
                    <span className="rs-chip" data-k="del">Deleted</span>
                  </li>
                  <li className="rs-li" data-a={v.rb4s}>
                    <span className="rs-node">05</span>
                    <div>
                      <span className="rs-num">London</span>
                      <span className="rs-t">The transcript goes on the file.</span>
                      <div className="rs-bw" style={{ gridTemplateRows: v.rb4h }}>
                        <div className="rs-b">
                          <p>Kept in London, with the rest of the record.</p>
                        </div>
                      </div>
                    </div>
                    <span className="rs-chip" data-k="kept">Kept</span>
                  </li>
                  <li className="rs-li" data-a={v.rb5s}>
                    <span className="rs-node">06</span>
                    <div>
                      <span className="rs-num">UK and EU</span>
                      <span className="rs-t">Your attendance note is written.</span>
                      <div className="rs-bw" style={{ gridTemplateRows: v.rb5h }}>
                        <div className="rs-b">
                          <p>Within the UK and EU, with nothing kept where it is written. The note joins the transcript in London.</p>
                        </div>
                      </div>
                    </div>
                    <span className="rs-chip" data-k="del">Nothing kept</span>
                  </li>
                  <li className="rs-li" data-a={v.rb6s}>
                    <span className="rs-node">07</span>
                    <div>
                      <span className="rs-num">Day 7</span>
                      <span className="rs-t">The audio is deleted.</span>
                      <div className="rs-bw" style={{ gridTemplateRows: v.rb6h }}>
                        <div className="rs-b">
                          <p>Unless a litigation hold applies. The transcript and note stay on the file.</p>
                        </div>
                      </div>
                    </div>
                    <span className="rs-chip" data-k="del">Deleted</span>
                  </li>
                </ol>
                <a href="/sub-processors" className="mono" style={{ alignSelf: "flex-start", margin: "12px 0 0 46px", fontSize: "11.5px", letterSpacing: "0.02em", color: "var(--lv-8A6A4E,#8A6A4E)", borderBottom: "1px solid rgba(176,138,69,0.45)", paddingBottom: "2px" }}>See our full sub-processor list →</a>
              </div>
              <div id="rs-map" className="wg rs-map" role="img" aria-label="Map: LegalNote joining from Frankfurt, audio in Amsterdam, transcription in Dublin, transcript and notes kept in London, notes written within the UK and EU" style={{ left: "628px", top: "0", width: "660px", height: "570px", transform: "scale(0.912)", transformOrigin: "100% 0" }}>
                <div aria-hidden="true" style={{ position: "absolute", inset: "0", borderRadius: "30px", overflow: "hidden" }}>
                  <div style={{ position: "absolute", left: "-50px", top: "-35px", width: "760px", height: "640px", borderRadius: "50%", background: "radial-gradient(closest-side,rgba(230,201,135,0.42),rgba(230,201,135,0.16) 62%,rgba(230,201,135,0))", opacity: v.rgo, transition: "opacity .9s ease" }}>
                  </div>
                  <span className="mono" style={{ position: "absolute", left: "0", right: "0", top: "30px", textAlign: "center", fontSize: "11px", letterSpacing: "0.2em", color: "var(--lv-8A6A4E,#8A6A4E)", zIndex: "4", opacity: v.rgo, transition: "opacity .9s ease" }}>NOTE WRITING · WITHIN THE UK AND EU</span>
                  <div aria-hidden="true" style={{ position: "absolute", inset: "0", WebkitMaskImage: "radial-gradient(ellipse 80% 76% at 50% 48%,#000 66%,transparent 100%)", maskImage: "radial-gradient(ellipse 80% 76% at 50% 48%,#000 66%,transparent 100%)" }}>
                    <div className="rs-cam">
                      <svg width="660" height="570" viewBox="0 0 660 570" style={{ position: "absolute", left: "0", top: "0", overflow: "visible" }}>
                        <defs>
                          <linearGradient id="rsLandG" x1="0" y1="0" x2="0.35" y2="1">
                            <stop offset="0" stopColor="#F1E6D3" />
                            <stop offset="1" stopColor="#E7D6BA" />
                          </linearGradient>
                          <filter id="rsSh" x="-5%" y="-5%" width="110%" height="110%">
                            <feDropShadow dx="0" dy="2" stdDeviation="3" floodColor="#8A6A4E" floodOpacity="0.18" />
                          </filter>
                        </defs>
                        <path d={RS_LAND_PATH} fill="#8A6A4E" fillOpacity="0.13" transform="translate(0 2.2)" />
                        <path d="M146.3 390.5 C147.8 392.6 153.9 398.0 161.9 395.7 C169.9 393.4 186.5 378.8 194.6 376.6 C202.7 374.4 206.6 384.8 210.5 382.3 C214.4 379.8 214.1 365.8 217.9 361.6 C221.7 357.4 228.6 356.3 233.5 356.9 C238.4 357.5 242.6 364.9 247.5 365.2 C252.4 365.5 257.1 360.5 263.1 358.5 C269.1 356.5 277.3 353.8 283.3 353.3 C289.3 352.8 292.9 355.8 298.9 355.4 C304.9 355.0 313.9 351.2 319.4 351.2 C324.8 351.2 325.8 356.2 331.6 355.4 C337.4 354.6 348.1 350.2 354.0 346.6 C359.9 343.1 364.2 338.2 366.7 334.1 C369.2 330.0 371.4 324.8 368.9 322.2 C366.4 319.6 355.7 319.6 351.8 318.6 C347.9 317.6 345.9 316.9 345.6 316.0 C345.3 315.1 347.9 315.4 350.2 312.9 C352.5 310.4 357.4 304.3 359.6 301.0 C361.8 297.7 361.4 295.8 363.6 293.3 C365.8 290.8 370.2 290.7 372.7 286.0 C375.1 281.3 377.5 269.9 378.3 265.3 C379.1 260.7 380.0 262.0 377.6 258.1 C375.2 254.2 370.6 245.0 364.2 242.1 C357.8 239.2 344.7 239.4 339.3 240.5 C333.9 241.6 332.4 250.4 331.6 248.8 C330.8 247.2 335.2 236.5 334.7 230.7 C334.2 224.9 329.6 218.0 328.4 214.1 C327.2 210.2 329.3 209.4 327.5 207.4 C325.7 205.4 318.5 206.7 317.5 202.2 C316.5 197.7 322.3 185.5 321.3 180.5 C320.3 175.5 314.0 175.4 311.3 172.2 C308.6 169.0 309.0 164.4 305.1 161.4 C301.2 158.4 292.1 157.6 288.0 154.1 C283.9 150.6 282.6 144.2 280.8 140.2 C279.0 136.1 278.5 135.4 277.1 129.8 C275.7 124.2 275.0 112.3 272.4 106.5 C269.8 100.7 264.0 98.1 261.5 95.1 C259.0 92.1 260.1 90.4 257.5 88.4 C254.9 86.4 248.9 84.7 245.9 83.3 C242.9 81.9 243.3 79.9 239.7 80.1 C236.1 80.3 228.9 84.0 224.2 84.3 C219.5 84.6 210.7 83.6 211.7 81.7 C212.7 79.8 225.1 75.1 230.4 72.9 C235.7 70.8 242.5 70.1 243.5 68.8 C244.5 67.5 238.3 66.6 236.6 65.1 C234.9 63.5 232.3 61.3 233.5 59.5 C234.7 57.7 241.3 56.4 243.5 54.3 C245.7 52.2 244.3 52.0 246.9 47.0 C249.5 42.0 255.4 31.2 259.0 24.3 C262.6 17.4 268.0 10.4 268.4 5.7 C268.8 1.0 265.8 -2.7 261.5 -4.2 C257.2 -5.7 249.4 -2.9 242.8 -3.1 C236.2 -3.4 229.0 -6.5 221.7 -5.7 C214.4 -4.9 204.0 -0.4 199.2 1.5 C194.4 3.4 191.8 8.1 193.0 5.7 C194.2 3.3 204.8 -9.6 206.1 -13.0 C207.4 -16.4 200.1 -12.8 200.8 -15.0 C201.5 -17.2 205.6 -21.7 210.1 -26.4 C214.6 -31.1 224.6 -38.5 227.9 -43.0 C231.2 -47.5 231.3 -51.3 229.8 -53.3 C228.3 -55.3 221.5 -55.2 218.9 -54.9 C216.3 -54.5 217.5 -52.1 214.2 -51.2 C210.9 -50.3 204.8 -50.1 199.2 -49.7 C193.6 -49.3 185.8 -48.3 180.6 -48.7 C175.4 -49.1 171.5 -54.5 168.1 -52.3 C164.7 -50.1 161.9 -39.8 160.3 -35.7 C158.8 -31.7 158.8 -31.4 158.8 -28.0 C158.8 -24.6 162.9 -18.0 160.3 -15.0 C157.7 -12.0 146.3 -13.8 143.2 -9.9 C140.1 -6.0 141.3 3.7 141.7 8.2 C142.1 12.7 145.7 12.9 145.7 17.0 C145.7 21.1 144.3 27.8 141.7 32.6 C139.1 37.4 129.6 42.3 130.1 46.0 C130.6 49.7 140.9 52.2 144.8 54.8 C148.7 57.4 152.7 58.0 153.5 61.5 C154.3 65.0 149.3 72.3 149.4 75.5 C149.5 78.7 154.3 77.2 154.1 80.7 C153.8 84.2 149.7 89.7 147.9 96.2 C146.1 102.7 142.9 116.7 143.2 119.5 C143.4 122.3 147.3 117.2 149.4 113.3 C151.5 109.4 152.6 99.9 155.7 96.2 C158.8 92.5 164.7 92.7 168.1 91.0 C171.5 89.3 175.2 85.4 175.9 85.8 C176.6 86.2 171.6 89.4 172.2 93.6 C172.8 97.8 179.5 106.4 179.6 111.2 C179.7 116.0 174.4 117.3 172.5 122.6 C170.6 127.8 168.1 137.5 168.1 142.7 C168.1 147.9 169.7 153.6 172.5 153.6 C175.3 153.6 181.0 144.2 185.2 142.7 C189.4 141.1 192.8 145.2 197.7 144.3 C202.6 143.5 209.6 138.7 214.8 137.6 C220.0 136.5 228.8 135.6 228.8 137.6 C228.8 139.6 217.9 145.5 214.8 149.5 C211.8 153.5 209.1 155.9 210.5 161.4 C211.9 166.9 219.1 179.4 223.2 182.6 C227.3 185.8 234.1 178.3 235.0 180.5 C235.9 182.7 229.6 191.9 228.8 196.0 C228.0 200.1 230.4 201.4 230.4 204.8 C230.4 208.2 229.8 214.4 228.8 216.7 C227.8 219.0 228.2 218.0 224.2 218.8 C220.1 219.6 210.7 221.8 204.5 221.4 C198.3 221.1 191.2 216.5 186.8 216.7 C182.4 216.9 178.6 220.1 178.1 222.4 C177.6 224.7 184.2 226.3 183.7 230.7 C183.2 235.1 174.5 246.5 175.0 248.8 C175.5 251.1 183.0 244.0 186.8 244.7 C190.6 245.4 196.0 249.0 197.7 252.9 C199.4 256.9 200.0 263.0 196.8 268.4 C193.6 273.8 184.7 280.3 178.4 285.0 C172.1 289.7 160.8 292.9 158.8 296.4 C156.8 299.8 163.5 303.9 166.6 305.7 C169.7 307.5 173.6 306.1 177.5 307.2 C181.4 308.3 186.0 311.8 189.9 312.4 C193.8 313.0 194.9 309.9 200.8 310.9 C206.7 311.9 218.6 318.6 225.1 318.6 C231.6 318.6 238.6 310.5 239.7 310.9 C240.8 311.3 233.4 318.9 231.9 321.2 C230.4 323.5 233.2 323.2 230.4 324.8 C227.6 326.4 219.1 330.1 214.8 331.0 C210.5 331.9 209.8 328.4 204.5 330.0 C199.2 331.6 188.4 334.9 182.7 340.9 C176.9 346.8 172.8 360.5 170.0 365.7 C167.2 370.9 168.4 369.0 165.6 371.9 C162.8 374.8 156.4 379.7 153.2 382.8 C150.0 385.9 144.9 388.4 146.3 390.5Z M94.3 115.3 C91.0 115.1 90.9 119.0 86.2 121.0 C81.5 123.0 70.5 123.6 66.0 127.2 C61.5 130.8 62.1 138.8 59.2 142.7 C56.4 146.6 47.9 148.3 48.9 150.5 C49.9 152.7 64.2 152.0 65.4 155.7 C66.6 159.4 61.7 170.1 56.0 172.7 C50.3 175.3 38.4 171.0 31.1 171.2 C23.9 171.4 16.6 170.8 12.5 173.8 C8.3 176.8 4.1 185.4 6.2 189.3 C8.3 193.2 24.4 193.7 24.9 197.1 C25.4 200.5 12.6 206.6 9.3 210.0 C6.0 213.4 2.7 215.5 5.3 217.8 C7.9 220.1 18.8 222.7 24.9 224.0 C31.0 225.3 40.5 224.2 42.0 225.5 C43.5 226.8 36.5 228.2 34.2 231.7 C31.9 235.1 31.3 241.3 28.0 246.2 C24.7 251.1 16.8 257.3 14.6 261.2 C12.4 265.1 17.4 265.5 14.6 269.5 C11.8 273.5 -1.1 279.8 -2.5 285.0 C-3.9 290.2 2.8 294.9 6.2 300.5 C9.6 306.1 12.9 316.0 18.1 318.6 C23.3 321.2 29.5 319.0 37.4 316.0 C45.3 313.0 58.4 304.4 65.4 300.5 C72.4 296.6 72.7 295.7 79.4 292.8 C86.1 289.9 98.1 285.3 105.8 283.4 C113.5 281.5 121.4 285.4 125.8 281.4 C130.2 277.3 130.4 266.1 132.3 259.1 C134.2 252.1 137.0 246.0 137.0 239.5 C137.0 233.0 133.6 226.7 132.3 220.3 C131.0 213.9 128.7 207.2 129.2 201.2 C129.7 195.2 132.3 188.4 135.4 184.1 C138.5 179.8 145.1 179.2 147.9 175.3 C150.8 171.4 153.0 164.9 152.5 160.8 C152.0 156.7 146.1 153.5 144.8 150.5 C143.5 147.5 146.1 147.2 144.8 142.7 C143.5 138.2 141.7 126.6 137.0 123.6 C132.3 120.6 121.9 124.9 116.7 124.6 C111.5 124.3 109.5 123.5 105.8 122.0 C102.1 120.5 97.6 115.5 94.3 115.3Z M821.9 600.6 C730.6 672.2 367.9 607.5 274.0 600.6 C180.1 593.7 261.5 570.0 258.4 559.2 C255.3 548.4 258.9 541.9 255.3 535.9 C251.7 529.9 241.3 525.1 236.6 523.0 C231.9 520.9 230.4 524.7 227.3 523.0 C224.2 521.3 224.5 515.2 217.9 512.6 C211.3 510.0 194.7 510.3 187.7 507.4 C180.7 504.5 176.3 499.3 175.9 495.0 C175.5 490.7 184.4 484.7 185.2 481.6 C186.0 478.5 182.1 478.8 180.6 476.4 C179.1 474.0 172.7 470.0 175.9 467.1 C179.1 464.2 190.8 461.6 199.9 459.3 C209.0 457.0 222.7 452.0 230.4 453.1 C238.1 454.2 240.8 464.4 245.9 466.1 C251.0 467.8 255.7 463.8 260.9 463.5 C266.1 463.2 274.9 466.2 277.1 464.5 C279.3 462.8 275.8 459.7 274.0 453.1 C272.2 446.5 268.0 432.2 266.2 424.7 C264.4 417.2 261.9 410.3 263.1 408.1 C264.3 405.9 269.8 411.3 273.3 411.7 C276.8 412.1 281.5 408.4 284.2 410.7 C286.9 413.0 284.5 422.7 289.5 425.7 C294.5 428.7 308.2 429.7 314.4 428.8 C320.6 427.9 323.4 424.3 326.9 420.5 C330.4 416.7 330.2 409.9 335.3 406.0 C340.4 402.1 351.0 401.1 357.4 397.3 C363.8 393.5 370.9 390.1 373.6 383.3 C376.3 376.5 372.3 362.9 373.6 356.4 C374.9 349.8 377.5 346.9 381.4 344.0 C385.3 341.1 391.3 341.6 396.9 339.3 C402.4 337.0 410.3 332.4 414.7 330.0 C419.1 327.6 419.9 326.3 423.4 324.8 C426.9 323.3 434.5 323.1 435.8 321.2 C437.1 319.3 429.6 316.5 431.2 313.5 C432.8 310.5 441.8 307.0 445.2 303.1 C448.6 299.2 449.6 293.2 451.4 290.2 C453.2 287.2 453.8 289.0 456.1 285.0 C458.4 281.0 462.8 273.7 465.4 266.4 C468.0 259.1 468.8 245.2 471.7 241.0 C474.6 236.8 479.1 244.9 482.5 241.0 C485.9 237.1 484.6 222.1 491.9 217.8 C499.2 213.5 517.8 214.3 526.1 215.2 C534.4 216.0 537.6 224.9 541.7 222.9 C545.9 220.9 545.8 206.8 551.0 203.3 C556.2 199.9 568.6 200.2 572.8 202.2 C576.9 204.2 573.0 213.9 575.9 215.2 C578.8 216.5 586.9 213.6 590.0 210.0 C593.1 206.4 592.3 196.4 594.6 193.4 C596.9 190.4 603.2 194.1 604.0 191.9 C604.8 189.7 599.3 185.0 599.3 180.0 C599.3 175.0 605.3 168.5 604.0 161.9 C602.7 155.3 594.4 148.7 591.5 140.2 C588.6 131.7 589.5 116.4 586.8 110.7 C584.1 105.0 576.8 111.4 575.3 106.0 C573.8 100.6 576.9 87.9 577.5 78.1 C578.1 68.3 576.8 55.8 579.1 47.0 C581.4 38.2 582.4 33.0 591.5 25.3 C600.6 17.6 623.1 5.8 633.5 0.5 C643.9 -4.8 650.7 -7.6 653.8 -6.2 C656.9 -4.8 653.8 1.6 652.2 8.8 C650.6 16.0 645.7 28.6 644.4 36.7 C643.1 44.8 641.0 53.1 644.4 57.4 C647.8 61.7 665.2 58.3 664.7 62.6 C664.2 66.9 647.5 77.3 641.3 83.3 C635.1 89.3 629.6 94.1 627.3 98.8 C625.0 103.5 628.8 104.1 627.3 111.7 C625.8 119.3 615.9 135.2 618.0 144.3 C620.1 153.4 632.3 158.9 639.8 166.0 C647.3 173.1 656.4 182.8 663.1 186.7 C669.8 190.6 674.0 190.9 680.2 189.3 C686.4 187.8 695.0 181.9 700.5 177.4 C706.0 172.9 706.2 166.0 712.9 162.4 C719.6 158.8 732.1 151.6 740.9 155.7 C749.7 159.8 757.5 182.4 765.8 186.7 C774.1 191.0 781.4 184.1 790.8 181.5 C800.1 178.9 816.7 101.3 821.9 171.2 C827.1 241.1 913.2 529.0 821.9 600.6Z M625.8 109.1 C628.9 105.5 638.7 101.2 644.4 102.9 C650.1 104.6 658.4 114.6 660.0 119.5 C661.6 124.4 657.9 130.2 653.8 132.4 C649.6 134.6 639.8 133.7 635.1 132.4 C630.4 131.1 627.3 128.5 625.8 124.6 C624.2 120.7 622.7 112.7 625.8 109.1Z M669.3 98.8 C672.4 92.9 683.3 87.3 691.1 84.3 C698.9 81.3 711.9 77.8 716.0 80.7 C720.1 83.6 718.1 95.8 716.0 101.4 C713.9 107.0 708.8 110.0 703.6 114.3 C698.4 118.6 690.1 126.3 684.9 127.2 C679.7 128.1 675.1 124.2 672.5 119.5 C669.9 114.8 666.2 104.7 669.3 98.8Z M479.4 -123.7 C451.9 -119.4 485.7 -106.8 488.8 -97.8 C491.9 -88.8 494.5 -78.5 498.1 -69.4 C501.7 -60.4 503.1 -51.9 510.6 -43.5 C518.1 -35.1 532.9 -21.8 543.3 -19.2 C553.7 -16.6 560.1 -20.1 572.8 -28.0 C585.5 -35.9 609.1 -59.5 619.5 -66.8 C629.9 -74.1 629.9 -68.5 635.1 -71.9 C640.3 -75.4 647.6 -78.9 650.7 -87.5 C653.8 -96.1 682.3 -117.7 653.8 -123.7 C625.2 -129.7 506.9 -128.0 479.4 -123.7Z M666.2 -123.7 C641.0 -114.7 669.9 -83.2 670.9 -69.4 C671.9 -55.6 668.9 -51.7 672.5 -40.9 C676.1 -30.1 684.2 -19.8 692.7 -4.7 C701.2 10.4 719.4 35.4 723.8 49.6 C728.2 63.8 718.4 71.7 719.2 80.7 C720.0 89.8 727.5 98.1 728.5 103.9 C729.5 109.7 719.2 113.6 725.4 115.3 C731.6 117.0 758.3 116.2 765.8 114.3 C773.3 112.4 770.0 109.1 770.5 103.9 C771.0 98.7 760.4 88.5 769.0 83.3 C777.6 78.1 813.1 107.4 821.9 72.9 C830.7 38.4 847.8 -90.9 821.9 -123.7 C796.0 -156.5 691.4 -132.8 666.2 -123.7Z M217.9 -64.2 C220.5 -61.6 233.2 -62.1 236.6 -64.2 C240.0 -66.3 240.8 -74.5 238.2 -77.1 C235.6 -79.7 224.4 -81.8 221.0 -79.7 C217.6 -77.6 215.3 -66.8 217.9 -64.2Z M275.5 358.5 C276.0 357.5 287.7 355.7 289.5 356.4 C291.3 357.1 288.7 362.2 286.4 362.6 C284.1 363.0 275.0 359.5 275.5 358.5Z M174.3 183.6 C176.4 183.2 186.2 176.7 188.3 173.8 C190.4 170.9 188.9 165.6 186.8 166.0 C184.7 166.4 178.0 173.5 175.9 176.4 C173.8 179.3 172.2 184.0 174.3 183.6Z" fill="url(#rsLandG)" stroke="#B08A45" strokeOpacity="0.45" strokeWidth="0.9" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
                      </svg>
                    </div>
                  </div>
                  <div className="rs-cam">
                    <svg width="660" height="570" viewBox="0 0 660 570" style={{ position: "absolute", left: "0", top: "0" }}>
                      <defs>
                        <linearGradient id="rsG" x1="0" y1="0" x2="1" y2="0">
                          <stop offset="0" stopColor="#9C6B43" />
                          <stop offset="0.5" stopColor="#E6C987" />
                          <stop offset="1" stopColor="#B08A45" />
                        </linearGradient>
                      </defs>
                      <path d="M594.0 387.9 Q507.0 357.8 476.3 271.0" fill="none" stroke="url(#rsG)" strokeWidth="2" strokeLinecap="round" strokeDasharray="172 212" style={{ strokeDashoffset: "calc(172px * (1 - var(--rmk0,0)))", strokeWidth: "calc(2px / var(--rmz,1))", opacity: v.ra0p, transition: "opacity .6s ease" }} />
                      <path d="M476.3 271.0 Q311.0 188.3 128.9 220.3" fill="none" stroke="url(#rsG)" strokeWidth="2" strokeLinecap="round" strokeDasharray="357 397" style={{ strokeDashoffset: "calc(357px * (1 - var(--rmk1,0)))", strokeWidth: "calc(2px / var(--rmz,1))", opacity: v.ra1p, transition: "opacity .6s ease" }} />
                      <path d="M128.9 220.3 Q208.2 300.1 319.7 315.5" fill="none" stroke="url(#rsG)" strokeWidth="2" strokeLinecap="round" strokeDasharray="217 257" style={{ strokeDashoffset: "calc(217px * (1 - var(--rmk2,0)))", strokeWidth: "calc(2px / var(--rmz,1))", opacity: v.ra2p, transition: "opacity .6s ease" }} />
                    </svg>
                    <span className="rs-dot" aria-hidden="true" style={{ offsetPath: "path('M594.0 387.9 Q507.0 357.8 476.3 271.0')", offsetDistance: "calc(var(--rmk0,0) * 100%)", opacity: "var(--rmd0,0)", transform: "scale(calc(1 / var(--rmz,1)))" }}>
                    </span>
                    <span className="rs-dot" aria-hidden="true" style={{ offsetPath: "path('M476.3 271.0 Q311.0 188.3 128.9 220.3')", offsetDistance: "calc(var(--rmk1,0) * 100%)", opacity: "var(--rmd1,0)", transform: "scale(calc(1 / var(--rmz,1)))" }}>
                    </span>
                    <span className="rs-dot" aria-hidden="true" style={{ offsetPath: "path('M128.9 220.3 Q208.2 300.1 319.7 315.5')", offsetDistance: "calc(var(--rmk2,0) * 100%)", opacity: "var(--rmd2,0)", transform: "scale(calc(1 / var(--rmz,1)))" }}>
                    </span>
                  </div>
                </div>
                <div style={{ position: "absolute", inset: "0", borderRadius: "30px", overflow: "hidden", zIndex: "3" }}>
                  <div className="rpin lf" data-s={v.rpF} style={{ left: "0", top: "0", transform: "translate(calc(330px + (594.0 - var(--rmx,330)) * var(--rmz,1) * 1px),calc(285px + (387.9 - var(--rmy,285)) * var(--rmz,1) * 1px))" }}>
                    <span className="rp-ring">
                    </span>
                    <span className="rp-core">
                    </span>
                    <span className="rp-lab">FRANKFURT</span>
                    <span className="rp-tag rp-held">LegalNote joins · audio only</span>
                    <span className="rp-tag rp-del">Copy deleted</span>
                  </div>
                  <div className="rpin" data-s={v.rpA} style={{ left: "0", top: "0", transform: "translate(calc(330px + (476.3 - var(--rmx,330)) * var(--rmz,1) * 1px),calc(285px + (271.0 - var(--rmy,285)) * var(--rmz,1) * 1px))" }}>
                    <span className="rp-ring">
                    </span>
                    <span className="rp-core">
                    </span>
                    <span className="rp-lab">AMSTERDAM</span>
                    <span className="rp-tag rp-held">Audio · 7 days</span>
                    <span className="rp-tag rp-del">Audio deleted, day 7</span>
                  </div>
                  <div className="rpin lf" data-s={v.rpD} style={{ left: "0", top: "0", transform: "translate(calc(330px + (128.9 - var(--rmx,330)) * var(--rmz,1) * 1px),calc(285px + (220.3 - var(--rmy,285)) * var(--rmz,1) * 1px))" }}>
                    <span className="rp-ring">
                    </span>
                    <span className="rp-core">
                    </span>
                    <span className="rp-lab">DUBLIN</span>
                    <span className="rp-tag rp-held">Transcription</span>
                    <span className="rp-tag rp-del">Copy deleted</span>
                  </div>
                  <div className="rpin" data-s={v.rpL} style={{ left: "0", top: "0", transform: "translate(calc(330px + (319.7 - var(--rmx,330)) * var(--rmz,1) * 1px),calc(285px + (315.5 - var(--rmy,285)) * var(--rmz,1) * 1px))" }}>
                    <span className="rp-ring">
                    </span>
                    <span className="rp-core">
                    </span>
                    <span className="rp-lab">LONDON</span>
                    <span className="rp-tag rp-held">Transcript and note</span>
                    <span className="rp-tag rp-del">
                    </span>
                    <span className="rp-tag rp-con">Consent record, sealed</span>
                  </div>
                </div>
                <div style={{ position: "absolute", left: "24px", right: "24px", bottom: "22px", display: "flex", justifyContent: "center", opacity: v.rso, transform: `translateY(${v.rsy})`, transition: "opacity .6s ease,transform .6s ease" }}>
                  <div className="mono lv-pill" style={{ display: "flex", alignItems: "center", gap: "18px", padding: "11px 22px", borderRadius: "999px", background: "rgba(255,252,246,0.86)", boxShadow: "inset 0 0 0 1px rgba(176,138,69,0.35),0 8px 20px -10px rgba(70,45,25,0.35)", fontSize: "11.5px", letterSpacing: "0.08em", color: "var(--lv-5E4C3E,#5E4C3E)", whiteSpace: "nowrap" }}>
                    <span><span style={{ color: "var(--lv-9C6B43,#9C6B43)" }}>KEPT</span> · London</span>
                    <span style={{ width: "4px", height: "4px", borderRadius: "50%", background: "#B08A45" }}>
                    </span>
                    <span><span style={{ color: "var(--lv-9C6B43,#9C6B43)" }}>DELETED</span> · Frankfurt, Dublin, Amsterdam after 7 days</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
      <section id="cmp-sec" className="sec" data-cm={v.cmMode} style={{ height: "calc(700px + var(--cmx))" }}>
        <div id="cmp-pin" style={{ position: "sticky", top: v.cmTop, height: "700px", paddingTop: "40px", boxSizing: "border-box", transform: `scale(${v.cmSc})`, transformOrigin: "50% 0" }}>
          <div style={{ textAlign: "center", display: "flex", flexDirection: "column", gap: "14px", alignItems: "center" }}>
            <span className="cap">The difference</span>
            <h2 className="hd" style={{ fontSize: "60px", lineHeight: "1" }}>How LegalNote <em className="gilt">compares.</em></h2>
          </div>
          <div className="wg" style={{ marginTop: "40px", borderRadius: "32px" }}>
            <div className="gloss">
            </div>
            <div aria-hidden="true" style={{ position: "absolute", left: "304px", width: "184px", top: "0", bottom: "0", background: "rgba(230,201,135,0.18)" }}>
            </div>
            <div aria-hidden="true" className="mono" style={{ position: "absolute", left: "494px", width: "726px", top: "50%", transform: "translateY(-50%)", textAlign: "center", fontSize: "11.5px", letterSpacing: "0.2em", color: "var(--lv-9C6B43,#9C6B43)", opacity: "calc(1 - var(--cmp-p, 1) * 6)", zIndex: "3" }}>
              <span style={{ display: "inline-block", animation: "lnv2-cmpnudge 1.8s ease-in-out infinite" }}>← SCROLL TO COMPARE</span>
            </div>
            <div aria-hidden="true" style={{ position: "absolute", top: "-6px", bottom: "-6px", width: "18px", left: "calc(482px + (1 - var(--cmp-p, 1)) * 744px)", zIndex: "4", opacity: "clamp(0, (1 - var(--cmp-p, 1)) * 14, 1)", pointerEvents: "none" }}>
              <div style={{ position: "absolute", inset: "6px 0", borderRadius: "9px", background: "linear-gradient(90deg,#6E4528 0%,#B4824F 22%,#F2D9A8 48%,#C99A5C 70%,#6E4528 100%)", boxShadow: "10px 0 18px -4px rgba(70,45,25,0.35),-2px 0 6px rgba(70,45,25,0.2)" }}>
              </div>
              <div style={{ position: "absolute", left: "-3px", right: "-3px", top: "0", height: "12px", borderRadius: "6px", background: "radial-gradient(130% 160% at 30% 0%,#FFF6DA 0%,#EBCB82 34%,#C29A52 70%,#9A7230 100%)", boxShadow: "0 2px 4px rgba(70,45,25,0.35)" }}>
              </div>
              <div style={{ position: "absolute", left: "-3px", right: "-3px", bottom: "0", height: "12px", borderRadius: "6px", background: "radial-gradient(130% 160% at 30% 0%,#FFF6DA 0%,#EBCB82 34%,#C29A52 70%,#9A7230 100%)", boxShadow: "0 2px 4px rgba(70,45,25,0.35)" }}>
              </div>
            </div>
            <div style={{ position: "relative", display: "grid", gridTemplateColumns: "270px 172px repeat(5,minmax(0,1fr))", columnGap: "12px", alignItems: "center", height: "64px", padding: "0 28px", borderBottom: "1px solid rgba(176,138,69,0.3)" }}>
              <span className="cap" style={{ fontSize: "10px", letterSpacing: "0.18em" }}>What a regulated firm needs</span>
              <img src="/assets/landing/logo.png" alt="LegalNote" style={{ height: "27px", width: "auto", justifySelf: "center", mixBlendMode: "multiply", opacity: "0.9" }} />
              <span className="cmpc" style={{ "--i": "0", justifySelf: "stretch", display: "flex", justifyContent: "center", alignItems: "center" } as CSSProperties}>
                <span style={{ display: "flex", alignItems: "center", gap: "7px" }}>
                  <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "1px", lineHeight: "1.2" }}>
                    <span style={{ fontSize: "13px", fontWeight: "600", color: "var(--lv-2E221B,#2E221B)", whiteSpace: "nowrap" }}>Teams Copilot</span>
                    <span className="lv-subline" style={{ fontSize: "11px", fontWeight: "500", color: "var(--lv-9C6B43,#9C6B43)", whiteSpace: "nowrap" }}>Now with Claude</span>
                  </span>
                </span>
              </span>
              <span className="cmpc" style={{ "--i": "1", justifySelf: "stretch", display: "flex", justifyContent: "center", alignItems: "center" } as CSSProperties}>
                <img src="/assets/landing/otter.svg" alt="Otter" style={{ height: "20px", width: "auto", maxWidth: "100%" }} />
              </span>
              <span className="cmpc" style={{ "--i": "2", justifySelf: "stretch", display: "flex", justifyContent: "center", alignItems: "center" } as CSSProperties}>
                <img src="/assets/landing/fireflies.svg" alt="Fireflies" style={{ height: "21px", width: "auto", maxWidth: "100%" }} />
              </span>
              <span className="cmpc" style={{ "--i": "3", justifySelf: "stretch", display: "flex", justifyContent: "center", alignItems: "center" } as CSSProperties}>
                <img src="/assets/landing/fathom.svg" alt="Fathom" style={{ height: "15px", width: "auto", maxWidth: "100%" }} />
              </span>
              <span className="cmpc" style={{ "--i": "4", justifySelf: "stretch", display: "flex", justifyContent: "center", alignItems: "center" } as CSSProperties}>
                <img src="/assets/landing/granola.svg" alt="Granola" style={{ height: "19px", width: "auto", maxWidth: "100%" }} />
              </span>
            </div>
            {v.compare.map((r: any, ri: number) => (
              <Fragment key={ri}>
                <div style={{ position: "relative", display: "grid", gridTemplateColumns: "270px 172px repeat(5,minmax(0,1fr))", columnGap: "12px", alignItems: "center", height: "62px", padding: "0 28px", borderBottom: "1px solid rgba(176,138,69,0.14)" }}>
                  <span style={{ fontSize: "15px", lineHeight: "1.3", fontWeight: "500", color: "var(--lv-2E221B,#2E221B)" }}>{r.f}</span>
                  <span style={{ justifySelf: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: "5px" }}>
                    <span className="chk" style={{ width: "18px", height: "18px" }}>
                      <svg aria-hidden="true" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#2E221B" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M5 12l5 5 9-10" />
                      </svg>
                    </span>
                    <span style={{ fontSize: "12px", lineHeight: "1.2", fontWeight: "600", color: "var(--lv-3A2B21,#3A2B21)", whiteSpace: "nowrap" }}>{r.l}</span>
                  </span>
                  <span className="cmpc" style={{ "--i": "0", justifySelf: "stretch", display: "flex", flexDirection: "column", alignItems: "center", gap: "5px" } as CSSProperties}>
                    <span aria-hidden="true" style={{ position: "relative", width: "18px", height: "18px", borderRadius: "50%", boxSizing: "border-box", border: `1.5px solid ${r.eBd}`, background: r.eBg }}>
                      <span style={{ position: "absolute", left: "4px", right: "4px", top: "7px", height: "1.5px", borderRadius: "1px", background: "rgba(110,90,74,0.45)", opacity: r.eDs }}>
                      </span>
                    </span>
                    <span style={{ fontSize: "11.5px", lineHeight: "1.2", color: "var(--lv-6E5A4A,#6E5A4A)", textAlign: "center", whiteSpace: "nowrap" }}>{r.eT}</span>
                  </span>
                  <span className="cmpc" style={{ "--i": "1", justifySelf: "stretch", display: "flex", flexDirection: "column", alignItems: "center", gap: "5px" } as CSSProperties}>
                    <span aria-hidden="true" style={{ position: "relative", width: "18px", height: "18px", borderRadius: "50%", boxSizing: "border-box", border: `1.5px solid ${r.aBd}`, background: r.aBg }}>
                      <span style={{ position: "absolute", left: "4px", right: "4px", top: "7px", height: "1.5px", borderRadius: "1px", background: "rgba(110,90,74,0.45)", opacity: r.aDs }}>
                      </span>
                    </span>
                    <span style={{ fontSize: "11.5px", lineHeight: "1.2", color: "var(--lv-6E5A4A,#6E5A4A)", textAlign: "center", whiteSpace: "nowrap" }}>{r.aT}</span>
                  </span>
                  <span className="cmpc" style={{ "--i": "2", justifySelf: "stretch", display: "flex", flexDirection: "column", alignItems: "center", gap: "5px" } as CSSProperties}>
                    <span aria-hidden="true" style={{ position: "relative", width: "18px", height: "18px", borderRadius: "50%", boxSizing: "border-box", border: `1.5px solid ${r.bBd}`, background: r.bBg }}>
                      <span style={{ position: "absolute", left: "4px", right: "4px", top: "7px", height: "1.5px", borderRadius: "1px", background: "rgba(110,90,74,0.45)", opacity: r.bDs }}>
                      </span>
                    </span>
                    <span style={{ fontSize: "11.5px", lineHeight: "1.2", color: "var(--lv-6E5A4A,#6E5A4A)", textAlign: "center", whiteSpace: "nowrap" }}>{r.bT}</span>
                  </span>
                  <span className="cmpc" style={{ "--i": "3", justifySelf: "stretch", display: "flex", flexDirection: "column", alignItems: "center", gap: "5px" } as CSSProperties}>
                    <span aria-hidden="true" style={{ position: "relative", width: "18px", height: "18px", borderRadius: "50%", boxSizing: "border-box", border: `1.5px solid ${r.cBd}`, background: r.cBg }}>
                      <span style={{ position: "absolute", left: "4px", right: "4px", top: "7px", height: "1.5px", borderRadius: "1px", background: "rgba(110,90,74,0.45)", opacity: r.cDs }}>
                      </span>
                    </span>
                    <span style={{ fontSize: "11.5px", lineHeight: "1.2", color: "var(--lv-6E5A4A,#6E5A4A)", textAlign: "center", whiteSpace: "nowrap" }}>{r.cT}</span>
                  </span>
                  <span className="cmpc" style={{ "--i": "4", justifySelf: "stretch", display: "flex", flexDirection: "column", alignItems: "center", gap: "5px" } as CSSProperties}>
                    <span aria-hidden="true" style={{ position: "relative", width: "18px", height: "18px", borderRadius: "50%", boxSizing: "border-box", border: `1.5px solid ${r.dBd}`, background: r.dBg }}>
                      <span style={{ position: "absolute", left: "4px", right: "4px", top: "7px", height: "1.5px", borderRadius: "1px", background: "rgba(110,90,74,0.45)", opacity: r.dDs }}>
                      </span>
                    </span>
                    <span style={{ fontSize: "11.5px", lineHeight: "1.2", color: "var(--lv-6E5A4A,#6E5A4A)", textAlign: "center", whiteSpace: "nowrap" }}>{r.dT}</span>
                  </span>
                </div>
              </Fragment>
            ))}
          </div>
          <div style={{ display: "flex", justifyContent: "center", gap: "28px", marginTop: "18px", fontSize: "12.5px", color: "var(--lv-5E4C3E,#5E4C3E)" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}><span className="chk" style={{ width: "18px", height: "18px" }}>
  <svg aria-hidden="true" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#2E221B" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 12l5 5 9-10" />
  </svg>
</span>Built in</span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}><span style={{ width: "18px", height: "18px", borderRadius: "50%", boxSizing: "border-box", border: "1.5px solid #B08A45", background: "linear-gradient(90deg,#D9B870 50%,rgba(255,253,248,0.9) 50%)" }}>
</span>Partly, or on some plans</span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}><span style={{ position: "relative", width: "18px", height: "18px", borderRadius: "50%", boxSizing: "border-box", border: "1.5px solid rgba(110,90,74,0.3)" }}>
  <span style={{ position: "absolute", left: "4px", right: "4px", top: "6.75px", height: "1.5px", background: "rgba(110,90,74,0.45)" }}>
  </span>
</span>Not found</span>
          </div>
          <p style={{ margin: "10px auto 0", maxWidth: "900px", textAlign: "center", fontSize: "11.5px", lineHeight: "1.5", color: "var(--lv-8A6A4E,#8A6A4E)" }}>From public vendor documents, checked November 2026. “Not found” means not seen in those documents. *Transcription and note generation; see our privacy policy for sign-in, billing and messaging.</p>
        </div>
      </section>
      <section id="pricing" className="sec" style={{ height: "620px", paddingTop: "40px" }}>
        <div style={{ textAlign: "center", display: "flex", flexDirection: "column", gap: "12px", alignItems: "center" }}>
          <span className="cap">Pricing</span>
          <h2 className="hd" style={{ fontSize: "54px", lineHeight: "1.04" }}>One price, <em className="gilt">every fee earner.</em></h2>
        </div>
        <div className="wg" style={{ margin: "40px auto 0", width: "1100px", height: "400px", borderRadius: "32px", display: "grid", gridTemplateColumns: "440px 1fr", boxSizing: "border-box" }}>
          <div style={{ position: "relative", padding: "44px 48px", display: "flex", flexDirection: "column", justifyContent: "space-between", borderRight: "1px solid rgba(176,138,69,0.28)", background: "linear-gradient(180deg,rgba(230,201,135,0.16),rgba(230,201,135,0.04))" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
              <span className="cap" style={{ color: "var(--lv-9C6B43,#9C6B43)" }}>Every firm · one price</span>
              <div style={{ display: "flex", alignItems: "flex-end", gap: "12px" }}>
                <span style={{ fontFamily: "'Gloock',Georgia,serif", fontSize: "96px", lineHeight: "0.9", color: "var(--lv-2E221B,#2E221B)", letterSpacing: "-0.02em" }}>£149</span>
                <span style={{ fontSize: "15px", lineHeight: "1.35", color: "var(--lv-6E5A4A,#6E5A4A)", paddingBottom: "8px" }}>per fee earner<br />per month</span>
              </div>
              <p className="p" style={{ fontSize: "15.5px", lineHeight: "1.6", maxWidth: "330px" }}>The same price for every firm, whatever its size. Add colleagues whenever you are ready.</p>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "22px" }}>
              <a href={v.startHref} data-nav="start" className="cta cog">Get started<span className="orb esp-orb">
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#E6C987" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
</span></a>
              <a href="/talk" style={{ fontSize: "15px", fontWeight: "600", color: "var(--lv-7A5C42,#7A5C42)", borderBottom: "1px solid rgba(176,138,69,0.5)", paddingBottom: "2px" }}>Book a demo</a>
            </div>
          </div>
          <div style={{ padding: "44px 52px", display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
              <span className="cap">Every seat includes</span>
              <ul style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column", gap: "13px" }}>
                <li style={{ display: "flex", gap: "14px", alignItems: "flex-start", fontSize: "16px", lineHeight: "1.45", color: "var(--lv-4E3E32,#4E3E32)" }}>
                  <span className="chk" aria-hidden="true" style={{ flex: "none", width: "20px", height: "20px" }}>
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#2E221B" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M5 12l5 5 9-10" />
                    </svg>
                  </span>
                  <span>Consent captured and sealed before every recording</span>
                </li>
                <li style={{ display: "flex", gap: "14px", alignItems: "flex-start", fontSize: "16px", lineHeight: "1.45", color: "var(--lv-4E3E32,#4E3E32)" }}>
                  <span className="chk" aria-hidden="true" style={{ flex: "none", width: "20px", height: "20px" }}>
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#2E221B" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M5 12l5 5 9-10" />
                    </svg>
                  </span>
                  <span>Attendance notes in legal register, ready to review and adopt</span>
                </li>
                <li style={{ display: "flex", gap: "14px", alignItems: "flex-start", fontSize: "16px", lineHeight: "1.45", color: "var(--lv-4E3E32,#4E3E32)" }}>
                  <span className="chk" aria-hidden="true" style={{ flex: "none", width: "20px", height: "20px" }}>
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#2E221B" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M5 12l5 5 9-10" />
                    </svg>
                  </span>
                  <span>Advice without its reasoning flagged before it goes on file</span>
                </li>
                <li style={{ display: "flex", gap: "14px", alignItems: "flex-start", fontSize: "16px", lineHeight: "1.45", color: "var(--lv-4E3E32,#4E3E32)" }}>
                  <span className="chk" aria-hidden="true" style={{ flex: "none", width: "20px", height: "20px" }}>
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#2E221B" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M5 12l5 5 9-10" />
                    </svg>
                  </span>
                  <span>Tamper-evident audit trail on every matter</span>
                </li>
                <li style={{ display: "flex", gap: "14px", alignItems: "flex-start", fontSize: "16px", lineHeight: "1.45", color: "var(--lv-4E3E32,#4E3E32)" }}>
                  <span className="chk" aria-hidden="true" style={{ flex: "none", width: "20px", height: "20px" }}>
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#2E221B" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M5 12l5 5 9-10" />
                    </svg>
                  </span>
                  <span>Stored and processed in UK and EU data centres</span>
                </li>
                <li style={{ display: "flex", gap: "14px", alignItems: "flex-start", fontSize: "16px", lineHeight: "1.45", color: "var(--lv-4E3E32,#4E3E32)" }}>
                  <span className="chk" aria-hidden="true" style={{ flex: "none", width: "20px", height: "20px" }}>
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#2E221B" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M5 12l5 5 9-10" />
                    </svg>
                  </span>
                  <span>In the room, or on Teams, Zoom and Google Meet</span>
                </li>
              </ul>
            </div>
            <p style={{ margin: "0", fontSize: "12.5px", lineHeight: "1.55", color: "var(--lv-8A7766,#8A7766)" }}>Not right for your firm? Cancel in your first month for a full refund.</p>
          </div>
        </div>
      </section>
      <section className="sec" style={{ height: "600px", paddingTop: "60px" }}>
        <div className="lv-close" style={{ position: "relative", height: "480px", borderRadius: "40px", background: "linear-gradient(172deg,#FBF6EC 0%,#EDE2D1 100%)", boxShadow: "inset 0 2px 8px rgba(70,45,25,0.08),0 1px 0 #FFFFFF,0 60px 100px -40px rgba(70,45,25,0.4)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "26px", textAlign: "center" }}>
          <div aria-hidden="true" style={{ position: "absolute", inset: "16px", border: "1px solid rgba(176,138,69,0.42)", borderRadius: "28px" }}>
          </div>
          <div aria-hidden="true" style={{ position: "absolute", inset: "22px", border: "1px solid rgba(176,138,69,0.18)", borderRadius: "23px" }}>
          </div>
          <div style={{ position: "absolute", right: "64px", top: "52px", width: "104px", height: "104px", transform: "rotate(-10deg)" }}>
            <div className="medal" role="img" aria-label="LegalNote seal">
              <div className="medal-in">
                <svg aria-hidden="true" viewBox="0 0 100 100" style={{ position: "absolute", inset: "0", width: "100%", height: "100%" }}>
                  <defs>
                    <path id="mringF" d="M50,50 m-35,0 a35,35 0 1,1 70,0 a35,35 0 1,1 -70,0" />
                  </defs>
                  <text fontFamily="Inter Tight, sans-serif" fontSize="7.6" fontWeight="600" letterSpacing="1.6" fill="#E6C987" fillOpacity="0.9">
                    <textPath href="#mringF" data-nav="mringF" textLength="214">SEALED · TIMESTAMPED · LEGALNOTE ·</textPath>
                  </text>
                </svg>
                <span className="foilicon" style={{ position: "relative", width: "36px", height: "36px" }}>
                </span>
              </div>
              <div aria-hidden="true" className="medal-sheen">
              </div>
            </div>
          </div>
          <div className="press">
            <div role="img" aria-label="LegalNote" className="pressword" style={{ width: "200px", height: "48px" }}>
            </div>
          </div>
          <h2 className="hd" style={{ fontSize: "76px", lineHeight: "1" }}>Every meeting, <em className="gilt">on the file.</em></h2>
          <p className="p" style={{ maxWidth: "700px" }}>Contemporaneous attendance notes in legal register, ready for you to review and adopt.</p>
          <div style={{ display: "flex", alignItems: "center", gap: "24px" }}>
            <a href={v.startHref} data-nav="start" className="cta cog">Get started<span className="orb esp-orb">
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#E6C987" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
</span></a>
            <a href="/talk" className="cta cream">Book a demo<span className="orb esp-orb">
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#E6C987" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
</span></a>
          </div>
        </div>
      </section>
      <footer className="lv-light" style={{ position: "absolute", left: "0", right: "0", bottom: "0", height: "260px", boxSizing: "border-box", padding: "56px 96px 40px", background: "radial-gradient(ellipse at 80% 0%,#4A3828 0%,#2A1F18 55%,#1A120D 100%)", display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
              <span className="glassb dk" aria-hidden="true" style={{ width: "52px", height: "52px", flex: "none" }}>
                <span className="foilicon" style={{ position: "relative", width: "24px", height: "24px" }}>
                </span>
                <span className="coinsheen">
                </span>
              </span>
              <div role="img" aria-label="LegalNote" className="foilword" style={{ width: "190px", height: "46px" }}>
              </div>
            </div>
            <span style={{ fontSize: "14px", color: "var(--lv-D8C9B6,#D8C9B6)", maxWidth: "320px", lineHeight: "1.6" }}>Contemporaneous attendance records for UK solicitors.</span>
          </div>
          <div style={{ display: "flex", gap: "64px", fontSize: "14px", color: "var(--lv-D8C9B6,#D8C9B6)" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <span className="cap" style={{ color: "var(--lv-B08A45,#B08A45)" }}>Product</span>
              <a href="#how" data-nav="how">How it works</a>
              <a href="#pricing" data-nav="pricing">Pricing</a>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <span className="cap" style={{ color: "var(--lv-B08A45,#B08A45)" }}>Trust</span>
              <a href="/security">Security</a>
              <a href="/dpa">DPA</a>
              <a href="/privacy">Privacy</a>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <span className="cap" style={{ color: "var(--lv-B08A45,#B08A45)" }}>Company</span>
              <a href="/talk">Contact</a>
              <a href="/terms">Terms</a>
            </div>
          </div>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", paddingTop: "20px", borderTop: "1px solid rgba(230,201,135,0.2)", fontSize: "12px", color: "var(--lv-A8988A,#A8988A)" }}>
          <span>LegalNote records and structures what was said. It does not provide legal advice.</span>
          <span>Stored and processed in UK and EU data centres · © 2026 LegalNote</span>
        </div>
      </footer>
    </div>
  );
}
