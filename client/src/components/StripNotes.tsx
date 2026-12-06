import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowUp, Loader2, Undo2 } from "lucide-react";
import { MARKED_MOMENT_LABELS, MAX_MARKED_MOMENT_TEXT, type MarkedMoment } from "@shared/markedMoments";

function clockTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

/**
 * What has been noted or flagged in this meeting, oldest first like a chat, each with the time it
 * was added. Grows as notes stack up, then scrolls, staying pinned to the newest.
 */
export function StripNoteList({
  moments,
  live,
  onUndo,
  heading,
}: {
  moments: MarkedMoment[];
  live: boolean;
  onUndo: (id: string) => void;
  heading: string;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const count = moments.length;
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [count]);
  if (!count) return null;

  return (
    <div className="lns-notes" data-testid="meeting-strip-flags">
      <p className="lns-cap">
        {heading} ({count})
      </p>
      <div ref={listRef} className="lns-notes-scroll">
        {moments.map((m) => (
          <div key={m.id} className="lns-noteitem" data-kind={m.kind}>
            <div className="lns-noteitem-head">
              <time>{clockTime(m.at)}</time>
              {m.kind !== "note" && <b>{MARKED_MOMENT_LABELS[m.kind]}</b>}
              {live && (
                <button
                  type="button"
                  className="lns-undo"
                  onClick={() => onUndo(m.id)}
                  aria-label={`Remove ${m.kind === "note" ? "note" : MARKED_MOMENT_LABELS[m.kind]} from ${clockTime(m.at)}`}
                  data-testid={`button-undo-flag-${m.id}`}
                >
                  <Undo2 />
                </button>
              )}
            </div>
            {m.text && <p>{m.text}</p>}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * A slim note box that grows as you type, then shrinks back once the note is added. Enter adds
 * the note; Shift and Enter starts a new line.
 */
export function StripNoteComposer({
  onAdd,
  busy,
  autoFocus,
}: {
  /** Resolves true once the note is saved, so the box can clear. */
  onAdd: (text: string) => Promise<boolean>;
  busy: boolean;
  autoFocus?: boolean;
}) {
  const [text, setText] = useState("");
  const boxRef = useRef<HTMLTextAreaElement>(null);

  // Fit the box to what is typed: one line when empty, up to about six lines, then it scrolls.
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [text]);

  useEffect(() => {
    if (autoFocus) boxRef.current?.focus();
  }, [autoFocus]);

  const submit = async () => {
    const value = text.trim();
    if (!value || busy) return;
    if (await onAdd(value)) setText("");
    boxRef.current?.focus();
  };

  return (
    <form
      className="lns-composer"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <textarea
        ref={boxRef}
        className="lns-composer-box"
        rows={1}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void submit();
          }
        }}
        placeholder="Add a note"
        maxLength={MAX_MARKED_MOMENT_TEXT}
        aria-label="Add a note"
        data-testid="input-strip-note"
      />
      <button
        type="submit"
        className="lns-composer-send"
        disabled={!text.trim() || busy}
        aria-label="Add note"
        data-testid="button-strip-note-add"
      >
        {busy ? <Loader2 className="lns-spin" /> : <ArrowUp />}
      </button>
    </form>
  );
}
