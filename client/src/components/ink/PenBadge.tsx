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
        <Button variant="ghost" size="icon" className="relative text-primary-foreground" aria-label={title} title={title} data-testid="button-pen-badge">
          <PenLine className="w-5 h-5" />
          <span className="lnw-dot absolute right-1.5 top-1.5" data-state={state} aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} className="p-0 border-0 bg-transparent shadow-none w-auto">
        <div className="lnw lnw-inline lnw-pop" data-testid="pen-badge-panel">
          <div className="lnw-row lnw-row-between">
            <div>
              <p className="lnw-cap">Smartpen · testing</p>
              <p className="lnw-disp" style={{ fontSize: 20, lineHeight: 1.2 }}>
                {connected ? "Your pen" : "Connect your pen"}
              </p>
            </div>
            <PenConnectButton small />
          </div>
          <PenUnsupported />
          {!connected && pen.supported && (
            <p className="lnw-sm">Connect once and the pen stays connected while you move around LegalNote. Closing or reloading the tab disconnects it.</p>
          )}
          <PenFactsList />
          <PenAttention />
          {penIsUsable(pen) && (
            <>
              <PenInto />
              {pen.livePageCount > 0 && <PenInk mode="lines" className="lnw-lines" />}
              <div className="lnw-row lnw-row-between">
                <Link href="/write" className="lnw-link" data-testid="link-pen-full-page">
                  Open full page
                </Link>
                <button type="button" className="lnw-btn lnw-btn-sm" onClick={() => void penSession.saveLive()} disabled={pen.livePageCount === 0} data-testid="button-pen-badge-save">
                  Save pen pages
                </button>
              </div>
              <PenSyncRow />
            </>
          )}
          <PenMessages max={3} />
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
