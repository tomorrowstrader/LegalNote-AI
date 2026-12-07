/* Scroll and timing logic for the desktop home page, ported from the MainV2 board's script.
 * The page is a 1440px canvas scaled to the window (CSS zoom). Scroll drives CSS custom properties
 * directly on the DOM (no re-render per frame); React state only changes at step boundaries. */
import { useLayoutEffect, useRef, useState } from "react";
import {
  STEPS, NARR, MOMENTS, COMPARE, compareRow, RS_STEPS, RS_HOLD, RS_PIN, CMP_HOLD, CMP_PIN, rsCam,
  CONV, CONV_TURNS, CONV_W, CONV_END, convY, convSpeak,
} from "./landingData";

type S = {
  pz: number; navOn: boolean; fbOn: boolean; fbt: number; step: number;
  rs: number; rst: number; rsc: number; rsStill: boolean;
  cmt: number; cmsc: number; cmStill: boolean;
  narr: boolean; narrCap: string;
};
const INIT: S = { pz: 1, navOn: false, fbOn: false, fbt: 800, step: 0, rs: 0, rst: 70, rsc: 1, rsStill: false, cmt: 70, cmsc: 1, cmStill: false, narr: false, narrCap: "" };

class Motion {
  state: S = { ...INIT };
  push: (s: S) => void;
  reduce = false;
  scroller: Element | null = null;
  timer = 0; rsRaf = 0; rsGlide = 0; moRaf = 0; narrRaf = 0;
  evSeen: boolean | undefined; flyLanded = false; narrOn = false;
  rsEl: Element | null = null; rsCur: number | null = null; rsTarget = 0; rsVel = 0; rsLast = 0; rsSetCam: ((v: Record<string, number>) => void) | null = null;
  moCur: number | null = null; moTgt: number | null = 0; moStill: boolean | undefined;
  audio: HTMLAudioElement | null = null;

  constructor(push: (s: S) => void) {
    this.push = push;
    // Size the canvas to the window before the first paint, so it never shows at the wrong scale and then snaps.
    if (typeof document !== "undefined") {
      const w = document.documentElement.clientWidth;
      this.state.pz = w >= 320 ? w / 1440 : 1;
    }
  }
  setState(p: Partial<S>) {
    let changed = false;
    for (const k in p) if ((this.state as any)[k] !== (p as any)[k]) { changed = true; break; }
    if (!changed) return;
    this.state = { ...this.state, ...p };
    this.push(this.state);
  }
  el() { return this.scroller || document.scrollingElement; }

