import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { Check, Search, UserPlus } from "lucide-react";
import type { Case } from "@shared/schema";
import { PRACTICE_AREA_LABELS } from "@shared/schema";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { matchMatters } from "@shared/matterSearch";

type PickerMatter = Pick<Case, "id" | "title" | "clientName" | "matterReference" | "practiceArea" | "createdAt" | "archived"> & {
  clientId?: string | null;
};
type ClientRecord = { id: string; name: string; companyName?: string | null; email?: string | null };

/**
 * Type to file: the fee earner types part of the client, matter or reference and picks the
 * matter. Nothing is suggested or pre-selected, so a recording is only filed where they chose.
 */
export function MatterSearchPicker({
  matters,
  value,
  onChange,
  idPrefix,
  label = "Matter",
  autoFocus,
  onCreateNew,
  createLabel = "New matter",
  createForLabel = (query: string) => `New matter for "${query}"`,
  createHint,
  onPickClient,
}: {
  matters: PickerMatter[];
  value: string;
  onChange: (id: string) => void;
  idPrefix: string;
  label?: string;
  autoFocus?: boolean;
  /** Offered under the results; gets what was typed, to start a new matter with it. */
  onCreateNew?: (query: string) => void;
  /** Wording for the create link, e.g. "No matter yet" where no matter is created. */
  createLabel?: string;
  createForLabel?: (query: string) => string;
  /** One plain line under the create option saying what happens, e.g. that it can be filed later. */
  createHint?: string;
  /** Where a client with no matter yet can be chosen (booking a meeting): offered as options. */
  onPickClient?: (client: ClientRecord) => void;
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  // The client record's own name and company are searched too: they can differ from the matter's.
  const { data: clientRecords } = useQuery<ClientRecord[]>({ queryKey: ["/api/clients"], staleTime: 60_000 });
  const withNames = useMemo(() => {
    const byId = new Map((Array.isArray(clientRecords) ? clientRecords : []).map((c) => [c.id, c]));
    return matters.map((m) => {
      const c = m.clientId ? byId.get(m.clientId) : undefined;
      return c ? { ...m, alsoKnownAs: [c.name, c.companyName] } : m;
    });
  }, [matters, clientRecords]);
  const open = useMemo(() => withNames.filter((m) => !m.archived), [withNames]);
  const results = useMemo(() => matchMatters(open, query).slice(0, 50), [open, query]);
  // When nothing open matches, say why rather than only "no match".
  const archivedHits = useMemo(
    () => (query.trim() && results.length === 0 ? matchMatters(withNames.filter((m) => m.archived), query) : []),
    [withNames, query, results.length],
  );
  // Clients on the client list who have no matter yet, matching what was typed.
  const clientsWithoutMatter = useMemo(() => {
    if (!query.trim()) return [];
    const withMatter = new Set(matters.map((m) => m.clientId).filter(Boolean));
    const loose = (Array.isArray(clientRecords) ? clientRecords : [])
      .filter((c) => !withMatter.has(c.id))
      .map((c) => ({ title: c.name, clientName: c.name, alsoKnownAs: [c.companyName], id: c.id, record: c }));
    return matchMatters(loose, query).slice(0, 5);
  }, [query, matters, clientRecords]);
  const clientWithoutMatter =
    !onPickClient && results.length === 0 && archivedHits.length === 0 ? clientsWithoutMatter[0] ?? null : null;
  const chosen = value ? open.find((m) => m.id === value) : undefined;
  // Arrow keys move through a scrolling list: keep the highlighted one in view.
  useEffect(() => {
    const id = results[active]?.id;
    if (id) document.getElementById(`${idPrefix}-matter-${id}`)?.scrollIntoView({ block: "nearest" });
  }, [active, results, idPrefix]);
  /** The create option sits after the results and can be reached with the arrow keys. */
  const createIndex = onCreateNew ? results.length : -1;
  const lastIndex = onCreateNew ? results.length : results.length - 1;

  if (chosen) {
    return (
      <div className="space-y-1.5">
        <Label>{label}</Label>
        <div className="flex items-start gap-3 rounded-md border border-accent/40 bg-accent/5 px-3 py-2.5" data-testid={`${idPrefix}-matter-chosen`}>
          <Check className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium leading-snug">{chosen.clientName || "No client"}</p>
            <p className="text-xs text-muted-foreground leading-snug">{matterLine(chosen)}</p>
          </div>
          <button
            type="button"
            className="text-xs font-medium text-accent hover:underline"
            onClick={() => {
              onChange("");
              setTimeout(() => inputRef.current?.focus(), 0);
            }}
            data-testid={`button-${idPrefix}-change-matter`}
          >
            Change
          </button>
        </div>
      </div>
    );
  }

  const pick = (id: string) => {
    onChange(id);
    setQuery("");
  };

  return (
    <div className="space-y-1.5">
      <Label htmlFor={`${idPrefix}-matter-search`}>{label}</Label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          ref={inputRef}
          id={`${idPrefix}-matter-search`}
          value={query}
          autoFocus={autoFocus}
          autoComplete="off"
          role="combobox"
          aria-expanded={results.length > 0}
          aria-controls={`${idPrefix}-matter-results`}
          aria-activedescendant={results[active] ? `${idPrefix}-matter-${results[active].id}` : undefined}
          placeholder="Type the client, matter or reference"
          className="pl-9"
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((i) => Math.min(i + 1, lastIndex));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((i) => Math.max(i - 1, 0));
            } else if (e.key === "Enter" && results[active]) {
              e.preventDefault();
              pick(results[active].id);
            } else if (e.key === "Enter" && onCreateNew && query.trim() && active === createIndex) {
              e.preventDefault();
              onCreateNew(query.trim());
            }
          }}
          data-testid={`input-${idPrefix}-matter-search`}
        />
      </div>
      {query.trim() && (
        <div className="overflow-hidden rounded-md border border-border">
        {/* About four results show; more scroll. */}
        <div
          id={`${idPrefix}-matter-results`}
          role="listbox"
          className="max-h-[15rem] overflow-y-auto overscroll-contain"
          data-testid={`${idPrefix}-matter-results`}
        >
          {results.length === 0 && onPickClient && clientsWithoutMatter.length > 0 ? null : results.length === 0 ? (
            <p className="px-3 py-2.5 text-xs text-muted-foreground" data-testid={`${idPrefix}-matter-none`}>
              {archivedHits.length > 0
                ? `${archivedHits[0].clientName || archivedHits[0].title} is on an archived matter (${archivedHits[0].title}). Restore it from Matters to file to it.`
                : clientWithoutMatter
                  ? `${clientWithoutMatter.title} is a client with no matter yet. ${onCreateNew ? "Open a new matter for them below." : "Open a matter for them first."}`
                  : `No matter matches "${query.trim()}". Try part of the client's name, the matter title or its reference.`}
            </p>
          ) : (
            results.map((m, i) => (
              <button
                key={m.id}
                id={`${idPrefix}-matter-${m.id}`}
                type="button"
                role="option"
                aria-selected={i === active}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(m.id)}
                className={`block w-full border-b border-border px-3 py-2 text-left last:border-b-0 ${i === active ? "bg-muted" : "bg-background"}`}
                data-testid={`option-${idPrefix}-matter-${m.id}`}
              >
                <span className="block text-sm font-medium leading-snug">{m.clientName || "No client"}</span>
                <span className="block text-xs text-muted-foreground leading-snug">{matterLine(m)}</span>
              </button>
            ))
          )}
          {onPickClient &&
            clientsWithoutMatter.map((c) => (
              <button
                key={`client-${c.id}`}
                type="button"
                role="option"
                aria-selected={false}
                onClick={() => {
                  onPickClient(c.record);
                  setQuery("");
                }}
                className="block w-full border-t border-border px-3 py-2 text-left bg-background hover:bg-muted"
                data-testid={`option-${idPrefix}-client-${c.id}`}
              >
                <span className="block text-sm font-medium leading-snug">{c.title}</span>
                <span className="block text-xs text-muted-foreground leading-snug">Client, no matter yet</span>
              </button>
            ))}
        </div>
          {onCreateNew && (
            <button
              type="button"
              role="option"
              aria-selected={active === createIndex}
              onMouseEnter={() => setActive(createIndex)}
              onClick={() => onCreateNew(query.trim())}
              className={`flex w-full items-start gap-3 border-t border-border px-3 py-2.5 text-left ${
                active === createIndex ? "bg-accent/10" : "bg-background hover:bg-accent/10"
              }`}
              data-testid={`button-${idPrefix}-create-matter`}
            >
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-accent/40 bg-accent/10 text-accent">
                <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium leading-snug text-foreground">{createForLabel(query.trim())}</span>
                {createHint && <span className="block text-xs text-muted-foreground leading-snug">{createHint}</span>}
              </span>
              {active === createIndex && (
                <kbd className="mt-1 shrink-0 rounded border border-border px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">Enter</kbd>
              )}
            </button>
          )}
        </div>
      )}
      {!query.trim() && onCreateNew && (
        <button
          type="button"
          onClick={() => onCreateNew("")}
          className="text-xs font-medium text-accent hover:underline"
          data-testid={`button-${idPrefix}-new-matter`}
        >
          {createLabel}
        </button>
      )}
    </div>
  );
}

function matterLine(m: PickerMatter): string {
  const parts = [m.title];
  if (m.matterReference) parts.push(`Ref ${m.matterReference}`);
  if (m.practiceArea) parts.push(PRACTICE_AREA_LABELS[m.practiceArea as keyof typeof PRACTICE_AREA_LABELS] ?? m.practiceArea);
  if (m.createdAt) parts.push(`Opened ${format(new Date(m.createdAt), "d MMM yyyy")}`);
  return parts.join(" · ");
}
