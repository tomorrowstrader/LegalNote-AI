/* Data for the home page, from the MainV2 board on the Claude Design canvas. */

/** The screen loop in "Attendance records that evidence professional judgement".
 * f = screen, d = ms on screen, m = explanation shown, z = punch-in box, s = zoom, r = gold ring box, sel/reg = highlight states. */
export type Step = { f: number; d: number; m?: number; z?: number[]; s?: number; r?: number[]; sel?: 1; reg?: 1 };
export const STEPS: Step[] = [
  { f: 0, d: 1000 },
  { f: 0, d: 2600, m: 0, z: [0.30, 0.26, 0.70, 0.74], s: 2.0, r: [0.315, 0.280, 0.685, 0.720] },
  { f: 1, d: 2600, m: 0, z: [0.30, 0.24, 0.70, 0.56], s: 2.0, r: [0.312, 0.322, 0.688, 0.388] },
  { f: 2, d: 1000 },
  { f: 3, d: 800 },
  { f: 4, d: 800 },
  { f: 5, d: 800 },
  { f: 5, d: 2800, m: 1, sel: 1, z: [0.22, 0.40, 0.80, 0.62], s: 2.1 },
  { f: 5, d: 3000, m: 1, sel: 1, reg: 1, z: [0.22, 0.40, 0.80, 0.62], s: 2.1 },
  { f: 6, d: 1300 },
  { f: 6, d: 2200, m: 2, z: [0.22, 0.38, 0.72, 0.62], s: 2.6, r: [0.243, 0.470, 0.682, 0.525] },
  { f: 7, d: 3000, m: 2, z: [0.24, 0.30, 0.70, 0.52], s: 2.0, r: [0.288, 0.372, 0.634, 0.423] },
  { f: 7, d: 1200 },
  { f: 8, d: 1000 },
  { f: 8, d: 3000, m: 3, z: [0.20, 0.36, 0.98, 0.66], s: 1.9, r: [0.250, 0.442, 0.948, 0.560] },
  { f: 9, d: 3000, m: 3, z: [0.55, 0.38, 0.99, 0.62], s: 2.0, r: [0.762, 0.476, 0.944, 0.517] },
  { f: 9, d: 1200 },
];

/** Narration for the screen loop. The board's voice is a stand-in (macOS "Daniel") that is not licensed
 * for public use, so the "Watch with sound" button stays off until a licensed recording is added here. */
export const NARR = {
  enabled: false,
  src: "",
  cues: [[0, 0], [1.3, 1], [5.2, 2], [8.0, 3], [9.0, 4], [9.9, 5], [10.8, 6], [12.4, 7], [14.5, 8], [18.4, 9], [20.0, 10], [23.3, 11], [25.6, 12]] as [number, number][],
  caps: [
    [0.5, "Before anyone speaks, consent. Sealed to the record."],
    [5.39, "Then you simply have the meeting."],
    [8.1, "When it ends, LegalNote drafts your attendance note."],
    [12.5, "Your client spoke plainly."],
    [14.54, "Your note reads in legal register, with nothing added."],
    [18.6, "Where you gave advice without the reason behind it, LegalNote flags it."],
    [23.45, "It never invents one."],
    [25.7, "Your judgement, on the file."],
  ] as [number, string][],
  capEnd: 28.0,
};

export const MOMENTS = [
  { a: "Consent", b: "comes first.", d: "Built into the recording workflow. Without sealed consent, nothing is processed.", hold: 5.2 },
  { a: "Speak", b: "plainly.", d: "Your client hears plain English. Your note reads in legal register.", hold: 5.8 },
  { a: "Your reasoning,", b: "evidenced.", d: "Advice without its reasoning is flagged, never invented.", hold: 5.2 },
  { a: "Find what", b: "they said.", d: "Search the transcript, then play that exact moment. The audio is deleted after 7 days unless a litigation hold applies; the transcript stays on the file.", hold: 6.0 },
];

