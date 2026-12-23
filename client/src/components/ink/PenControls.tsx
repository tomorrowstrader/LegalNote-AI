import { useEffect, useState } from "react";
import "./ink.css";
import { ShieldCheck } from "lucide-react";
import { penIsConnected, penIsUsable, penNeedsPassword, penSession, usePen } from "@/lib/penSession";

const digits = (v: string) => v.replace(/\D/g, "").slice(0, 4);

/** Connect button: the Chrome chooser needs a click in the main LegalNote window. */
export function PenConnectButton({ small }: { small?: boolean }) {
  const pen = usePen();
  const connected = penIsConnected(pen);
  if (connected) {
    return (
      <button type="button" className={`lnw-btn lnw-btn-firm${small ? " lnw-btn-sm" : ""}`} onClick={() => penSession.disconnect()} data-testid="button-pen-disconnect">
        Disconnect
      </button>
    );
  }
  return (
    <button
      type="button"
      className={`lnw-btn${small ? " lnw-btn-sm" : ""}`}
      onClick={(e) => void penSession.connect(e.view as unknown as Window | null)}
      disabled={!pen.supported || pen.phase === "loading" || pen.phase === "picking"}
      data-testid="button-pen-connect"
    >
      <span className="lnw-orb" aria-hidden />
      {pen.phase === "loading" ? "Getting ready…" : pen.phase === "picking" ? "Choose your pen…" : "Connect pen"}
    </button>
  );
}

/** iPhone-style battery: fills and turns amber, then red, as the pen runs down. */
export function PenBattery({ percent }: { percent: number | null }) {
  if (percent === null) return null;
  const p = Math.max(0, Math.min(100, Math.round(percent)));
  const level = p <= 20 ? "low" : p <= 40 ? "mid" : "ok";
  return (
    <span className="lnw-batt" data-level={level} role="img" aria-label={`Pen battery ${p}%`} title={`Pen battery ${p}%`} data-testid="pen-battery">
      <span className="lnw-batt-body" aria-hidden>
        <span className="lnw-batt-fill" style={{ width: `${Math.max(p, 4)}%` }} />
      </span>
      {p}%
    </span>
  );
}

/**
 * Battery and whether the pen is secured, nothing else. The pen's clock is still read against
 * LegalNote's on every connect and pages are timed by that reading; the fee earner needn't see it.
 */
export function PenFactsList() {
  const pen = usePen();
  if (!pen.facts || !penIsConnected(pen)) return null;
  return (
    <div className="lnw-status" data-testid="pen-status">
      <PenBattery percent={pen.facts.battery} />
      {pen.facts.passwordSet && (
        <span className="lnw-secure" data-testid="pen-secured">
          <ShieldCheck aria-hidden />
          Secured
        </span>
      )}
    </div>
  );
}

