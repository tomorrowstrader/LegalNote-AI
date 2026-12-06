import { useCallback, useEffect, useRef, type ForwardedRef, type RefObject } from "react";
import { shouldRevealIntoView, REVEAL_WINDOW_MS } from "@shared/revealIntoView";

/**
 * After a click or Enter/Space inside `root`, anything that appears and is cut off
 * (a delete confirmation, a reason box, an expanded section) is scrolled into view,
 * so the user immediately sees what their action revealed.
 *
 * Background updates (polling, timers) don't count: only content that appears
 * shortly after the user's own interaction is revealed.
 */
export function attachRevealOnInteraction(
  root: HTMLElement,
  options: { scroller?: HTMLElement | null } = {},
): () => void {
  let lastInteraction = -Infinity;
  const markInteraction = () => {
    lastInteraction = performance.now();
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Enter" || event.key === " ") markInteraction();
  };
  root.addEventListener("pointerup", markInteraction, true);
  root.addEventListener("keydown", onKey, true);

  const reduceMotion =
    typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  const viewRect = () => {
    const scroller = options.scroller;
    if (scroller) {
      const r = scroller.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, height: r.height };
    }
    const h = window.visualViewport?.height ?? window.innerHeight;
    return { top: 0, bottom: h, height: h };
  };

  const skip = (el: Element) => {
    if (el.closest("[data-no-reveal]")) return true;
    const style = window.getComputedStyle(el);
    return style.position === "fixed" || style.position === "sticky" || style.display === "none";
  };

  let pending: Element | null = null;
  let timer: number | undefined;

  const check = () => {
    const el = pending;
    pending = null;
    if (!el || !el.isConnected) return;
    const since = performance.now() - lastInteraction;
    // Allow for the delay before this check runs.
    if (since > REVEAL_WINDOW_MS + 400) return;
    const r = el.getBoundingClientRect();
    const view = viewRect();
    // On pages, skip whole-page swaps (route changes, tab panels taller than the screen).
    if (!options.scroller && r.height > view.height * 0.9) return;
    if (shouldRevealIntoView({ view, element: { top: r.top, bottom: r.bottom, height: r.height }, msSinceInteraction: Math.min(since, REVEAL_WINDOW_MS) })) {
      el.scrollIntoView({ block: "nearest", behavior: reduceMotion ? "auto" : "smooth" });
    }
  };

  const observer = new MutationObserver((mutations) => {
    if (performance.now() - lastInteraction > REVEAL_WINDOW_MS) return;
    for (const mutation of mutations) {
      for (const node of Array.from(mutation.addedNodes)) {
        if (!(node instanceof HTMLElement) || skip(node)) continue;
        // Keep the first meaningful element added after the interaction.
        if (!pending || !pending.isConnected) pending = node;
      }
    }
    if (pending) {
      window.clearTimeout(timer);
      // Wait for layout and short open animations to settle.
      timer = window.setTimeout(check, 180);
    }
  });
  observer.observe(root, { childList: true, subtree: true });

  return () => {
    observer.disconnect();
    window.clearTimeout(timer);
    root.removeEventListener("pointerup", markInteraction, true);
    root.removeEventListener("keydown", onKey, true);
  };
}

/** Reveal-on-interaction for a scrolling container such as a dialog or sheet. */
export function useRevealOnInteraction(ref: RefObject<HTMLElement | null>, enabled = true) {
  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    return attachRevealOnInteraction(el, { scroller: el });
  }, [ref, enabled]);
}

/**
 * Callback ref for a scrolling container (dialog, sheet) that may mount and unmount
 * while the component stays mounted. Forwards the node to `forwarded` as well.
 */
export function useRevealRef<T extends HTMLElement>(forwarded?: ForwardedRef<T>) {
  const cleanup = useRef<(() => void) | null>(null);
  return useCallback(
    (node: T | null) => {
      cleanup.current?.();
      cleanup.current = node ? attachRevealOnInteraction(node, { scroller: node }) : null;
      if (typeof forwarded === "function") forwarded(node);
      else if (forwarded) forwarded.current = node;
    },
    [forwarded],
  );
}

/** Page-level reveal: call once at the app root. Dialogs and sheets handle their own. */
export function usePageRevealOnInteraction() {
  useEffect(() => {
    const root = document.getElementById("root");
    if (!root) return;
    return attachRevealOnInteraction(root);
  }, []);
}