export const SCREENS = [
  { src: "/assets/landing/screen-consent.jpg", alt: "Consent prompt during a live recording" },
  { src: "/assets/landing/screen-live.jpg", alt: "Live recording with transcript" },
  { src: "/assets/landing/screen-transcribing.jpg", alt: "Meeting to Matter: transcribing" },
  { src: "/assets/landing/screen-checking.jpg", alt: "Meeting to Matter: checking the note" },
  { src: "/assets/landing/screen-ready.jpg", alt: "Matter record ready" },
  { src: "/assets/landing/screen-note.jpg", alt: "Attendance note in the case page" },
  { src: "/assets/landing/screen-note-gap.jpg", alt: "Attendance note with one reasoning gap flagged" },
  { src: "/assets/landing/screen-reasoning.jpg", alt: "Reasoning needed, highlighted in the note" },
  { src: "/assets/landing/screen-transcript.jpg", alt: "The transcript, at the moment the client explains mediation was refused" },
  { src: "/assets/landing/screen-audio.jpg", alt: "The meeting audio, retained for 7 days" },
];

/** Comparison: public vendor documents, checked November 2026. e = Teams Copilot, a = Otter, b = Fireflies, c = Fathom, d = Granola.
 * 'p' = partly or on some plans, 'n' = not found. */
type Cell = ["p" | "n", string?];
export const COMPARE: { f: string; l: string; e: Cell; a: Cell; b: Cell; c: Cell; d: Cell }[] = [
  { f: "Consent, sealed before recording", l: "Built in", e: ["p", "Admin setting"], a: ["n"], b: ["p", "Optional email"], c: ["n"], d: ["p", "Notice only"] },
  { f: "Note in legal register", l: "Every note", e: ["n"], a: ["n"], b: ["n"], c: ["n"], d: ["n"] },
  { f: "Flags advice without reasoning", l: "Before filing", e: ["n"], a: ["n"], b: ["n"], c: ["n"], d: ["n"] },
  { f: "Tamper-evident audit trail", l: "Chained, signed", e: ["p", "Admin logs"], a: ["n"], b: ["p", "Enterprise logs"], c: ["n"], d: ["n"] },
  // Teams Copilot: Microsoft Learn says Claude in Copilot is excluded from the EU Data Boundary and in-country processing commitments.
  { f: "Stays in the UK and EU", l: "Yes*", e: ["p", "Not with Claude"], a: ["n", "US provider"], b: ["p", "EU, Enterprise"], c: ["n", "US"], d: ["n", "No UK/EU"] },
  { f: "Court, police station, undertakings", l: "Built in", e: ["n"], a: ["n"], b: ["n"], c: ["n"], d: ["n"] },
];
export const RIVAL_NAMES = { e: "Teams Copilot", a: "Otter", b: "Fireflies", c: "Fathom", d: "Granola" } as const;
const CMP_STYLE = {
  p: { Bd: "#B08A45", Bg: "linear-gradient(90deg,#D9B870 50%,rgba(255,253,248,0.9) 50%)", Ds: 0 },
  n: { Bd: "rgba(110,90,74,0.3)", Bg: "transparent", Ds: 1 },
};
export const compareRow = (r: (typeof COMPARE)[number]) => {
  const o: Record<string, string | number> = { f: r.f, l: r.l };
  (["a", "b", "c", "d", "e"] as const).forEach((k) => {
    const st = CMP_STYLE[r[k][0]];
    o[k + "Bd"] = st.Bd; o[k + "Bg"] = st.Bg; o[k + "Ds"] = st.Ds; o[k + "T"] = r[k][1] || "";
  });
  return o;
};