/** What needs the fee earner now: a password to set, the pen to unlock, or "same meeting?". */
export function PenAttention() {
  const pen = usePen();
  const [pwd, setPwd] = useState({ a: "", b: "" });
  const [unlockValue, setUnlockValue] = useState("");
  useEffect(() => setPwd({ a: "", b: "" }), [pen.passwordVersion]);

  return (
    <>
      {penNeedsPassword(pen) && (
        <div className="lnw-note lnw-note-warn" role="alert" data-testid="pen-set-password">
          <p>
            <strong>Secure your LegalNote SmartPen with a 4-digit password.</strong>
          </p>
          <div className="lnw-row">
            <input className="lnw-input" type="password" inputMode="numeric" autoComplete="new-password" maxLength={4} placeholder="4 digits" value={pwd.a} onChange={(e) => setPwd({ ...pwd, a: digits(e.target.value) })} aria-label="New pen password" />
            <input className="lnw-input" type="password" inputMode="numeric" autoComplete="new-password" maxLength={4} placeholder="Again" value={pwd.b} onChange={(e) => setPwd({ ...pwd, b: digits(e.target.value) })} aria-label="New pen password again" />
            <button
              type="button"
              className="lnw-btn lnw-btn-cog"
              disabled={pen.passwordBusy !== null || pwd.a.length !== 4 || pwd.a !== pwd.b || pwd.a === "0000"}
              onClick={() => penSession.setPassword(pwd.a)}
              data-testid="button-pen-set-password"
            >
              {pen.passwordBusy === "set" ? "Setting…" : "Set password"}
            </button>
          </div>
          <p className="lnw-sm">
            {pwd.a.length === 4 && pwd.b.length === 4 && pwd.a !== pwd.b
              ? "The two entries do not match."
              : pwd.a === "0000"
                ? "0000 cannot be used."
                : `Keep it safe: ${pen.facts?.maxTries ?? 10} wrong tries wipe the pen's stored pages.`}
          </p>
        </div>
      )}

      {pen.phase === "locked" && pen.unlock && (
        <div className="lnw-note" role="alert" data-testid="pen-unlock">
          <p>
            <strong>Enter your pen password.</strong> {Math.max(0, pen.unlock.max - pen.unlock.tries)} tries left before the pen wipes its stored pages.
          </p>
          <div className="lnw-row">
            <input className="lnw-input" type="password" inputMode="numeric" autoComplete="off" maxLength={4} value={unlockValue} onChange={(e) => setUnlockValue(digits(e.target.value))} aria-label="Pen password" />
            <button
              type="button"
              className="lnw-btn"
              disabled={unlockValue.length !== 4}
              onClick={() => {
                penSession.unlockPen(unlockValue);
                setUnlockValue("");
              }}
            >
              Unlock
            </button>
          </div>
        </div>
      )}

      {pen.askSame && (
        <div className="lnw-note lnw-note-warn" role="alert" data-testid="pen-same-meeting">
          <p>
            Still <strong>{pen.into.label || "the same meeting"}</strong>?{" "}
            {pen.askSame.minutes === null ? "The meeting has finished." : `You paused for ${pen.askSame.minutes} minutes.`}
          </p>
          <div className="lnw-row">
            <button type="button" className="lnw-btn" onClick={() => void penSession.answerSame(true)}>
              Yes, same meeting
            </button>
            <button type="button" className="lnw-btn lnw-btn-cream" onClick={() => void penSession.answerSame(false)}>
              No, a different meeting
            </button>
          </div>
        </div>
      )}
    </>
  );
}

/** Bring in pages written away from LegalNote, and choose whether the pen keeps them. */
export function PenSyncRow() {
  const pen = usePen();
  if (!penIsUsable(pen)) return null;
  const s = pen.syncing;
  return (
    <div className="lnw-row lnw-row-between">
      <label className="lnw-check">
        <input type="checkbox" checked={pen.removeAfter} onChange={(e) => penSession.setRemoveAfter(e.target.checked)} />
        Remove pages from the pen once sealed
      </label>
      <button type="button" className="lnw-btn lnw-btn-cream" onClick={() => penSession.startSync()} disabled={!!s || !pen.clockDone} data-testid="button-pen-sync">
        {s
          ? s.saving
            ? "Saving pages…"
            : `Bringing in pages${s.total > 1 ? ` (${s.done + 1} of ${s.total})` : ""}… ${Math.round(s.percent)}%`
          : "Bring in pages from the pen"}
      </button>
    </div>
  );
}

