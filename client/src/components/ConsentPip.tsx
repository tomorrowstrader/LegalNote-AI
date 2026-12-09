import { useCallback, useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * A small window that stays on top of Zoom or Teams (Document Picture-in-Picture,
 * Chrome and Edge 116+). Used for the consent card so the solicitor sees it
 * without switching back to LegalNote. Safari and Firefox don't support it, so
 * the button is hidden there and the desktop alert does the job.
 */

type DocumentPip = {
  requestWindow: (options?: { width?: number; height?: number }) => Promise<Window>;
  window: Window | null;
};

export function documentPip(): DocumentPip | null {
  if (typeof window === "undefined") return null;
  return (window as unknown as { documentPictureInPicture?: DocumentPip }).documentPictureInPicture ?? null;
}

export function consentPipSupported(): boolean {
  return documentPip() !== null;
}

/** Bring the app's styles (Tailwind, theme class) into the small window. */
export function copyStyles(target: Window): void {
  // Hand over the rules this page has already loaded as constructed stylesheets. That needs no
  // network fetch (linked sheets did not load in the on-top window in some browsers, Brave among
  // them) and is allowed by the live Content-Security-Policy, which forbids inline <style>.
  // A sheet that cannot be read or adopted is linked by its address instead.
  type SheetCtor = new (options?: { baseURL?: string }) => CSSStyleSheet;
  const Ctor = (target as unknown as { CSSStyleSheet?: SheetCtor }).CSSStyleSheet;
  const adopted: CSSStyleSheet[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      if (!Ctor) throw new Error("no constructed stylesheets");
      const css = Array.from(sheet.cssRules).map((r) => r.cssText).join("\n");
      const copy = new Ctor(sheet.href ? { baseURL: sheet.href } : undefined);
      copy.replaceSync(css);
      adopted.push(copy);
    } catch {
      if (!sheet.href) continue; // Unreadable and no address: nothing to copy.
      const link = target.document.createElement("link");
      link.rel = "stylesheet";
      link.href = sheet.href;
      target.document.head.appendChild(link);
    }
  }
  if (adopted.length) target.document.adoptedStyleSheets = adopted;
  target.document.documentElement.className = document.documentElement.className;
  target.document.body.className = "bg-background text-foreground p-3";
}

export function useConsentPip(options: { width?: number; height?: number; title?: string } = {}) {
  const [pipWindow, setPipWindow] = useState<Window | null>(null);
  const width = options.width ?? 380;
  const height = options.height ?? 360;
  const title = options.title ?? "LegalNote consent";

  const open = useCallback(async () => {
    const api = documentPip();
    if (!api) return false;
    try {
      const win = await api.requestWindow({ width, height });
      win.document.title = title;
      copyStyles(win);
      win.addEventListener("pagehide", () => setPipWindow(null), { once: true });
      setPipWindow(win);
      return true;
    } catch {
      // Needs a click, and only one small window per tab.
      return false;
    }
  }, [width, height, title]);

  const close = useCallback(() => {
    pipWindow?.close();
    setPipWindow(null);
  }, [pipWindow]);

  // Close it when the component that opened it goes away.
  useEffect(() => () => pipWindow?.close(), [pipWindow]);

  return { pipWindow, open, close, supported: consentPipSupported() };
}

export function PipPortal({ pipWindow, children }: { pipWindow: Window; children: ReactNode }) {
  return createPortal(children, pipWindow.document.body);
}
