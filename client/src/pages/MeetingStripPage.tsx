import { ChevronLeft } from "lucide-react";
import { useLocation } from "wouter";
import { MeetingStrip } from "@/components/MeetingStrip";

/**
 * The meeting strip as a page: in its own window on computers without always-on-top windows,
 * or inside LegalNote's tab on a phone. Either way there is a clear way back to LegalNote.
 */
export default function MeetingStripPage() {
  const [, setLocation] = useLocation();
  const params = new URLSearchParams(window.location.search);
  const importId = params.get("importId");
  const inApp = params.get("inapp") === "1";
  const coarse = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;
  // A separate window on a computer has its own close button; a tab on a phone does not.
  const showBack = inApp || coarse;

  const goBack = () => {
    if (inApp) {
      if (window.history.length > 1) window.history.back();
      else setLocation("/");
      return;
    }
    // Opened as its own tab: closing it returns to LegalNote's tab. If the browser won't, go home here.
    window.close();
    window.setTimeout(() => {
      if (!window.closed) setLocation("/");
    }, 200);
  };

  if (!importId) {
    return <p className="p-4 text-sm text-muted-foreground">Open the meeting strip from LegalNote.</p>;
  }
  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-[#FBF8F3] pt-[env(safe-area-inset-top,0px)]">
      {showBack && (
        <div className="flex h-12 shrink-0 items-center border-b border-[rgba(176,138,69,.25)] px-2">
          <button
            type="button"
            onClick={goBack}
            className="inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-[15px] font-medium text-[#2E221B] hover:bg-[rgba(176,138,69,.12)]"
            data-testid="button-strip-back"
          >
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            Back to LegalNote
          </button>
        </div>
      )}
      <div className="min-h-0 flex-1 pb-[env(safe-area-inset-bottom,0px)]">
        <MeetingStrip importId={importId} caseTitle={params.get("caseTitle")} />
      </div>
    </div>
  );
}