/** Change the pen's password. The pen checks the current one; LegalNote never sees the digits. */
export function PenChangePassword() {
  const pen = usePen();
  const [change, setChange] = useState<null | { old: string; a: string; b: string }>(null);
  useEffect(() => setChange(null), [pen.passwordVersion]);
  if (!penIsUsable(pen)) return null;
  if (!change) {
    return (
      <button type="button" className="lnw-link" onClick={() => setChange({ old: "", a: "", b: "" })} data-testid="button-pen-change-password">
        Change pen password
      </button>
    );
  }
  const busy = pen.passwordBusy === "change";
  return (
    <div className="lnw-note" data-testid="pen-change-password">
      <p>
        <strong>Change the pen password.</strong>
      </p>
      <div className="lnw-row">
        <input className="lnw-input" type="password" inputMode="numeric" autoComplete="current-password" maxLength={4} placeholder="Current" value={change.old} onChange={(e) => setChange({ ...change, old: digits(e.target.value) })} aria-label="Current pen password" />
        <input className="lnw-input" type="password" inputMode="numeric" autoComplete="new-password" maxLength={4} placeholder="New" value={change.a} onChange={(e) => setChange({ ...change, a: digits(e.target.value) })} aria-label="New pen password" />
        <input className="lnw-input" type="password" inputMode="numeric" autoComplete="new-password" maxLength={4} placeholder="Again" value={change.b} onChange={(e) => setChange({ ...change, b: digits(e.target.value) })} aria-label="New pen password again" />
        <button
          type="button"
          className="lnw-btn lnw-btn-cog"
          disabled={busy || change.old.length !== 4 || change.a.length !== 4 || change.a !== change.b || change.a === "0000" || change.a === change.old}
          onClick={() => penSession.changePassword(change.old, change.a)}
          data-testid="button-pen-confirm-change"
        >
          {busy ? "Changing…" : "Change password"}
        </button>
        <button type="button" className="lnw-btn lnw-btn-ghost" disabled={busy} onClick={() => setChange(null)}>
          Cancel
        </button>
      </div>
      <p className="lnw-sm">
        {change.a.length === 4 && change.b.length === 4 && change.a !== change.b
          ? "The two new entries do not match."
          : change.a === "0000"
            ? "0000 cannot be used."
            : "LegalNote can't recover a forgotten password. Bring in your pages first."}
      </p>
    </div>
  );
}

/** The latest messages about the pen. */
export function PenMessages({ max = 6, problemsOnly = false }: { max?: number; problemsOnly?: boolean }) {
  const pen = usePen();
  const lines = problemsOnly ? pen.lines.filter((l) => l.tone === "warn" || l.tone === "bad") : pen.lines;
  if (lines.length === 0) return null;
  return (
    <ul className="lnw-log" aria-live="polite">
      {lines.slice(0, max).map((l, i) => (
        <li key={i} data-tone={l.tone}>
          {l.text}
        </li>
      ))}
    </ul>
  );
}

/** Where pen writing goes now, in words. */
export function PenInto() {
  const pen = usePen();
  return (
    <p className="lnw-sm" data-testid="pen-into">
      Saving as you write, into <strong>{pen.into.unfiled ? "Unfiled pages, for you to file" : pen.into.label || "this meeting"}</strong>.
    </p>
  );
}

/**
 * Where one note ends and the next begins, said by the fee earner and never guessed from a gap on
 * the paper. In a meeting, a new note is kept apart from it until they go back.
 */
export function PenNewNote() {
  const pen = usePen();
  if (!pen.setAside && pen.notePageCount === 0) return null;
  return (
    <div className="lnw-row" data-testid="pen-new-note">
      {pen.notePageCount > 0 && (
        <button
          type="button"
          className="lnw-btn lnw-btn-cream lnw-btn-sm"
          title={pen.into.unfiled ? "This note is kept in Unfiled pages" : "For another client or matter. This meeting's note is saved"}
          onClick={() => penSession.startNewNote()}
          data-testid="button-pen-new-note"
        >
          Start new note
        </button>
      )}
      {pen.setAside && (
        <button type="button" className="lnw-link" onClick={() => penSession.returnToMeeting()} data-testid="button-pen-return-meeting">
          Back to {pen.setAside.label || "the meeting"}
        </button>
      )}
    </div>
  );
}

export function PenUnsupported() {
  const pen = usePen();
  if (pen.supported) return null;
  return (
    <p className="lnw-note lnw-note-warn">
      This browser can&apos;t connect a pen. Use Chrome or Edge on a computer. Your pages stay on the pen until then.
    </p>
  );
}
