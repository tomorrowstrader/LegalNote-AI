import { useMemo, useRef, useState } from "react";
import { format } from "date-fns";
import { Check, Search } from "lucide-react";
import type { Case } from "@shared/schema";
import { PRACTICE_AREA_LABELS } from "@shared/schema";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { matchMatters } from "@shared/matterSearch";

type PickerMatter = Pick<Case, "id" | "title" | "clientName" | "matterReference" | "practiceArea" | "createdAt" | "archived">;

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
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const open = useMemo(() => matters.filter((m) => !m.archived), [matters]);
  const results = useMemo(() => matchMatters(open, query).slice(0, 6), [open, query]);
  const chosen = value ? open.find((m) => m.id === value) : undefined;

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
              setActive((i) => Math.min(i + 1, results.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((i) => Math.max(i - 1, 0));
            } else if (e.key === "Enter" && results[active]) {
              e.preventDefault();
              pick(results[active].id);
            }
          }}
          data-testid={`input-${idPrefix}-matter-search`}
        />
      </div>
      {query.trim() && (
        <div id={`${idPrefix}-matter-results`} role="listbox" className="overflow-hidden rounded-md border border-border" data-testid={`${idPrefix}-matter-results`}>
          {results.length === 0 ? (
            <p className="px-3 py-2.5 text-xs text-muted-foreground">No matter matches "{query.trim()}".</p>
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
          {onCreateNew && (
            <button
              type="button"
              onClick={() => onCreateNew(query.trim())}
              className="block w-full border-t border-border px-3 py-2 text-left text-xs font-medium text-accent hover:bg-muted"
              data-testid={`button-${idPrefix}-create-matter`}
            >
              {createForLabel(query.trim())}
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