  onFit = () => {
    const w = document.documentElement.clientWidth;
    this.setState({ pz: w >= 320 ? w / 1440 : 1 });
  };
  onScroll = () => {
    const el = document.scrollingElement;
    this.scroller = el;
    if (!el) return;
    this.setState({ navOn: el.scrollTop > 24 });
    this.onFloat(el); this.onFly(el); this.onEvidence(el); this.onRes(el); this.onCmp(el);
  };
  // the screen loop runs only while its window is on screen, and starts from consent each time it comes into view
  onEvidence = (el: Element) => {
    const box = document.getElementById("ev-stage");
    if (!box) return;
    const vh = el.clientHeight || window.innerHeight;
    const r = box.getBoundingClientRect();
    const y = r.top;
    const seen = el.scrollHeight <= vh + 1 || (this.flyLanded && y < vh * 0.8 && y + r.height > vh * 0.2);
    if (seen === this.evSeen) return;
    this.evSeen = seen;
    if (this.narrOn) { if (!seen) this.stopNarr(); return; }
    window.clearTimeout(this.timer);
    if (seen && !this.reduce) { this.setState({ step: 0 }); this.timer = window.setTimeout(this.tick, STEPS[0].d); }
  };
  tick = () => {
    if (this.narrOn) return;
    const next = (this.state.step + 1) % STEPS.length;
    this.setState({ step: next });
    this.timer = window.setTimeout(this.tick, STEPS[next].d);
  };
  // data residency: the stage pins while you scroll; RS_HOLD px of scroll step through the journey, backwards too
  onRes = (el: Element) => { this.rsEl = el; if (!this.rsRaf) this.rsRaf = requestAnimationFrame(() => { this.rsRaf = 0; if (this.rsEl) this.onResNow(this.rsEl); }); };
  onResNow = (el: Element) => {
    const wrap = document.getElementById("res-sec");
    if (!wrap) return;
    const pz = this.state.pz;
    const vh = el.clientHeight || window.innerHeight;
    const still = this.reduce || el.scrollHeight <= vh + 1;
    if (still !== this.state.rsStill) this.setState({ rsStill: still, rs: still ? 7 : 0 });
    const mapEl = document.getElementById("rs-map");
    const st = mapEl ? mapEl.style : document.documentElement.style;
    const NM: Record<string, string> = { cx: "rmx", cy: "rmy", cz: "rmz" };
    const setCam = (v: Record<string, number>) => { for (const key in v) st.setProperty("--" + (NM[key] || key.replace(/^rk/, "rmk").replace(/^rdo/, "rmd")), key === "cz" || key[0] === "r" ? v[key].toFixed(4) : v[key].toFixed(2)); };
    if (still) { cancelAnimationFrame(this.rsGlide); this.rsGlide = 0; this.rsCur = null; setCam(rsCam(null)); return; }
    // below the nav (70px), centred in what is left, scaled so the heading, list and map all show
    const room = vh / pz - 70;
    const rsc = Math.min(1, Math.max(0.6, (room - 12) / RS_PIN));
    const rst = Math.round(70 + Math.max(0, (room - RS_PIN * rsc) / 2 - 24)); // 24px above centre, never under the nav
    this.setState({ rst, rsc });
    const held = -wrap.getBoundingClientRect().top / pz + rst;
    const s = Math.min(7, Math.max(0, Math.floor((held / RS_HOLD) * 8)));
    this.setState({ rs: s });
    // ease towards the scroll position, so wheel notches and trackpad flicks become one glide
    this.rsTarget = Math.min(7.999, (held / RS_HOLD) * 8);
    this.rsSetCam = setCam;
    if (this.rsCur == null || Math.abs(this.rsTarget - this.rsCur) > 3) { this.rsCur = this.rsTarget; this.rsVel = 0; setCam(rsCam(this.rsCur)); }
    else if (!this.rsGlide) {
      this.rsLast = 0;
      // a critically damped spring: it eases in as well as out, so a wheel notch never starts the camera with a jolt
      const W = 7.5;
      const glide = (t: number) => {
        const dt = (this.rsLast ? Math.min(50, t - this.rsLast) : 16) / 1000; this.rsLast = t;
        const tgt = this.rsTarget; let cur = this.rsCur ?? tgt, vel = this.rsVel || 0;
        for (let i = 0; i < 4; i++) { const h = dt / 4; vel += ((tgt - cur) * W * W - 2 * W * vel) * h; cur += vel * h; }
        if (Math.abs(tgt - cur) < 0.0005 && Math.abs(vel) < 0.002) { cur = tgt; vel = 0; }
        this.rsCur = cur; this.rsVel = vel; this.rsSetCam?.(rsCam(Math.min(7.999, Math.max(-0.5, cur))));
        this.rsGlide = cur === tgt ? 0 : requestAnimationFrame(glide);
      };
      this.rsGlide = requestAnimationFrame(glide);
    }
  };
  // floating "Get started": appears once hero 1 has gone, hides while pricing or the final call to action is on screen
  onFloat = (el: Element) => {
    const pz = this.state.pz;
    const vh = el.clientHeight || window.innerHeight;
    const inView = (id: string) => { const n = document.getElementById(id); if (!n) return false; const r = n.getBoundingClientRect(); return r.top < vh * 0.92 && r.bottom > 0; };
    const pr = document.getElementById("pricing");
    const close = pr && pr.nextElementSibling;
    const closeOn = !!close && close.getBoundingClientRect().top < vh * 0.92;
    const on = el.scrollHeight > vh + 1 && el.scrollTop / pz > 760 && !inView("pricing") && !closeOn;
    this.setState({ fbOn: on, fbt: Math.round(vh / pz - 84) });
  };
  // comparison: the table pins and unrolls from right to left as you scroll, one supplier at a time
  onCmp = (el: Element) => {
    const sec = document.getElementById("cmp-sec");
    const root = document.querySelector<HTMLElement>(".lnv2");
    if (!sec || !root) return;
    const pz = this.state.pz;
    const vh = el.clientHeight || window.innerHeight;
    const still = this.reduce || el.scrollHeight <= vh + 1;
    if (still !== this.state.cmStill) this.setState({ cmStill: still });
    if (still) { root.style.setProperty("--cmp-p", "1"); return; }
    const room = vh / pz - 70;
    const cmsc = Math.min(1, Math.max(0.6, (room - 12) / CMP_PIN));
    const cmt = Math.round(70 + Math.max(0, (room - CMP_PIN * cmsc) / 2));
    this.setState({ cmt, cmsc });
    const held = -sec.getBoundingClientRect().top / pz + cmt;
    const p = Math.min(1, Math.max(0, (held - 140) / (CMP_HOLD - 280)));
    root.style.setProperty("--cmp-p", p.toFixed(4));
  };
  // hero 1 turns into the recording; scroll only sets a target and each frame eases towards it
  onFly = (el: Element) => {
    const box = document.getElementById("morph");
    if (!box) return;
    const pz = this.state.pz;
    const vh = el.clientHeight || window.innerHeight;
    const still = this.reduce || el.scrollHeight <= vh + 1;
    if (still !== this.moStill) { this.moStill = still; box.toggleAttribute("data-still", still); }
    if (still) { cancelAnimationFrame(this.moRaf); this.moRaf = 0; this.moCur = this.moTgt = null; this.moApply(box, null); this.flyLanded = true; return; }
    const held = -box.getBoundingClientRect().top / pz;
    this.moTgt = Math.min(1, Math.max(0, held / 3400));
    if (this.moCur === null) { this.moCur = this.moTgt; this.moApply(box, this.moCur); }
    if (!this.moRaf) this.moRaf = requestAnimationFrame(this.moStep);
    this.flyLanded = this.moTgt >= 0.97 || this.narrOn;
  };
  moStep = () => {
    this.moRaf = 0;
    const box = document.getElementById("morph");
    if (!box || this.moCur === null || this.moTgt === null) return;
    const d = this.moTgt - this.moCur;
    this.moCur = Math.abs(d) < 0.0005 ? this.moTgt : this.moCur + d * 0.14;
    this.moApply(box, this.moCur);
    if (this.moCur !== this.moTgt) this.moRaf = requestAnimationFrame(this.moStep);
  };
  // p 0 = hero 1, p 1 = the recording, over 3400px of held scroll
  moApply = (box: HTMLElement, p: number | null) => {
    const st = box.style;
    const V: Record<string, string> = {};
    const keys = ["hy","hrx","ho","hb","hp","by","bo","bb","ry","ro","wx","wy","wry","ws","wo","ersx","ero","ehy","ehrx","eho","ehb","epy","epo","eby","ebs","ebo","esx","esy","esry","ess","eso","ep","cvo","cvy","cd","cao","cbo","sbo","sbs","sbg","cbo2","cbs","cbg","nx","ny","no","eo2","ey2","mdo","mdy","mds","kp","pno","pny","prc","ppc","prd","tm","ts","crx","cry","crs","cro","crx2","cry2","crs2","cro2","sp","rlo","rls","psh","plo","gcol","nto","nty"];
    CONV_TURNS.forEach((_t, k) => keys.push("q" + k + "o", "q" + k + "y"));
    if (p === null) {
      keys.forEach((k) => st.removeProperty("--mo-" + k));
      const still: Record<string, string> = { cvo: "1", cd: "1", eo2: "1", mdo: "0", pno: "1", prc: "0", ppc: "1", prd: "1", cro: "0", cro2: "0", psh: "0", nto: "1", pny: "-112px" };
      for (const k in still) st.setProperty("--mo-" + k, still[k]);
      return;
    }
    const w = (a: number, b: number) => { const c = Math.min(1, Math.max(0, (p - a) / (b - a))); return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2; };
    const lin = (a: number, b: number) => Math.min(1, Math.max(0, (p - a) / (b - a)));
    const px = (v: number) => v.toFixed(1) + "px", dg = (v: number) => v.toFixed(2) + "deg", n = (v: number) => v.toFixed(3);
    // hero 1 out
    const r = w(0, 0.05), b = w(0.01, 0.075), h = w(0.025, 0.1), wi = w(0.015, 0.12);
    V.ry = px(28 * r); V.ro = n(1 - r);
    V.by = px(-34 * b); V.bo = n(1 - b); V.bb = px(3 * b);
    V.hy = px(-60 * h); V.hrx = dg(14 * h); V.ho = n(1 - h); V.hb = px(4 * h);
    V.hp = h > 0.5 ? "none" : "auto";
    V.wx = px(140 * wi); V.wy = px(-24 * wi); V.wry = dg(-7 - 30 * wi); V.ws = n(0.9 - 0.08 * wi); V.wo = n(1 - wi * wi);
    // the meeting: stage in, draw, braid, stage out
    const ci = w(0.07, 0.14), co = w(0.86, 0.92);
    V.cvo = n(ci * (1 - co)); V.cvy = px(40 * (1 - ci) - 70 * co);
    const cd = lin(0.12, 0.8), hx = cd * CONV_W;
    V.cd = n(cd);
    let who = 0; for (const t of CONV_TURNS) if (hx >= t[1]) who = t[0];
    const mergeK = Math.min(1, Math.max(0, (hx - CONV_END) / 75));
    V.cao = n(1); V.cbo = n(1);
    const sA = hx >= CONV_END ? mergeK : convSpeak(hx, 0), cA = hx >= CONV_END ? mergeK : convSpeak(hx, 1);
    V.sbo = n(0.5 + 0.5 * sA); V.sbs = n(1 + 0.08 * sA); V.sbg = n(sA);
    V.cbo2 = n(0.5 + 0.5 * cA); V.cbs = n(1 + 0.08 * cA); V.cbg = n(cA);
    V.nx = px(130 + hx); V.ny = px(convY(hx, hx >= CONV_END ? 0 : who)); V.no = n(Math.min(lin(0.115, 0.13), 1 - lin(0.79, 0.81)));
    const f = (x0: number, x1: number, x: number) => Math.min(1, Math.max(0, (x - x0) / (x1 - x0)));
    CONV_TURNS.forEach((t, k) => {
      const next = CONV_TURNS[k + 1] ? CONV_TURNS[k + 1][1] : CONV_END + 20;
      const on = f(t[1] + 2, t[1] + 22, hx), off = f(next - 18, next, hx);
      V["q" + k + "o"] = n(on * (1 - off));
      V["q" + k + "y"] = px(16 * (1 - on) - 10 * off);
    });
    const e2 = f(CONV_END + 40, CONV_END + 80, hx); V.eo2 = n(e2); V.ey2 = px(16 * (1 - e2));
    // the app on the right: consent dialog until the client says yes, then the recording panel, then processing
    const mdIn = w(0.075, 0.11), kp = f(76, 96, hx), mdOut = f(CONV_TURNS[1][1] + 5, CONV_TURNS[1][1] + 40, hx);
    V.mdo = n(mdIn * (1 - mdOut)); V.mdy = px(18 * (1 - mdIn) - 16 * mdOut); V.mds = n(0.97 + 0.03 * mdIn - 0.03 * mdOut);
    V.kp = n(kp * (1 - mdOut));
    const ez = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2), mv = ez(f(6, 70, hx));
    V.crx = px(-320 * (1 - mv)); V.cry = px(190 * (1 - mv)); V.crs = n(1 - 0.14 * Math.sin(Math.PI * kp));
    V.cro = n(Math.min(1, f(0, 10, hx)) * (1 - mdOut));
    const pIn = ez(f(132, 175, hx)); V.pno = n(pIn);
    // meeting ends: the pointer clicks Stop recording, a red line marks 01:02, the merged voice shimmers, then the note arrives
    const sMv = ez(f(625, 675, hx)), sk = f(680, 696, hx), sOut = f(702, 714, hx);
    V.crx2 = px(-210 * (1 - sMv)); V.cry2 = px(-150 * (1 - sMv)); V.crs2 = n(1 - 0.14 * Math.sin(Math.PI * sk)); V.cro2 = n(f(618, 632, hx) * (1 - sOut));
    V.sp = n(sk * (1 - sOut));
    const rl = f(CONV_END - 2, CONV_END + 10, hx); V.rlo = n(rl); V.rls = n(0.15 + 0.85 * ez(rl));
    const pr2 = f(CONV_END + 12, CONV_END + 40, hx), rd = f(CONV_END + 70, CONV_END + 95, hx);
    V.psh = n(pr2 * (1 - rd)); V.plo = n(f(CONV_END + 40, CONV_END + 60, hx));
    const A = [227, 181, 58], B = [176, 138, 69]; V.gcol = "rgb(" + A.map((a, i) => Math.round(a + (B[i] - a) * rd)).join(",") + ")";
    const nto = ez(f(795, 845, hx)); V.nto = n(nto); V.nty = px(26 * (1 - nto));
    V.pny = px(14 * (1 - pIn) - 112 * nto);
    const proc = f(CONV_END + 12, CONV_END + 40, hx); V.prc = n(1 - proc); V.ppc = n(proc); V.prd = n(f(CONV_END + 70, CONV_END + 95, hx));
    // the recording starts with the consent; one minute along the line
    let sec = 62;
    if (p < 0.12) sec = 0; else if (hx < CONV_END) sec = (62 * hx) / CONV_END;
    sec = Math.floor(sec); V.tm = String(Math.floor(sec / 60)); V.ts = String(sec % 60);
    // the recording in
    const er = w(0.88, 0.93), eh = w(0.89, 0.95), ep = w(0.91, 0.96), eb = w(0.92, 0.975), es = w(0.9, 0.998);
    V.ersx = n(0.15 + 0.85 * er); V.ero = n(er);
    V.ehy = px(52 * (1 - eh)); V.ehrx = dg(-16 * (1 - eh)); V.eho = n(eh); V.ehb = px(4 * (1 - eh));
    V.epy = px(34 * (1 - ep)); V.epo = n(ep);
    V.eby = px(22 * (1 - eb)); V.ebs = n(0.9 + 0.1 * eb); V.ebo = n(eb);
    V.esx = px(160 * (1 - es)); V.esy = px(70 * (1 - es)); V.esry = dg(28 * (1 - es)); V.ess = n(0.9 + 0.1 * es); V.eso = n(Math.min(1, es * 1.4));
    V.ep = eh > 0.5 ? "auto" : "none";
    for (const k in V) st.setProperty("--mo-" + k, V[k]);
  };
  // narration: the voice is the clock. While it plays, the screens follow its cue times
  narrTick = () => {
    if (!this.narrOn || !this.audio) return;
    const t = this.audio.currentTime;
    let step = 0; for (const [at, s] of NARR.cues) if (t >= at) step = s;
    let cap = ""; for (const [at, c] of NARR.caps) if (t >= at) cap = c;
    if (t >= NARR.capEnd) cap = "";
    this.setState({ step, narrCap: cap });
    this.narrRaf = requestAnimationFrame(this.narrTick);
  };
  stopNarr = () => {
    if (!this.narrOn) return;
    this.narrOn = false;
    cancelAnimationFrame(this.narrRaf);
    this.audio?.pause();
    this.setState({ narr: false, narrCap: "" });
    window.clearTimeout(this.timer);
    if (this.reduce) { this.setState({ step: 11 }); return; }
    if (this.evSeen) { this.setState({ step: 0 }); this.timer = window.setTimeout(this.tick, STEPS[0].d); }
  };
  toggleNarr = () => {
    if (!NARR.enabled || !NARR.src) return;
    if (this.narrOn) { this.stopNarr(); return; }
    if (!this.audio) {
      this.audio = new Audio(NARR.src);
      this.audio.preload = "auto";
      this.audio.addEventListener("ended", () => this.stopNarr());
    }
    window.clearTimeout(this.timer);
    this.narrOn = true;
    try { this.audio.currentTime = 0; } catch { /* not loaded yet */ }
    this.setState({ narr: true, step: 0, narrCap: "" });
    const el = this.el(); if (el) this.onFly(el);
    this.audio.play().catch(() => this.stopNarr());
    this.narrRaf = requestAnimationFrame(this.narrTick);
  };
  onResize = () => { this.onFit(); requestAnimationFrame(() => this.onScroll()); };

  mount() {
    try { this.reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { this.reduce = false; }
    this.onFit();
    this.onScroll();
    requestAnimationFrame(() => this.onScroll());
    window.addEventListener("resize", this.onResize);
    window.addEventListener("scroll", this.onScroll, { passive: true });
    if (this.reduce) this.setState({ step: 11 });
  }
  unmount() {
    this.narrOn = false;
    cancelAnimationFrame(this.narrRaf);
    this.audio?.pause();
    window.clearTimeout(this.timer);
    cancelAnimationFrame(this.rsRaf); cancelAnimationFrame(this.rsGlide); cancelAnimationFrame(this.moRaf);
    window.removeEventListener("resize", this.onResize);
    window.removeEventListener("scroll", this.onScroll);
  }
}

