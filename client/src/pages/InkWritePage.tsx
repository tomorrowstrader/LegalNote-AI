import { useMemo, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Camera, Loader2 } from "lucide-react";
import { PenPanel } from "@/components/ink/PenPanel";
import "@/components/ink/ink.css";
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
    <div className="lnw" data-testid="page-ink-write">
      <div className="lnw-in">
        {!inWindow && (
          <Link href={backTo} className="lnw-back">
            Back
          </Link>
        )}
        <header className="flex flex-col gap-3">
          <p className="lnw-cap">{caseData?.title ? caseData.title : "Handwritten notes"}</p>
          <h1 className="lnw-disp lnw-h1">
            Your own notes, <span className="lnw-gilt">kept as written</span>
          </h1>
          <p className="lnw-p">
            {where} Your writing is saved as you go and sealed when you finish. It is your own note: it never goes into a client letter.
          </p>
        </header>
        <div className="lnw-rule" aria-hidden>
          <span />
          <i />
          <span />
        </div>

        <PenPanel target={target} targetLabel={caseData?.title ?? null} onSession={setMadeSessionId} />

        <InkWritingPad target={target} onFinished={done} onSession={setMadeSessionId} />

        {!target.meetingImportId && (
          <section className="lnw-panel" aria-labelledby="photo-heading">
            <div className="lnw-panel-head">
              <div>
                <p className="lnw-cap">Plain paper</p>
                <h2 id="photo-heading" className="lnw-disp lnw-h3">
                  Add a <span className="lnw-gilt">photo</span> of a page
                </h2>
                <p className="lnw-sm" style={{ marginTop: 6 }}>
                  For notes on ordinary paper. The photo is kept as the original; it has no writing times.
                </p>
              </div>
              <input
                ref={photoRef}
                type="file"
                accept="image/jpeg,image/png"
                capture="environment"
                className="hidden"
                onChange={(e) => void onPhoto(e.target.files?.[0])}
                data-testid="input-ink-photo"
              />
              <button type="button" className="lnw-btn lnw-btn-cream" onClick={() => photoRef.current?.click()} disabled={uploading} data-testid="button-ink-photo">
                {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
                Add a photo
              </button>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
