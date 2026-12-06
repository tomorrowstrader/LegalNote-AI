import { useEffect, useState } from "react";
import "./ink.css";
import { fmtPenOffset, penIsConnected, penIsUsable, penNeedsPassword, penSession, usePen } from "@/lib/penSession";

const digits = (v: string) => v.replace(/\D/g, "").slice(0, 4);

/** Connect button: the Chrome chooser needs a click in the main LegalNote window. */
export function PenConnectButton({ small }: { small?: boolean }) {
  const pen = usePen();
  const connected = penIsConnected(pen);
  if (connected) {
    return (
      <button type="button" className={`lnw-btn lnw-btn-cream${small ? " lnw-btn-sm" : ""}`} onClick={() => penSession.disconnect()} data-testid="button-pen-disconnect">
        Disconnect
      </button>
    );
  }
  return (
    <button
      type="button"
      className={`lnw-btn${small ? " lnw-btn-sm" : ""}`}
      onClick={() => void penSession.connect()}
      disabled={!pen.supported || pen.phase === "loading" || pen.phase === "picking"}
      data-testid="button-pen-connect"
    >
      <span className="lnw-orb" aria-hidden />
      {pen.phase === "loading" ? "Getting ready…" : pen.phase === "picking" ? "Choose your pen…" : "Connect pen"}
    </button>
  );
}

/** The pen's facts: battery, clock and password. */
export function PenFactsList() {
  const pen = usePen();
  const { facts, clock, clockDone } = pen;
  if (!facts) return null;
  return (
    <dl className="lnw-facts">
      <div><dt>Pen</dt><dd>{facts.name}</dd></div>
      <div><dt>Battery</dt><dd className={facts.battery !== null && facts.battery < 20 ? "lnw-warn" : ""}>{facts.battery ?? "?"}%</dd></div>
      <div>
        <dt>Clock</dt>
        <dd>
          {clock ? (
            <>
              {fmtPenOffset(clock.offsetMs)} when connected
              {clock.afterResetMs !== null ? `, now ${fmtPenOffset(clock.afterResetMs)}` : clockDone ? "" : ", setting…"}
            </>
          ) : (
            "reading…"
          )}
        </dd>
      </div>
      <div><dt>Password</dt><dd className={facts.passwordSet ? "" : "lnw-warn"}>{facts.passwordSet ? "Set" : "Not set"}</dd></div>
    </dl>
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
            <strong>Set a password to use this pen.</strong> Without one, anyone nearby could connect to it and read pages stored on it. Anything you write
            now is held safely and saved once the password is set.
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
                : "Keep it somewhere safe: after too many wrong tries the pen erases what it stores."}
          </p>
        </div>
      )}

      {pen.phase === "locked" && pen.unlock && (
        <div className="lnw-note" role="alert" data-testid="pen-unlock">
          <p>Enter the pen&apos;s password. {Math.max(0, pen.unlock.max - pen.unlock.tries)} tries left before the pen erases what it stores.</p>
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
            You stopped writing for {pen.askSame.minutes} minutes. Is this still <strong>{pen.into.label || "the same meeting"}</strong>? Nothing new is saved
            until you answer.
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
        <strong>Change the pen&apos;s password.</strong> The pen checks the current one; LegalNote never sees the digits.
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
            : "Forgotten the current one? LegalNote cannot recover it. Bring in your pages before trying, because too many wrong tries make the pen erase what it stores."}
      </p>
    </div>
  );
}

/** The latest messages about the pen. */
export function PenMessages({ max = 6 }: { max?: number }) {
  const pen = usePen();
  if (pen.lines.length === 0) return null;
  return (
    <ul className="lnw-log" aria-live="polite">
      {pen.lines.slice(0, max).map((l, i) => (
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
      Writing now goes into <strong>{pen.into.unfiled ? "Unfiled pages, for you to file" : pen.into.label || "this meeting"}</strong>.
    </p>
  );
}

export function PenUnsupported() {
  const pen = usePen();
  if (pen.supported) return null;
  return (
    <p className="lnw-note lnw-note-warn">
      This browser cannot reach a pen. Use Chrome or Edge on a computer. Safari, Firefox, and any browser on an iPhone or iPad do not allow it. Pages written
      meanwhile stay safely on the pen until you connect from a computer.
    </p>
  );
}
