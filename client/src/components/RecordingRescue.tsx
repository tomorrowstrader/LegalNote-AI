import { useEffect, useRef } from "react";
import { useLocation } from "wouter";
import { FolderOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { queryClient } from "@/lib/queryClient";
import { runRecordingRescue } from "@/lib/recordingRescue";
import { INTERRUPTED_RECORDINGS_KEY } from "@/hooks/useInterruptedRecordings";

function OpenMatterAction({ caseId }: { caseId: string }) {
  const [, setLocation] = useLocation();
  return (
    <Button variant="outline" size="sm" className="gap-1" onClick={() => setLocation(`/case/${caseId}`)}>
      <FolderOpen className="w-4 h-4" />
      Open matter
    </Button>
  );
}

function ViewDashboardAction() {
  const [, setLocation] = useLocation();
  return (
    <Button variant="outline" size="sm" onClick={() => setLocation("/")}>
      View
    </Button>
  );
}

/**
 * Runs quietly after sign-in and whenever the connection returns: uploads audio
 * left on this device, recovers what the server then holds in full, and leaves
 * anything else on the dashboard. It never blocks the screen.
 */
export function RecordingRescue({ enabled }: { enabled: boolean }) {
  const { toast } = useToast();
  const [location] = useLocation();
  const locationRef = useRef(location);
  locationRef.current = location;
  const toldAboutWaiting = useRef(false);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;

    const run = async () => {
      try {
        const outcome = await runRecordingRescue();
        if (cancelled) return;
        queryClient.setQueryData(INTERRUPTED_RECORDINGS_KEY, outcome.waiting);

        for (const item of outcome.recovered) {
          const minutes = Math.max(1, Math.round(item.durationSeconds / 60));
          toast({
            title: "Interrupted recording recovered",
            description: item.hasConsent
              ? `${minutes} min of audio was saved to a new matter.`
              : `${minutes} min of audio was saved to a new matter. Consent wasn't confirmed during this recording.`,
            action: <OpenMatterAction caseId={item.caseId} />,
          });
        }
        if (outcome.recovered.length > 0) {
          queryClient.invalidateQueries({ queryKey: ["/api/cases"] });
        }

        // The dashboard shows waiting recordings itself; elsewhere, say so once.
        if (outcome.waiting.length > 0 && locationRef.current !== "/" && !toldAboutWaiting.current) {
          toldAboutWaiting.current = true;
          toast({
            title:
              outcome.waiting.length === 1
                ? "An interrupted recording is waiting"
                : `${outcome.waiting.length} interrupted recordings are waiting`,
            description: "It's saved. Recover it from the dashboard when you're ready.",
            action: <ViewDashboardAction />,
          });
        }
      } catch (error) {
        console.warn("[Recovery] Quiet pass failed:", error);
      }
    };

    const timer = window.setTimeout(run, 2000);
    const onOnline = () => void run();
    window.addEventListener("online", onOnline);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.removeEventListener("online", onOnline);
    };
  }, [enabled, toast]);

  return null;
}