/** Data residency: one meeting's journey. Pin states for Frankfurt, Amsterdam, Dublin, London per step; the last step is the summary. */
export const RS_STEPS: { p: string[] }[] = [
  { p: ["off", "off", "off", "conon"] },
  { p: ["on", "off", "off", "con"] },
  { p: ["del", "on", "off", "con"] },
  { p: ["del", "held", "on", "con"] },
  { p: ["del", "held", "del", "on"] },
  { p: ["del", "held", "del", "on"] },
  { p: ["del", "del", "del", "held"] },
  { p: ["del", "del", "del", "kept"] },
];
export const RS_STEP_TEXT = [
  { city: "London", t: "Consent comes first.", d: "Your client is told what the recording is for and that it is deleted within 7 days. Their answer is logged with the exact wording you read and sealed, so it cannot be changed.", chip: "kept", chipT: "Sealed" },
  { city: "Frankfurt", t: "LegalNote joins your meeting.", d: "LegalNote joins from Frankfurt and records audio only, never video. Meeting in the room? Your browser records it instead.", chip: "del", chipT: "Deleted" },
  { city: "Amsterdam", t: "Your audio is stored.", d: "In Amsterdam. Once our copy is checked against the original, Frankfurt’s copy is deleted.", chip: "time", chipT: "7 days" },
  { city: "Dublin", t: "Speech becomes a transcript.", d: "Each speaker labelled, in Dublin. Its copy is deleted once the transcript is saved.", chip: "del", chipT: "Deleted" },
  { city: "London", t: "The transcript goes on the file.", d: "Kept in London, with the rest of the record.", chip: "kept", chipT: "Kept" },
  { city: "UK and EU", t: "Your attendance note is written.", d: "Within the UK and EU, with nothing kept where it is written. The note joins the transcript in London.", chip: "del", chipT: "Nothing kept" },
  { city: "Day 7", t: "The audio is deleted.", d: "Unless a litigation hold applies. The transcript and note stay on the file.", chip: "del", chipT: "Deleted" },
];
export const RS_HOLD = 1950, RS_PIN = 790, CMP_HOLD = 1500, CMP_PIN = 700;

type Pt = [number, number];
const RS_PT: Record<"F" | "A" | "D" | "L", Pt> = { F: [594, 387.9], A: [476.3, 271], D: [128.9, 220.3], L: [319.7, 315.5] };
const RS_BEZ: [Pt, Pt, Pt][] = [[RS_PT.F, [507, 357.8], RS_PT.A], [RS_PT.A, [311, 188.3], RS_PT.D], [RS_PT.D, [208.2, 300.1], RS_PT.L]];
const RS_BIRD: [number, number, number] = [330, 285, 1];
const RS_CAM: [number, number, number][] = [[...RS_PT.L, 2.3], [...RS_PT.F, 2.5], [...RS_PT.A, 2.5], [...RS_PT.D, 2.4], [...RS_PT.L, 2.6], [330, 290, 1.15], [...RS_PT.A, 2.2], RS_BIRD];
const RS_DIP = [0, 0.8, 0.5, 1.1, 0.8, 0, 0.4, 0];
const RS_ARC_AT = [2, 3, 4];

/** Map camera. u = scroll position in steps (0..8). Each step flies from the last view to its own in the first 62% of its scroll,
 * following the route's curve where a route is drawn, pulling up mid-flight so you see where you are going, then holds. */
export const rsCam = (u: number | null) => {
  const v: Record<string, number> = {};
  if (u === null) { v.cx = 330; v.cy = 285; v.cz = 1; RS_ARC_AT.forEach((_a, k) => { v["rk" + k] = 1; v["rdo" + k] = 0; }); return v; }
  const s = Math.max(0, Math.floor(u)), c = Math.min(1, Math.max(0, (u - s) / 0.62)), t = u < 0 ? 0 : c * c * (3 - 2 * c);
  const from = u < 0 || s === 0 ? RS_BIRD : RS_CAM[s - 1], to = u < 0 ? RS_BIRD : RS_CAM[Math.min(7, s)];
  const k = RS_ARC_AT.indexOf(s);
  let x: number, y: number;
  if (k >= 0) { const [p0, p1, p2] = RS_BEZ[k], m = 1 - t; x = m * m * p0[0] + 2 * m * t * p1[0] + t * t * p2[0]; y = m * m * p0[1] + 2 * m * t * p1[1] + t * t * p2[1]; }
  else { x = from[0] + (to[0] - from[0]) * t; y = from[1] + (to[1] - from[1]) * t; }
  const z = Math.max(1, from[2] + (to[2] - from[2]) * t - (u < 0 ? 0 : RS_DIP[s] || 0) * Math.sin(Math.PI * t));
  const hx = 330 / z, hy = 285 / z;
  v.cx = Math.min(660 - hx, Math.max(hx, x)); v.cy = Math.min(570 - hy, Math.max(hy, y)); v.cz = z;
  RS_ARC_AT.forEach((a, i) => { v["rk" + i] = u < 0 || s < a ? 0 : s > a ? 1 : t; v["rdo" + i] = s === a && t > 0 && t < 1 ? Math.min(1, Math.sin(Math.PI * t) * 4) : 0; });
  return v;
};

