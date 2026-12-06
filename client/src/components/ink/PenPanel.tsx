import { Link } from "wouter";
import type { InkTarget } from "@/lib/ink";
import { penIsConnected, penIsUsable, penSession, usePen, usePenTarget } from "@/lib/penSession";
import { PenInk } from "./PenInk";
import {
  PenAttention,
  PenChangePassword,
  PenConnectButton,
  PenFactsList,
  PenInto,
  PenMessages,
  PenSyncRow,
  PenUnsupported,
} from "./PenControls";

/**
 * The smartpen on the write page: the whole sheet as it is written, for the meeting this page was
 * opened for. The connection itself belongs to the app (see penSession), so leaving this page
 * keeps the pen connected; writing then goes to the meeting strip's meeting or Unfiled pages.
 */
export function PenPanel({
  target,
  targetLabel,
  onSession,
}: {
  /** Null: this page only shows the pen; writing goes wherever it already goes (the meeting
   *  strip's meeting, or Unfiled pages). */
  target: InkTarget | null;
  /** What live writing goes into, in words (the meeting or matter name). */
  targetLabel?: string | null;
  onSession?: (sessionId: string) => void;
}) {
  const pen = usePen();
  usePenTarget(pen.access ? target : null, targetLabel ?? null, onSession);
  if (!pen.access) return null;

  const usable = penIsUsable(pen);

  return (
    <section className="lnw-panel" aria-labelledby="pen-heading" data-testid="panel-pen">
      <div className="lnw-panel-head">
        <div>
          <p className="lnw-cap">Smartpen · testing</p>
          <h2 id="pen-heading" className="lnw-disp lnw-h3">
            Write on <span className="lnw-gilt">paper</span>, kept in LegalNote
          </h2>
        </div>
        <PenConnectButton />
      </div>

      <PenUnsupported />

      {pen.phase === "idle" && pen.supported && !pen.facts && (
        <p className="lnw-sm">
          Switch the pen on, then Connect pen and choose it in the list. The first time, LegalNote registers the pen to you and asks you to set its password.
          Once connected, the pen stays connected while you move around LegalNote.
        </p>
      )}

      <PenFactsList />
      <PenAttention />

      {usable && (
        <>
          <PenInto />
          <PenInk mode="page" hint="Write in the Ncode notebook. It appears here as you write." />
          <div className="lnw-row lnw-row-between">
            <PenChangePassword />
            <button
              type="button"
              className="lnw-btn"
              onClick={() => void penSession.saveLive()}
              disabled={pen.livePageCount === 0}
              data-testid="button-pen-finish"
            >
              Save pen pages
            </button>
          </div>
          <PenSyncRow />
          <p className="lnw-sm">
            Pages written while the pen was not connected come in to Unfiled pages, split so that no page mixes two meetings, with the meeting they were
            written in suggested for you to confirm.
            {pen.syncedToFile > 0 && (
              <>
                {" "}
                <Link href="/" className="lnw-back">
                  File the {pen.syncedToFile} page{pen.syncedToFile === 1 ? "" : "s"} now
                </Link>
              </>
            )}
          </p>
        </>
      )}

      {penIsConnected(pen) || pen.lines.length ? <PenMessages /> : null}
    </section>
  );
}
