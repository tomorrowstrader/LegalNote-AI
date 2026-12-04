import { useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Camera, Loader2, PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InkWritingPad } from "@/components/ink/InkWritingPad";
import { inkApi, type InkTarget } from "@/lib/ink";
import { queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

/**
 * Write handwritten notes for a meeting (or for later filing).
 *   /write?caseId=…&sessionId=…   pages join that session
 *   /write?importId=…             pages join a live bot meeting, then its session
 *   /write                        pages wait in Unfiled pages on the dashboard
 */
export default function InkWritePage() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const photoRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const initialTarget: InkTarget = useMemo(
    () => ({
      caseId: params.get("caseId"),
      meetingSessionId: params.get("sessionId"),
      meetingImportId: params.get("importId"),
      recordingType: params.get("recordingType"),
    }),
    [params],
  );
  const [madeSessionId, setMadeSessionId] = useState<string | null>(null);
  const target: InkTarget = madeSessionId
    ? { caseId: initialTarget.caseId, meetingSessionId: madeSessionId }
    : initialTarget;
  const inWindow = params.get("window") === "1";

  const { data: caseData } = useQuery<{ title?: string } | null>({
    queryKey: [`/api/cases/${target.caseId}`],
    enabled: !!target.caseId,
  });

  const backTo = target.caseId
    ? `/case/${target.caseId}${target.meetingSessionId ? `?sessionId=${target.meetingSessionId}&tab=handwritten` : ""}`
    : "/";
  const where = target.meetingImportId
    ? "Pages join this meeting and its attendance note."
    : target.meetingSessionId
      ? "Pages join this meeting and its attendance note."
      : target.caseId
        ? "Pages become a handwritten session on this matter, and its note can be made from them."
        : "Pages wait under Unfiled pages on your dashboard until you file them to a matter.";

  const done = (count: number) => {
    queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0] ?? "").includes("/ink") });
    if (count > 0) toast({ title: `${count} page${count === 1 ? "" : "s"} saved`, description: "LegalNote is reading them now." });
    if (inWindow) window.close();
    else setLocation(backTo);
  };

  const onPhoto = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const page = await inkApi.uploadPhoto(target, file);
      if (page.meetingSessionId && !target.meetingSessionId) setMadeSessionId(page.meetingSessionId);
      toast({ title: "Photo added", description: "LegalNote is reading it now. The photo is kept as the original." });
      queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0] ?? "").includes("/ink") });
    } catch (error: any) {
      toast({ title: "The photo could not be added", description: error?.message, variant: "destructive" });
    } finally {
      setUploading(false);
      if (photoRef.current) photoRef.current.value = "";
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 py-6 space-y-4" data-testid="page-ink-write">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold flex items-center gap-2">
            <PenLine className="w-5 h-5" /> Handwritten notes
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            {caseData?.title ? `${caseData.title}. ` : ""}
            {where} Your writing is saved as you go. It is your own note: it never goes into a client letter.
          </p>
        </div>
        {!target.meetingImportId && (
          <>
            <input
              ref={photoRef}
              type="file"
              accept="image/jpeg,image/png"
              capture="environment"
              className="hidden"
              onChange={(e) => void onPhoto(e.target.files?.[0])}
              data-testid="input-ink-photo"
            />
            <Button variant="outline" size="sm" onClick={() => photoRef.current?.click()} disabled={uploading} data-testid="button-ink-photo">
              {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4 mr-1.5" />}
              Add a photo of a page
            </Button>
          </>
        )}
      </div>
      <InkWritingPad target={target} onFinished={done} onSession={setMadeSessionId} />
    </div>
  );
}