/** The meeting drawing: two voice lines over 880 x 340. Turns are [speaker 0 = solicitor, 1 = client, from x, to x]. */
export const CONV_TURNS: [number, number, number][] = [[1, 0, 110], [0, 110, 240], [1, 240, 370], [0, 370, 470], [1, 470, 580], [0, 580, 690]];
export const CONV_W = 880, CONV_MID = 165, CONV_END = 690;
const convSm = (a: number, b: number, x: number) => { const c = Math.min(1, Math.max(0, (x - a) / (b - a))); return c * c * (3 - 2 * c); };
export const convY = (x: number, i: number) => {
  const base = i ? 225 : 105;
  let speak = 0;
  for (const t of CONV_TURNS) if (t[0] === i) speak = Math.max(speak, convSm(t[1] - 8, t[1] + 14, x) * (1 - convSm(t[2] - 14, t[2] + 8, x)));
  const n = Math.sin(x * 0.29 + i * 2.1) * Math.sin(x * 0.077 + i) * 0.85 + Math.sin(x * 0.71 + i) * 0.22 + Math.sin(x * 1.7) * 0.06;
  const conv = convSm(CONV_END, CONV_END + 75, x);
  let v = (base + (1.8 + 34 * speak) * n) * (1 - conv) + CONV_MID * conv;
  const hb = [[0, 0], [12, 0], [18, -26], [27, 30], [34, -14], [40, 7], [46, 0], [70, 0]];
  const h = x - (CONV_END + 85);
  if (h > 0 && h < 70) { for (let k = 0; k < hb.length - 1; k++) if (h >= hb[k][0] && h <= hb[k + 1][0]) { const f = (h - hb[k][0]) / (hb[k + 1][0] - hb[k][0]); v = CONV_MID + hb[k][1] + (hb[k + 1][1] - hb[k][1]) * f; } }
  return v;
};
export const convSpeak = (x: number, i: number) => { let v = 0; for (const t of CONV_TURNS) if (t[0] === i) v = Math.max(v, convSm(t[1] - 8, t[1] + 14, x) * (1 - convSm(t[2] - 14, t[2] + 8, x))); return v; };
const convPath = (i: number, x0: number, x1: number) => { let d = ""; for (let x = x0; x <= x1; x += 2) d += (x === x0 ? "M" : "L") + x + " " + convY(x, i).toFixed(1) + " "; return d.trim(); };
export const CONV = { a: convPath(0, 0, CONV_W), b: convPath(1, 0, CONV_W), g: convPath(0, CONV_END + 40, CONV_W) };

export const QUOTES = [
  { t: "00:02 · CLIENT", q: "“Yes, that’s fine. I consent.”" },
  { t: "00:11 · SOLICITOR", q: "“Can you tell me about the circumstances that have brought you here today?”" },
  { t: "00:23 · CLIENT", q: "“We separated about three months ago. He moved out of the family home.”" },
  { t: "00:34 · SOLICITOR", q: "“Have you explored mediation at all?”" },
  { t: "00:43 · CLIENT", q: "“I did look into mediation. My husband refused to go.”" },
  { t: "00:53 · SOLICITOR", q: "“Then you’ll need to attend a MIAM yourself, ideally this week.”" },
];

export const PRICE_FEATURES = [
  "Consent captured and sealed before every recording",
  "Attendance notes in legal register, ready to review and adopt",
  "Advice without its reasoning flagged before it goes on file",
  "Tamper-evident audit trail on every matter",
  "Stored and processed in UK and EU data centres",
  "In the room, or on Teams, Zoom and Google Meet",
];
