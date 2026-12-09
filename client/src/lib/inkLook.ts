/**
 * The colour and thickness the pen writes in next. Each new stroke takes the current choice and
 * keeps it; strokes already written are never changed.
 */
import { INK_COLOURS, INK_WIDTHS, type InkColourId, type InkWidthId } from "@shared/ink";

export { INK_COLOURS, INK_WIDTHS };
export type { InkColourId, InkWidthId };
export type InkLook = { colour: InkColourId; width: InkWidthId };

const KEY = "ln.inkLook";
const DEFAULT: InkLook = { colour: "ink", width: "medium" };
const listeners = new Set<() => void>();

function read(): InkLook {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return {
      colour: INK_COLOURS.some((c) => c.id === raw?.colour) ? raw.colour : DEFAULT.colour,
      width: INK_WIDTHS.some((w) => w.id === raw?.width) ? raw.width : DEFAULT.width,
    };
  } catch {
    return DEFAULT;
  }
}

let current: InkLook = typeof localStorage === "undefined" ? DEFAULT : read();

export function getInkLook(): InkLook {
  return current;
}

export function setInkLook(change: Partial<InkLook>) {
  current = { ...current, ...change };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Private browsing: the choice lasts for this visit only.
  }
  listeners.forEach((fn) => fn());
}

export function subscribeInkLook(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export const inkColourHex = (look: InkLook) => INK_COLOURS.find((c) => c.id === look.colour)?.hex ?? INK_COLOURS[0].hex;
export const inkWidthScale = (look: InkLook) => INK_WIDTHS.find((w) => w.id === look.width)?.scale ?? 1;
