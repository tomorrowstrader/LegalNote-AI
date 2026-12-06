import { useEffect } from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { penIsConnected, penIsUsable, penNeedsPassword, penSession, usePen } from "@/lib/penSession";
import { PenInk } from "./PenInk";
import { PenAttention, PenConnectButton, PenFactsList, PenInto, PenMessages, PenSyncRow, PenUnsupported } from "./PenControls";

/** Tells the pen store whether this account may use the pen. Mounted once in the app. */
export function PenAccess() {
  const { data } = useQuery<{ enabled: boolean }>({ queryKey: ["/api/pen/access"], retry: false, staleTime: 10 * 60_000 });
  useEffect(() => penSession.setAccess(!!data?.enabled), [data?.enabled]);
  // Pen pages save as they are written and seal when the meeting ends. If a tab closed first,
  // seal what it left open, now and every few minutes.
  useEffect(() => {
    if (!data?.enabled) return;
    void penSession.sealLeftOpen();
    const id = window.setInterval(() => void penSession.sealLeftOpen(), 5 * 60_000);
    return () => window.clearInterval(id);
  }, [data?.enabled]);
  return null;
}

/**
 * The pen in the app header, all day: whether it is connected, where writing goes, and what
 * needs doing (a password, unlocking, "same meeting?"). Connecting happens here, in the main
 * window, because the browser's pen chooser needs a click there.
 */
export function PenBadge() {
  const pen = usePen();
  if (!pen.access) return null;

  const connected = penIsConnected(pen);
  const attention = pen.phase === "locked" || penNeedsPassword(pen) || !!pen.askSame;
  const state = attention ? "attention" : penIsUsable(pen) ? "ready" : "off";
  const title = attention
    ? "Your pen needs you"
    : penIsUsable(pen)
      ? `Pen connected. Writing goes into ${pen.into.unfiled ? "Unfiled pages" : pen.into.label || "this meeting"}`
      : connected
        ? "Pen connecting"
        : "Pen not connected";

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="relative h-8 gap-1.5 rounded-full border border-primary-foreground/40 px-3 text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground"
          aria-label={title}
          title={title}
          data-testid="button-pen-badge"
        >
          <PenLine className="w-4 h-4" strokeWidth={2.25} />
          <span className="text-xs font-semibold">Pen</span>
          <span className="lnw-dot" data-state={state} aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} className="p-0 border-0 bg-transparent shadow-none w-auto">
        <div className="lnw lnw-inline lnw-pop" data-testid="pen-badge-panel">
          <div className="lnw-row lnw-row-between">
            <p className="lnw-disp" style={{ fontSize: 20, lineHeight: 1.2, margin: 0 }}>
              LegalNote SmartPen
            </p>
            <PenConnectButton small />
          </div>
          <PenUnsupported />
          {!connected && pen.supported && (
            <p className="lnw-sm">Switch the pen on, then Connect. It stays connected while LegalNote is open.</p>
          )}
          <PenFactsList />
          <PenAttention />
          {penIsUsable(pen) && (
            <>
              <PenInto />
              {pen.livePageCount > 0 && <PenInk mode="lines" className="lnw-lines" />}
              <Link href="/write" className="lnw-link" data-testid="link-pen-full-page">
                Open full page
              </Link>
              <PenSyncRow />
            </>
          )}
          <PenMessages max={2} />
        </div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * A plain Connect pen link beside Join Meeting and Log a Call on the dashboard, for accounts
 * with the pen. Once connected it says so; the pen stays connected while LegalNote is open.
 */
export function DashboardPenLink() {
  const pen = usePen();
  if (!pen.access || !pen.supported) return null;
  if (penIsConnected(pen)) {
    return (
      <span className="text-xs text-muted-foreground flex items-center gap-1" data-testid="text-pen-connected-dashboard">
        <PenLine className="w-3 h-3" />
        {penIsUsable(pen) ? "Pen connected" : "Pen connecting"}
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={() => void penSession.connect()}
      disabled={pen.phase === "loading" || pen.phase === "picking"}
      className="text-xs text-muted-foreground flex items-center gap-1"
      data-testid="button-connect-pen-dashboard"
    >
      <PenLine className="w-3 h-3" />
      {pen.phase === "picking" ? "Choose your pen…" : "Connect pen"}
    </button>
  );
}
