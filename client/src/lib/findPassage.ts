/**
 * Scroll to and mark the first place a search term appears in an open note.
 * Uses the CSS Custom Highlight API so the editor's DOM is never modified
 * (wrapping text in <mark> would corrupt a TipTap document). Where the API is
 * missing, it still scrolls the passage into view.
 */
const HIGHLIGHT_NAME = "ln-search";

function textNodesUnder(root: Element): Text[] {
  const out: Text[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    if (node.nodeValue && node.nodeValue.trim()) out.push(node as Text);
    node = walker.nextNode();
  }
  return out;
}

/** Returns true once the term was found and marked. */
export function highlightFirstPassage(roots: Element[], term: string): boolean {
  const needle = term.trim().toLowerCase();
  if (!needle) return false;
  for (const root of roots) {
    for (const node of textNodesUnder(root)) {
      const pos = node.nodeValue!.toLowerCase().indexOf(needle);
      if (pos === -1) continue;
      const range = document.createRange();
      range.setStart(node, pos);
      range.setEnd(node, pos + needle.length);
      node.parentElement?.scrollIntoView({ behavior: "smooth", block: "center" });
      const css = (globalThis as { CSS?: { highlights?: Map<string, unknown> } }).CSS;
      const HighlightCtor = (globalThis as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
      if (css?.highlights && HighlightCtor) {
        css.highlights.set(HIGHLIGHT_NAME, new HighlightCtor(range));
        window.setTimeout(() => css.highlights?.delete(HIGHLIGHT_NAME), 8000);
      }
      return true;
    }
  }
  return false;
}

/** Notes render after their data loads, so look again for a few seconds. */
export function findPassageWhenReady(selector: string, term: string, timeoutMs = 6000): () => void {
  const started = Date.now();
  let timer: number | undefined;
  const attempt = () => {
    const roots = Array.from(document.querySelectorAll(selector));
    if (roots.length && highlightFirstPassage(roots, term)) return;
    if (Date.now() - started < timeoutMs) timer = window.setTimeout(attempt, 300);
  };
  timer = window.setTimeout(attempt, 400);
  return () => window.clearTimeout(timer);
}
