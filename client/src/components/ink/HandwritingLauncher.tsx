import { useEffect, useRef, useState } from "react";
import { useMeetingStripWindow } from "@/lib/meetingStrip";
import { Link, useLocation } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { ChevronDown, FileText, FolderInput, Loader2, Trash2, X } from "lucide-react";
import { MatterSearchPicker } from "@/components/MatterSearchPicker";
import type { Case } from "@shared/schema";
import { AnimatedLegalNoteMark } from "@/components/AnimatedLegalNoteMark";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { getApiErrorMessage, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { inkApi, type InkPageView } from "@/lib/ink";
import { penIsConnected, penIsUsable, penNeedsPassword, penSession, usePen } from "@/lib/penSession";
import { OPEN_HANDWRITING_EVENT } from "@/lib/mobileChromeEvents";
import { INK_SOURCE_LABELS, struckParts } from "@shared/ink";
import { cn } from "@/lib/utils";
import { PenConnectButton, PenInto, PenMessages, PenNewNote } from "./PenControls";
import { InkLookBar, PenInk } from "./PenInk";
import {
  FilePageDialog,
  UNFILED_KEY,
  convertOnArrival,
  plainFirstLine,
  suggestionText,
  useFileToSuggestion,
} from "./UnfiledPagesCard";

/** A page that can be turned into text now: sealed, with writing (a picture to read), never read or read unsuccessfully. */
const canConvert = (p: InkPageView) =>
  p.status === "closed" && p.hasImage && !p.corrected && (p.recognitionStatus === "not_run" || p.recognitionStatus === "failed");

/** A page still being written cannot be filed or discarded yet, so it cannot be selected. */
const canSelect = (p: InkPageView) => p.status !== "open";

function WaitingRow({
  page,
  onFile,
  selected,
  onSelect,
}: {
  page: InkPageView;
  onFile: (p: InkPageView) => void;
  selected: boolean;
  onSelect: (id: string, on: boolean) => void;
}) {
  const { toast } = useToast();
  const fileToSuggestion = useFileToSuggestion();
  const convert = useMutation({
    mutationFn: () => inkApi.convertToText(page),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: UNFILED_KEY }),
    onError: (error) => toast({ title: "Not converted", description: getApiErrorMessage(error, "Please try again."), variant: "destructive" }),
  });
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const discard = useMutation({
    mutationFn: () => inkApi.discard(page.id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: UNFILED_KEY }),
    onError: (error) => toast({ title: "Not discarded", description: getApiErrorMessage(error, "Please try again."), variant: "destructive" }),
  });
  const first = plainFirstLine(page);
  const reading = page.recognitionStatus === "processing";
  const suggestion = suggestionText(page);

  return (
    <li className="flex gap-3 py-2.5 border-t border-[var(--ln-hair-soft)] first:border-t-0" data-testid={`handwriting-row-${page.id}`}>
      <Checkbox
        checked={selected}
        onCheckedChange={(v) => onSelect(page.id, v === true)}
        disabled={!canSelect(page)}
        aria-label={`Select ${plainFirstLine(page) || "this page"}`}
        title={canSelect(page) ? undefined : "Still being written"}
        className="mt-5 flex-shrink-0"
        data-testid={`checkbox-handwriting-${page.id}`}
      />
      {page.hasImage ? (
        <button type="button" onClick={() => onFile(page)} aria-label="View this page" className="flex-shrink-0">
          <img src={`/api/ink/pages/${page.id}/image`} alt="" className="w-10 h-14 object-cover rounded border border-border bg-white" loading="lazy" />
        </button>
      ) : (
        <div className="w-10 h-14 flex-shrink-0 rounded border border-dashed border-border" />
      )}
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium truncate">{first || INK_SOURCE_LABELS[page.source]}</p>
        <p className="text-xs text-[var(--ln-text)] truncate">
          {page.firstWrittenAt
            ? `Written ${format(new Date(page.firstWrittenAt), "d MMM, HH:mm")}`
            : `Added ${format(new Date(page.createdAt), "d MMM, HH:mm")}`}
          {page.status === "open" ? " · still being written" : ""}
        </p>
        {page.lines.length > 1 && (
          <p className="mt-1 text-xs text-foreground/80 line-clamp-2" data-testid={`handwriting-text-${page.id}`}>
            {page.lines.slice(1, 4).map((l, i) => (
              <span key={i}>
                {i > 0 ? " " : ""}
                {struckParts(l.text).map((part, j) =>
                  part.struck ? <s key={j} title="Crossed out on the page">{part.text}</s> : <span key={j}>{part.text}</span>,
                )}
              </span>
            ))}
          </p>
        )}
        {suggestion && <p className="mt-1 text-xs text-foreground/80">{suggestion}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {reading ? (
            <span className="inline-flex items-center gap-1.5 text-xs text-[var(--ln-text)]">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Turning it into text…
            </span>
          ) : canConvert(page) ? (
            <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={() => convert.mutate()} disabled={convert.isPending} data-testid={`button-handwriting-convert-${page.id}`}>
              {convert.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
              <span className="ml-1">{page.recognitionStatus === "failed" ? "Try again" : "Convert to text"}</span>
            </Button>
          ) : null}
          {page.suggestedTarget?.caseId && (
            <Button
              size="sm"
              className="h-7 px-2.5 text-xs"
              onClick={() => fileToSuggestion.mutate(page)}
              disabled={page.status === "open" || fileToSuggestion.isPending}
              data-testid={`button-handwriting-file-suggested-${page.id}`}
            >
              File to this meeting
            </Button>
          )}
          <Button
            size="sm"
            variant={page.suggestedTarget?.caseId ? "ghost" : "outline"}
            className="h-7 px-2.5 text-xs"
            onClick={() => onFile(page)}
            disabled={page.status === "open"}
            data-testid={`button-handwriting-file-${page.id}`}
          >
            {page.suggestedTarget ? "Somewhere else" : "File to matter"}
          </Button>
          {confirmDiscard ? (
            <span className="inline-flex items-center gap-1 text-xs text-[var(--ln-text)]">
              Discard this page?
              <Button size="sm" variant="ghost" className="h-7 px-2 text-xs text-[#A8322D]" onClick={() => discard.mutate()} disabled={discard.isPending} data-testid={`button-handwriting-discard-yes-${page.id}`}>
                {discard.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Discard"}
              </Button>
              <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setConfirmDiscard(false)}>
                Keep
              </Button>
            </span>
          ) : (
            <Button size="sm" variant="ghost" className="h-7 px-2 text-xs text-[var(--ln-text)]" onClick={() => setConfirmDiscard(true)} aria-label="Discard this page" data-testid={`button-handwriting-discard-${page.id}`}>
              <Trash2 className="w-3.5 h-3.5" />
            </Button>
          )}
        </div>
      </div>
    </li>
  );
}

/**
 * Bottom-left handwriting button: handwritten pages waiting to be filed (each can be turned into
 * text), and the pen's writing live, with or without a meeting.
 */
/** After the fee earner closes the panel mid-writing, it stays closed until the pen has rested this long. */
const REOPEN_AFTER_REST_MS = 2 * 60_000;
/** Writing counts as "now" for this long after the last stroke. */
const WRITING_NOW_MS = 30_000;

export function HandwritingLauncher() {
  const [open, setOpen] = useState(false);
  const [filing, setFiling] = useState<InkPageView | null>(null);
  const [showWaiting, setShowWaiting] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmDiscardSelected, setConfirmDiscardSelected] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkFiling, setBulkFiling] = useState(false);
  const [writingNow, setWritingNow] = useState(false);
  const [location] = useLocation();
  const pen = usePen();
  const lastInkAt = useRef(0);
  const closedWhileWriting = useRef(false);
  /** Why the panel opened by itself; cleared once the fee earner uses it, so it then stays open. */
  const autoOpened = useRef<null | "writing">(null);
  const [sending, setSending] = useState(false);
  const [sendingBusy, setSendingBusy] = useState(false);
  const { toast } = useToast();
  const { data: cases } = useQuery<Case[]>({ queryKey: ["/api/cases"], enabled: sending || bulkFiling });
  const openRef = useRef(open);
  openRef.current = open;
  // The meeting's notes window (over the call) already shows the writing: never a second copy here.
  const stripWindow = useMeetingStripWindow();
  const stripOpenRef = useRef(false);
  stripOpenRef.current = !!stripWindow && !stripWindow.closed;
  const onWritePage = location.startsWith("/write");
  const { data } = useQuery<InkPageView[] | null>({
    queryKey: UNFILED_KEY,
    refetchInterval: (query) =>
      open && (query.state.data ?? []).some((p) => p.recognitionStatus === "processing" || p.status === "open") ? 3000 : false,
  });
  const pages = Array.isArray(data) ? data : [];
  const waiting = pages.length;
  const usable = pen.access && penIsUsable(pen);

  // Selection follows the list: a page filed or discarded elsewhere drops out of it.
  const selectable = pages.filter(canSelect);
  const chosen = selectable.filter((p) => selected.has(p.id));
  const allChosen = selectable.length > 0 && chosen.length === selectable.length;
  useEffect(() => {
    setSelected((prev) => {
      const ids = new Set(pages.filter(canSelect).map((p) => p.id));
      const next = new Set(Array.from(prev).filter((id) => ids.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [data]);
  useEffect(() => {
    if (chosen.length === 0) {
      setConfirmDiscardSelected(false);
      setBulkFiling(false);
    }
  }, [chosen.length]);
  const toggleOne = (id: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const toggleAll = (on: boolean) => setSelected(on ? new Set(selectable.map((p) => p.id)) : new Set());

  // Open by itself the moment the pen starts writing, so the writing is on screen straight away.
  // Not on the write page (it already shows the whole sheet), and not again straight after the
  // fee earner closed it, until the pen has rested.
  useEffect(() => {
    if (!pen.access) return;
    let restTimer: number | undefined;
    const unsubscribe = penSession.subscribeInk(() => {
      // Held writing (waiting on a pen prompt) does not open this: the Pen menu at the top asks.
      if (penSession.activeStrokes().length === 0) return;
      const now = Date.now();
      if (closedWhileWriting.current && now - lastInkAt.current > REOPEN_AFTER_REST_MS) closedWhileWriting.current = false;
      lastInkAt.current = now;
      setWritingNow(true);
      window.clearTimeout(restTimer);
      restTimer = window.setTimeout(() => {
        setWritingNow(false);
        // Opened by the pen and not touched since: tuck away once the writing stops.
        if (autoOpened.current === "writing") {
          autoOpened.current = null;
          setOpen(false);
        }
      }, WRITING_NOW_MS);
      if (!openRef.current && !closedWhileWriting.current && !onWritePage && !stripOpenRef.current) {
        setShowWaiting(false);
        autoOpened.current = "writing";
        setOpen(true);
      }
    });
    return () => {
      unsubscribe();
      window.clearTimeout(restTimer);
    };
  }, [pen.access, onWritePage]);

  // The notes window opened over the call: tuck away a panel the pen opened by itself.
  useEffect(() => {
    if (stripWindow && autoOpened.current === "writing") {
      autoOpened.current = null;
      setOpen(false);
    }
  }, [stripWindow]);

  // The pen needs the fee earner (its password, unlocking, or "same meeting?"). That is asked in one
  // place only, the Pen menu at the top, which opens by itself; this panel just points to it.
  const needsYou = pen.access && (pen.phase === "locked" || penNeedsPassword(pen) || !!pen.askSame);

  /** Runs one action over every selected page, then reports how many went through. */
  const runOnSelected = async (action: (p: InkPageView) => Promise<unknown>, pick: (p: InkPageView) => boolean = () => true) => {
    const targets = chosen.filter(pick);
    setBulkBusy(true);
    let done = 0;
    let failed = 0;
    for (const p of targets) {
      try {
        await action(p);
        done++;
      } catch {
        failed++;
      }
    }
    await queryClient.invalidateQueries({ queryKey: UNFILED_KEY });
    setBulkBusy(false);
    return { done, failed, skipped: chosen.length - targets.length };
  };
  const plural = (n: number) => (n === 1 ? "1 page" : `${n} pages`);

  const discardSelected = async () => {
    const { done, failed } = await runOnSelected((p) => inkApi.discard(p.id));
    setConfirmDiscardSelected(false);
    setSelected(new Set());
    toast({
      title: `${plural(done)} discarded`,
      description: failed ? `${plural(failed)} could not be discarded. Please try again.` : "Discarded pages are kept in the audit trail, not deleted.",
      variant: failed ? "destructive" : undefined,
    });
  };

  const convertSelected = async () => {
    const { done, failed, skipped } = await runOnSelected((p) => inkApi.convertToText(p), canConvert);
    toast({
      title: done ? `Turning ${plural(done)} into text` : "Nothing to convert",
      description: [
        failed ? `${plural(failed)} could not be converted.` : "",
        skipped ? `${plural(skipped)} already ${skipped === 1 ? "has" : "have"} text or no writing to read.` : "",
      ].filter(Boolean).join(" ") || undefined,
      variant: failed ? "destructive" : undefined,
    });
  };

  const fileSelectedTo = async (caseId: string) => {
    const { done, failed } = await runOnSelected(async (p) => convertOnArrival(await inkApi.file(p.id, { caseId, recordingType: "file_note" })));
    queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0] ?? "").startsWith(`/api/cases/${caseId}`) });
    const matter = (cases ?? []).find((c) => c.id === caseId);
    setBulkFiling(false);
    setSelected(new Set());
    toast({
      title: `${plural(done)} filed`,
      description: failed
        ? `${plural(failed)} could not be filed and ${failed === 1 ? "is" : "are"} still waiting. Please try again.`
        : `${matter?.title ?? "The matter"} has ${done === 1 ? "it" : "them"} under Notes, turning into text now. The drawings stay with them.`,
      variant: failed ? "destructive" : undefined,
    });
  };

  const sendLiveTo = async (caseId: string) => {
    setSendingBusy(true);
    try {
      const ids = await penSession.sealForFiling();
      if (ids === false) {
        toast({ title: "Not sent yet", description: "Some writing has not reached LegalNote. Try again in a moment.", variant: "destructive" });
        return;
      }
      if (ids.length === 0) {
        toast({ title: "Nothing to send", description: "Write on the page first, then send it." });
        return;
      }
      for (const id of ids) convertOnArrival(await inkApi.file(id, { caseId, recordingType: "file_note" }));
      queryClient.invalidateQueries({ queryKey: UNFILED_KEY });
      queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0] ?? "").startsWith(`/api/cases/${caseId}`) });
      const matter = (cases ?? []).find((c) => c.id === caseId);
      toast({
        title: ids.length === 1 ? "Page sent to the matter" : `${ids.length} pages sent to the matter`,
        description: `${matter?.title ?? "It"} has it under Notes, turning into text now. The drawing stays with it.`,
      });
      setSending(false);
    } catch (error) {
      toast({ title: "Not sent", description: getApiErrorMessage(error, "Please try again."), variant: "destructive" });
    } finally {
      setSendingBusy(false);
    }
  };

  // Writing is held but the pen is not asking anything: release it if the pen is protected now.
  const [heldCount, setHeldCount] = useState(0);
  useEffect(() => {
    if (!pen.access) return;
    const unsubscribe = penSession.subscribeInk(() => setHeldCount(penSession.heldWriting()));
    return () => {
      unsubscribe();
    };
  }, [pen.access]);
  useEffect(() => {
    if (heldCount > 0 && !needsYou) penSession.showHeldIfSafe();
  }, [heldCount, needsYou, pen.facts?.passwordSet, pen.phase]);

  const close = () => {
    if (Date.now() - lastInkAt.current < REOPEN_AFTER_REST_MS) closedWhileWriting.current = true;
    setOpen(false);
  };

  useEffect(() => {
    const onOpen = () => {
      setShowWaiting(true);
      setOpen(true);
    };
    window.addEventListener(OPEN_HANDWRITING_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_HANDWRITING_EVENT, onOpen);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !filing) close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, filing]);

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={() => {
              if (open) close();
              else {
                setShowWaiting(true);
                setOpen(true);
              }
            }}
            aria-label={waiting ? `Handwritten notes, ${waiting} waiting to file` : "Handwritten notes"}
            aria-pressed={open}
            className={cn(
              "fixed bottom-6 left-6 z-[55] hidden h-14 w-14 items-center justify-center rounded-full lg:flex",
              "border border-[rgba(176,138,69,0.45)] bg-[#FFFDF8] text-[#2E221B]",
              "shadow-[0_4px_8px_-2px_rgba(46,34,27,0.18),0_12px_28px_-6px_rgba(46,34,27,0.32)]",
              "transition-[transform,box-shadow] duration-200 hover:scale-[1.04]",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              "dark:bg-[#2E221B] dark:text-[#F3E7D3]",
              open && "ring-2 ring-[#B08A45]/60 scale-[1.04]",
            )}
            data-testid="button-handwriting"
          >
            <AnimatedLegalNoteMark state="idle" tone="dark" className="h-8 w-8 dark:hidden" />
            <AnimatedLegalNoteMark state="idle" tone="light" className="hidden h-8 w-8 dark:flex" />
            {waiting > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#B08A45] text-white text-[11px] font-mono leading-[22px] text-center" data-testid="badge-handwriting-waiting">
                {waiting}
              </span>
            )}
            {penIsConnected(pen) && (
              <span className="absolute bottom-0.5 right-0.5 h-3 w-3 rounded-full bg-[#3F5640] ring-2 ring-[#FFFDF8]" aria-hidden="true" />
            )}
          </button>
        </TooltipTrigger>
        <TooltipContent side="right" className="font-sans">Handwritten notes</TooltipContent>
      </Tooltip>

      {open && (
        <div
          onPointerDown={() => {
            autoOpened.current = null;
          }}
          className="fixed left-4 right-4 z-[55] mx-auto max-w-[26rem] sm:left-6 sm:right-auto sm:mx-0 sm:w-[min(100vw-3rem,26rem)] bottom-24 max-lg:bottom-[calc(5.5rem+env(safe-area-inset-bottom,0px))]"
          role="dialog"
          aria-label="Handwritten notes"
          data-testid="handwriting-panel"
        >
          <div className="rounded-2xl border border-[rgba(176,138,69,0.35)] bg-white p-4 shadow-[0_10px_20px_-6px_rgba(46,34,27,0.25),0_24px_48px_-10px_rgba(46,34,27,0.35)] max-h-[min(78vh,44rem)] overflow-y-auto dark:bg-[#2A1F19]">
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <p className="ln-display text-xl leading-tight">Handwritten notes</p>
                <p className="text-xs text-[var(--ln-text)]">
                  {waiting === 0 ? "Nothing waiting to file" : `${waiting} page${waiting === 1 ? "" : "s"} waiting to file`}
                </p>
              </div>
              <Button size="icon" variant="ghost" className="h-8 w-8" onClick={close} aria-label="Close" data-testid="button-handwriting-close">
                <X className="h-4 w-4" />
              </Button>
            </div>

            {/* "lnw-vars" gives the pen controls their colours, as on the write page. */}
            <section className="lnw-vars rounded-xl border border-[var(--ln-hair-soft)] bg-white p-3 dark:bg-white/5" aria-label="Write now">
              <div className="flex items-center justify-between gap-2">
                <p className="ln-cap flex items-center gap-1.5">
                  {writingNow && <span className="h-2 w-2 rounded-full bg-[#C42A1C] animate-pulse" aria-hidden="true" />}
                  {writingNow ? "Writing now" : "Write now"}
                </p>
                {pen.access && <PenConnectButton small />}
              </div>
              {pen.access && penIsConnected(pen) && (needsYou || !usable) && (
                <div className="mt-2 space-y-2" data-testid="handwriting-pen-needs-you">
                  <p className="text-xs text-[var(--ln-text)]">
                    {needsYou
                      ? "Your pen needs you. Answer in the Pen menu at the top, and your writing shows here."
                      : "Your pen is connected and getting ready. Writing shows here as soon as it is."}
                  </p>
                  {!needsYou && <PenMessages max={2} />}
                </div>
              )}
              {pen.access && penIsConnected(pen) && heldCount > 0 && !needsYou && (
                <p className="mt-2 text-xs text-[#8A5A12]" data-testid="handwriting-held-note">
                  Your writing is safe and waiting for the pen to finish getting ready. It shows here as soon as it can.
                </p>
              )}
              {usable && !needsYou && (
                <div className="mt-2">
                  <PenMessages max={2} />
                </div>
              )}
              {usable ? (
                <div className="mt-2 space-y-2">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <PenInk
                        mode="lines"
                        scroll
                        minHeight={writingNow ? 200 : 120}
                        maxHeight={writingNow ? 320 : 200}
                        hint="Start writing in the notebook. It appears here as you write, and this opens by itself."
                      />
                    </div>
                    <InkLookBar />
                  </div>
                  <PenInto />
                  <PenNewNote />
                  {pen.notePageCount > 0 &&
                    (sending ? (
                      <div className="rounded-lg border border-[var(--ln-hair-soft)] bg-white p-2.5 space-y-2" data-testid="handwriting-send-picker">
                        <MatterSearchPicker
                          matters={cases ?? []}
                          value=""
                          onChange={(id) => id && void sendLiveTo(id)}
                          idPrefix="handwriting-send"
                          label={pen.notePageCount > 1 ? `Send this note (${pen.notePageCount} pages) to` : "Send this note to"}
                          autoFocus
                        />
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[11px] text-[var(--ln-text)]">{pen.notePageCount > 1 ? `All ${pen.notePageCount} pages of this note go` : "Only this note goes"} to the matter's Notes and {pen.notePageCount > 1 ? "are" : "is"} turned into text.</p>
                          <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setSending(false)} disabled={sendingBusy}>
                            {sendingBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Cancel"}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <Button size="sm" className="h-8" onClick={() => setSending(true)} data-testid="button-handwriting-send">
                        <FolderInput className="w-3.5 h-3.5" />
                        <span className="ml-1.5">{pen.notePageCount > 1 ? `Send ${pen.notePageCount} pages to a matter` : "Send to a matter"}</span>
                      </Button>
                    ))}
                </div>
              ) : (
                !penIsConnected(pen) && <p className="mt-2 text-xs text-[var(--ln-text)]">
                  {pen.access
                    ? "Connect your pen to see your writing here as you write, with or without a meeting."
                    : "Write on screen with a stylus, or add a photo of a page. No meeting needed."}
                </p>
              )}
              <div className="mt-2.5 flex flex-wrap gap-2">
                <Link href="/write" onClick={() => setOpen(false)} className="text-xs font-medium text-[var(--ln-label)] border-b border-[rgba(176,138,69,0.35)]" data-testid="link-handwriting-write">
                  Write on screen or add a photo
                </Link>
              </div>
            </section>

            {waiting > 0 && (
              <section className="mt-3" aria-label="Waiting to file">
                <button
                  type="button"
                  onClick={() => setShowWaiting((v) => !v)}
                  aria-expanded={showWaiting}
                  className="ln-cap mb-1 flex w-full items-center justify-between"
                  data-testid="button-handwriting-toggle-waiting"
                >
                  <span>Waiting to file ({waiting})</span>
                  <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", showWaiting && "rotate-180")} aria-hidden="true" />
                </button>
                {showWaiting && (<>
                {selectable.length > 1 && (
                  <label className="flex items-center gap-3 py-1.5 text-xs text-[var(--ln-text)] cursor-pointer select-none">
                    <Checkbox
                      checked={allChosen ? true : chosen.length > 0 ? "indeterminate" : false}
                      onCheckedChange={(v) => toggleAll(v === true)}
                      aria-label="Select all"
                      data-testid="checkbox-handwriting-select-all"
                    />
                    {chosen.length > 0 ? `${chosen.length} of ${selectable.length} selected` : "Select all"}
                  </label>
                )}
                <ul>
                  {pages.map((page) => (
                    <WaitingRow key={page.id} page={page} onFile={setFiling} selected={selected.has(page.id)} onSelect={toggleOne} />
                  ))}
                </ul>
                {chosen.length > 0 && (
                  <div
                    className="sticky bottom-0 -mx-1 mt-2 rounded-xl border border-[rgba(176,138,69,0.35)] bg-[#FFFDF8] p-2.5 shadow-[0_-6px_16px_-8px_rgba(46,34,27,0.25)] dark:bg-[#2E221B]"
                    data-testid="handwriting-bulk-bar"
                  >
                    {bulkFiling ? (
                      <div className="space-y-2">
                        <MatterSearchPicker
                          matters={cases ?? []}
                          value=""
                          onChange={(id) => id && void fileSelectedTo(id)}
                          idPrefix="handwriting-bulk-file"
                          label={`File ${plural(chosen.length)} to`}
                          autoFocus
                        />
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[11px] text-[var(--ln-text)]">Each page goes to the matter's Notes as a file note and is turned into text.</p>
                          <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setBulkFiling(false)} disabled={bulkBusy}>
                            {bulkBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Cancel"}
                          </Button>
                        </div>
                      </div>
                    ) : confirmDiscardSelected ? (
                      <div className="flex flex-wrap items-center gap-1 text-xs text-[var(--ln-text)]">
                        Discard {plural(chosen.length)}?
                        <Button size="sm" variant="ghost" className="h-7 px-2 text-xs text-[#A8322D]" onClick={() => void discardSelected()} disabled={bulkBusy} data-testid="button-handwriting-discard-selected-yes">
                          {bulkBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Discard"}
                        </Button>
                        <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setConfirmDiscardSelected(false)} disabled={bulkBusy}>
                          Keep
                        </Button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="mr-1 text-xs font-medium">{chosen.length} selected</span>
                        <Button size="sm" className="h-7 px-2.5 text-xs" onClick={() => setBulkFiling(true)} disabled={bulkBusy} data-testid="button-handwriting-file-selected">
                          <FolderInput className="w-3.5 h-3.5" />
                          <span className="ml-1">File to matter</span>
                        </Button>
                        {chosen.some(canConvert) && (
                          <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={() => void convertSelected()} disabled={bulkBusy} data-testid="button-handwriting-convert-selected">
                            {bulkBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
                            <span className="ml-1">Convert to text</span>
                          </Button>
                        )}
                        <Button size="sm" variant="ghost" className="h-7 px-2 text-xs text-[var(--ln-text)]" onClick={() => setConfirmDiscardSelected(true)} disabled={bulkBusy} aria-label="Discard selected pages" data-testid="button-handwriting-discard-selected">
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                        <button type="button" onClick={() => setSelected(new Set())} className="ml-auto text-xs text-[var(--ln-text)] underline underline-offset-2 hover:text-foreground">
                          Clear
                        </button>
                      </div>
                    )}
                  </div>
                )}
                <p className="mt-2 text-xs text-[var(--ln-text)]">
                  Turning a page into text reads the writing; the page itself is kept exactly as written.
                </p>
                </>)}
              </section>
            )}
          </div>
        </div>
      )}
      {filing && <FilePageDialog key={filing.id} page={filing} onClose={() => setFiling(null)} />}
    </>
  );
}
