import { MeetingStrip } from "@/components/MeetingStrip";

/** The meeting strip in its own window, for browsers without always-on-top windows. */
export default function MeetingStripPage() {
  const params = new URLSearchParams(window.location.search);
  const importId = params.get("importId");
  if (!importId) {
    return <p className="p-4 text-sm text-muted-foreground">Open the meeting strip from LegalNote.</p>;
  }
  return (
    <div className="h-screen overflow-hidden bg-background p-3 text-foreground">
      <MeetingStrip importId={importId} caseTitle={params.get("caseTitle")} />
    </div>
  );
}
