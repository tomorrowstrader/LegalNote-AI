/* Public home page (legalnote.ai, signed out). Built from the MainV2 board on the Claude Design canvas.
 * The previous landing page is kept at /landing-old. */
import { useCallback, useEffect, useState, type MouseEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { LandingCanvas } from "@/components/landing/LandingCanvas";
import { LandingMobile } from "@/components/landing/LandingMobile";
import { useLandingMotion } from "@/components/landing/useLandingMotion";
import "@/components/landing/landing.css";

const DESKTOP = "(min-width: 1024px)";

function useIsDesktop() {
  const [on, setOn] = useState(() => typeof window !== "undefined" && window.matchMedia(DESKTOP).matches);
  useEffect(() => {
    const mq = window.matchMedia(DESKTOP);
    const fn = () => setOn(mq.matches);
    mq.addEventListener("change", fn);
    return () => mq.removeEventListener("change", fn);
  }, []);
  return on;
}

function Desktop({ extra }: { extra: Record<string, unknown> }) {
  const v = useLandingMotion();
  return <LandingCanvas v={{ ...v, ...extra }} />;
}

/** Where a nav anchor scrolls to, in document pixels. */
function navTarget(name: string, desktop: boolean): number | null {
  const top = (el: Element | null) => (el ? el.getBoundingClientRect().top + window.scrollY : null);
  if (!desktop) {
    const id = name === "solicitors" ? "how" : name === "colps" ? "security" : name;
    const el = document.getElementById("m-" + id);
    return el ? Math.max(0, (top(el) ?? 0) - 72) : null;
  }
  const pz = document.documentElement.clientWidth / 1440;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  switch (name) {
    // the end of the hero sequence, where the screens loop starts
    case "how": {
      const m = document.getElementById("morph");
      if (!m) return null;
      return reduce ? top(document.getElementById("ev-stage"))! - 140 * pz : top(m)! + 3400 * pz;
    }
    // For Solicitors: the attendance note screen in the hero sequence
    case "solicitors": {
      if (!document.getElementById("morph")) return null;
      return reduce ? top(document.getElementById("ev-stage"))! - 140 * pz : 2850 * pz;
    }
    // For COLPs: the data residency map
    case "colps": { const t = top(document.getElementById("res-sec")); return t === null ? null : t - 72 * pz; }
    case "features": return top(document.getElementById("cmp-sec"));
    case "security": return top(document.getElementById("res-sec"));
    case "pricing": { const t = top(document.getElementById("pricing")); return t === null ? null : t - 40 * pz; }
    default: return null;
  }
}

/* What the top of the page needs before it looks finished: its two typefaces and the hero picture. */
const ARRIVAL_FACES = ["400 1em 'Gilda Display'", "400 1em 'Inter Tight'", "500 1em 'Inter Tight'", "600 1em 'Inter Tight'"];
const ARRIVAL_PICTURE = "/assets/landing/screen-note-gap.jpg";
const ARRIVAL_WAIT_MS = 900; // never hold a slow connection back longer than this
const ARRIVAL_FADE_MS = 550; // matches .lnv2-veil in landing.css

/** A cream veil covers the page until the typefaces and hero picture are in, then lifts in a short soft fade,
 *  so a visitor sees the finished page arrive once and not the pieces snapping into place. */
function useArrivalVeil(): "on" | "lifting" | "gone" {
  const [veil, setVeil] = useState<"on" | "lifting" | "gone">("on");
  useEffect(() => {
    let live = true;
    let gone = 0;
    let started = false;
    const lift = () => {
      if (!live || started) return;
      started = true;
      // two frames, so the veil has been painted solid before it starts to fade
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (!live) return;
        setVeil("lifting");
        gone = window.setTimeout(() => live && setVeil("gone"), ARRIVAL_FADE_MS + 80);
      }));
    };
    const cap = window.setTimeout(lift, ARRIVAL_WAIT_MS);
    const faces = document.fonts?.load ? ARRIVAL_FACES.map((f) => document.fonts.load(f)) : [];
    const picture = new Promise<void>((done) => {
      const img = new Image();
      img.onload = img.onerror = () => done();
      img.src = ARRIVAL_PICTURE;
    });
    Promise.all([...faces, picture]).then(lift, lift);
    return () => { live = false; window.clearTimeout(cap); window.clearTimeout(gone); };
  }, []);
  return veil;
}

export default function Home() {
  const veil = useArrivalVeil();
  const [, setLocation] = useLocation();
  const desktop = useIsDesktop();
  const [dark, setDark] = useState(false);
  const { data: offer } = useQuery<{ enabled: boolean }>({ queryKey: ["/api/signup/offer"] });
  const startHref = offer?.enabled ? "/get-started" : "/talk";
  const toggleDark = useCallback(() => setDark((d) => !d), []);

  useEffect(() => {
    const prev = document.title;
    document.title = "LegalNote | Attendance notes for UK solicitors";
    return () => { document.title = prev; };
  }, []);

  // In-page anchors scroll; links to other pages stay inside the app.
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element).closest("a");
    if (!a) return;
    const nav = a.getAttribute("data-nav");
    if (nav && nav !== "start") {
      const y = navTarget(nav, desktop);
      if (y === null) return;
      e.preventDefault();
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({ top: y, behavior: reduce ? "auto" : "smooth" });
      return;
    }
    const href = a.getAttribute("href");
    if (href && href.startsWith("/") && !a.target) {
      e.preventDefault();
      setLocation(href);
      window.scrollTo(0, 0);
    }
  };

  const extra = { startHref, dark, toggleDark };
  return (
    <div className="lnv2" data-ln={dark ? "dark" : "light"} onClick={onClick}>
      {desktop ? <Desktop extra={extra} /> : <LandingMobile v={extra} />}
      {veil !== "gone" && <div className="lnv2-veil" data-off={veil === "lifting"} aria-hidden="true" />}
    </div>
  );
}
