import { useMeetingStripWindow } from "@/lib/meetingStrip";
import { useEffect, useRef, useState } from "react";
import { useToast } from "@/hooks/use-toast";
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
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const usable = penIsUsable(pen);
  const wasUsable = useRef(usable);
  // Once the pen is connected and secured: a brief toast, and the pen panel steps aside.
  useEffect(() => {
    if (usable && !wasUsable.current) {
      setOpen(false);
      const battery = pen.facts?.battery;
      toast({
        title: "Pen connected",
        description: [typeof battery === "number" ? `${battery}% battery` : null, "Secured"].filter(Boolean).join(" · "),
        duration: 3000,
      });
    }
    wasUsable.current = usable;
  }, [usable, pen.facts?.battery, toast]);
  // The one place the pen asks for its password, unlocking or "same meeting?": open it when needed.
  const needsYou = pen.access && (pen.phase === "locked" || penNeedsPassword(pen) || !!pen.askSame);
  // Not while the meeting's notes window is open: it asks the same question over the call.
  const stripWindow = useMeetingStripWindow();
  const stripOpen = !!stripWindow && !stripWindow.closed;
  useEffect(() => {
    if (needsYou && !stripOpen) setOpen(true);
  }, [needsYou, stripOpen]);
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
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="default"
          size="sm"
          className="relative min-h-9 gap-1.5 px-4 text-[13px]"
          aria-label={title}
          title={title}
          data-testid="button-pen-badge"
        >
          <PenLine className="w-4 h-4" strokeWidth={2.25} />
          <span>Pen</span>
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
      onClick={(e) => void penSession.connect(e.view as unknown as Window | null)}
      disabled={pen.phase === "loading" || pen.phase === "picking"}
      className="text-xs text-muted-foreground flex items-center gap-1"
      data-testid="button-connect-pen-dashboard"
    >
      <PenLine className="w-3 h-3" />
      {pen.phase === "picking" ? "Choose your pen…" : "Connect pen"}
    </button>
  );
}
