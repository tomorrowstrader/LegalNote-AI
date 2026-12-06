import { createPortal } from "react-dom";
import { CalendarDays } from "lucide-react";
import { Button } from "@/components/ui/button";
import { bookACallLinkProps } from "@/lib/bookACall";

export function DemoBadge() {
  return (
    <>
      {createPortal(
        <div
          className="fixed bottom-0 left-0 right-0 z-50 flex items-center justify-between gap-4 px-6 py-3"
          style={{ background: "linear-gradient(90deg, #2E221B 0%, #3A2B21 100%)", borderTop: "1px solid rgba(217,184,112,0.28)" }}
          data-testid="demo-cta-bar"
        >
          <div className="flex flex-col gap-0.5">
            <p className="ln-display text-[17px] text-[#F6EBDD]">Exploring the demo?</p>
            <p className="text-xs text-[#CDB28C]">Book a 15-minute call to see LegalNote for your firm. No obligation.</p>
          </div>
          <a
            {...bookACallLinkProps("showroom")}
            data-testid="link-book-demo-call"
          >
            <Button size="sm" variant="cognac" className="gap-1.5 whitespace-nowrap flex-shrink-0">
              <CalendarDays className="w-3.5 h-3.5" />
              Book a call
            </Button>
          </a>
        </div>,
        document.body
      )}
    </>
  );
}