const pct = (v: number) => (v * 100).toFixed(2) + "%";

/** Values the canvas markup binds to. */
function renderVals(s: S, m: Motion) {
  const st = STEPS[s.step] || STEPS[0];
  const W = 1090, H = 681;
  let zoomT = "translate(0px, 0px) scale(1)";
  if (st.z) {
    const [x1, y1, x2, y2] = st.z;
    const Sc = Math.min(st.s || 2.2, 0.9 / (x2 - x1), 0.9 / (y2 - y1));
    const cx = ((x1 + x2) / 2) * W, cy = ((y1 + y2) / 2) * H;
    const tx = Math.min(0, Math.max(W - Sc * W, W / 2 - Sc * cx));
    const ty = Math.min(0, Math.max(H - Sc * H, H / 2 - Sc * cy));
    zoomT = "translate(" + tx.toFixed(1) + "px, " + ty.toFixed(1) + "px) scale(" + Sc.toFixed(3) + ")";
  }
  const r = st.r || [0.45, 0.45, 0.55, 0.55];
  const open = st.m !== undefined;
  const ops: Record<string, number> = {};
  for (let i = 0; i < 10; i++) ops["op" + i] = i === st.f ? 1 : 0;

  // data residency
  const still = s.rsStill;
  const rs = still ? 7 : s.rs;
  const rsv: Record<string, string | number> = {};
  const rst = RS_STEPS[rs];
  ["F", "A", "D", "L"].forEach((k, i) => { rsv["rp" + k] = rst.p[i]; });
  for (let i = 0; i < 7; i++) {
    const on = rs === i;
    rsv["rb" + i + "s"] = rs === 7 || i < rs ? "past" : on ? "on" : "next";
    rsv["rb" + i + "h"] = on ? "1fr" : "0fr";
  }
  [2, 3, 4].forEach((at, k) => {
    const drawn = rs >= at, now = rs === at;
    rsv["ra" + k + "p"] = !drawn ? 0 : now ? 1 : rs === 7 ? 0.9 : 0.45;
  });

  return {
    ...rsv,
    rgo: rs === 5 ? 1 : 0, // step 06: the note is written
    rso: rs === 7 ? 1 : 0,
    rsFill: ((Math.min(6, rs) / 6) * 100).toFixed(1) + "%",
    rsy: rs === 7 ? "0px" : "8px",
    rsMode: still ? "still" : "scroll",
    rsTop: s.rst + "px",
    rsSc: still ? 1 : s.rsc.toFixed(3),
    fbTop: s.fbt + "px",
    fbO: s.fbOn ? 1 : 0,
    fbY: s.fbOn ? "0px" : "16px",
    fbPe: s.fbOn ? "auto" : "none",
    fbHidden: s.fbOn ? "false" : "true",
    fbTab: s.fbOn ? 0 : -1,
    cmMode: s.cmStill ? "still" : "scroll",
    cmTop: s.cmt + "px",
    cmSc: s.cmStill ? 1 : s.cmsc.toFixed(3),
    pz: s.pz,
    narrEnabled: NARR.enabled && !!NARR.src,
    narrToggle: () => m.toggleNarr(),
    convA: CONV.a, convB: CONV.b, convG: CONV.g,
    narrLabel: s.narr ? "Stop sound" : "Watch with sound",
    narrPressed: s.narr ? "true" : "false",
    narrPlay: s.narr ? 0 : 1,
    narrStop: s.narr ? 1 : 0,
    narrCap: s.narrCap,
    narrCapOp: s.narrCap ? 1 : 0,
    navX: s.navOn ? "0px" : "64px", navTop: s.navOn ? "0px" : "40px", navH: s.navOn ? "64px" : "66px", navR: s.navOn ? "0px" : "33px",
    navPad: s.navOn ? "0px 56px 0px 76px" : "0px 10px 0px 30px", navFill: s.navOn ? 1 : 0,
    ...ops,
    zoomT,
    ringL: pct(r[0]), ringT: pct(r[1]), ringW: pct(r[2] - r[0]), ringH: pct(r[3] - r[1]), ringOp: st.r ? 1 : 0, selOp: st.sel ? 1 : 0,
    winT: open ? "translate(-150px, 50px) scale(0.75) perspective(3000px) rotateX(3deg) rotateY(-3.5deg) rotateZ(0.2deg)" : "translate(0px, 0px) scale(1) perspective(3000px) rotateX(6deg) rotateY(-7deg) rotateZ(0.4deg)",
    shadowT: open ? "translate(-189px, -95px) scale(0.75, 0.8)" : "translate(0px, 0px) scale(1, 1)",
    winD: open ? "0s" : "0.2s",
    moments: MOMENTS.map((mo, i) => {
      const on = st.m === i;
      return {
        ...mo, op: on ? 1 : 0, x: on ? "0px" : "18px", fill: on ? "100%" : "0%",
        fillT: on ? (mo.hold - 0.5).toFixed(1) + "s linear 0.5s" : "0s linear 0.35s",
        lineT: on ? "0.4s ease 0.5s" : "0.25s ease",
        headT: on ? "0.45s ease 0.6s" : "0.25s ease", headX: on ? "0.6s cubic-bezier(0.2,0.8,0.2,1) 0.6s" : "0s linear 0.3s",
        lineCopyT: on ? "0.45s ease 0.72s" : "0.25s ease", lineCopyX: on ? "0.6s cubic-bezier(0.2,0.8,0.2,1) 0.72s" : "0s linear 0.3s",
      };
    }),
    compare: COMPARE.map(compareRow),
  };
}

export function useLandingMotion() {
  const [, force] = useState(0);
  const ref = useRef<Motion | null>(null);
  if (!ref.current) ref.current = new Motion(() => force((n) => n + 1));
  const m = ref.current;
  // Layout effect: scroll position and scale are read before the first paint, not one frame after it.
  useLayoutEffect(() => {
    m.mount();
    return () => m.unmount();
  }, [m]);
  return renderVals(m.state, m);
}
