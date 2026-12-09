/**
 * How live pen ink looks on screen: colour and thickness. Display only. The saved page, the
 * picture LegalNote reads and the filed record are never changed by it.
 */
export const INK_COLOURS = [
  { id: "ink", label: "Dark brown", hex: "#2E221B" },
  { id: "black", label: "Black", hex: "#111111" },
  { id: "blue", label: "Blue", hex: "#1F3F8F" },
  { id: "red", label: "Red", hex: "#A8322D" },
  { id: "green", label: "Green", hex: "#2F6B43" },
] as const;

export const INK_WIDTHS = [
  { id: "fine", label: "Fine", scale: 0.65 },
  { id: "medium", label: "Medium", scale: 1 },
  { id: "bold", label: "Bold", scale: 1.6 },
] as const;

export type InkColourId = (typeof INK_COLOURS)[number]["id"];
export type InkWidthId = (typeof INK_WIDTHS)[number]["id"];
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
