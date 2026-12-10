import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * A scrolling box with a slim scroll bar that is always visible. Phones only show their own
 * scroll bar while a finger is moving, so a box of text otherwise gives no sign there is more.
 */
export function ScrollBox({
  className,
  children,
  "data-testid": testId,
}: {
  className?: string;
  children: ReactNode;
  "data-testid"?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<{ top: number; height: number } | null>(null);

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const { scrollTop, scrollHeight, clientHeight } = el;
    if (scrollHeight <= clientHeight + 4) {
      setThumb(null);
      return;
    }
    const height = Math.max(32, (clientHeight / scrollHeight) * clientHeight);
    const top = (scrollTop / (scrollHeight - clientHeight)) * (clientHeight - height);
    setThumb({ top, height });
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    const mo = new MutationObserver(measure);
    mo.observe(el, { childList: true, subtree: true });
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, [measure]);

  return (
    <div className="relative">
      <div ref={ref} onScroll={measure} className={cn("ln-scrollbox pr-3", className)} data-testid={testId}>
        {children}
      </div>
      {thumb && (
        <div
          className="pointer-events-none absolute bottom-1 right-0 top-1 w-1 rounded-full bg-[rgba(176,138,69,.14)]"
          aria-hidden="true"
          data-testid="scrollbox-track"
        >
          <div
            className="absolute left-0 w-1 rounded-full bg-[rgba(122,85,34,.55)]"
            style={{ top: thumb.top, height: thumb.height }}
          />
        </div>
      )}
    </div>
  );
}
