import { useState } from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Circle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";

type FirmSummary = { id: string; selfServeSignupAt?: string | null };
type BoutiqueInfo = { seatUsage?: { used: number; pendingInvites: number } };

const dismissKey = (firmId: string) => `legalnote.firstRun.dismissed.${firmId}`;

function readDismissed(firmId: string): boolean {
  try {
    return window.localStorage.getItem(dismissKey(firmId)) === "1";
  } catch {
    return false;
  }
}

/**
 * Dashboard card for the admin of a firm that signed up online: the three things that get a firm
 * from paid to using it. Each step links to a screen that already exists, and ticks itself from
 * real data, not from clicks.
 */
export function FirstRunChecklist({ hasMatters }: { hasMatters: boolean }) {
  const { isFirmAdmin } = useAuth();
  const { data: firm } = useQuery<FirmSummary>({ queryKey: ["/api/firm"], enabled: isFirmAdmin });
  const isSelfServe = Boolean(firm?.selfServeSignupAt);
  const { data: billing } = useQuery<BoutiqueInfo>({
    queryKey: ["/api/billing/boutique"],
    enabled: isFirmAdmin && isSelfServe,
  });
  const [dismissed, setDismissed] = useState(() => (firm ? readDismissed(firm.id) : false));

  if (!isFirmAdmin || !firm || !isSelfServe || dismissed || readDismissed(firm.id)) return null;

  const invited = (billing?.seatUsage?.used ?? 0) > 1 || (billing?.seatUsage?.pendingInvites ?? 0) > 0;
  const steps = [
    {
      done: hasMatters,
      title: "Make your first recording",
      body: "Start a recording for a client meeting or call. LegalNote asks for the client's consent first and keeps a sealed record of it.",
      href: "/capture",
      cta: "Start recording",
    },
    {
      done: invited,
      title: "Invite your fee earners",
      body: "Add colleagues by email, up to the number of fee earners you subscribed for.",
      href: "/team",
      cta: "Invite colleagues",
    },
    {
      done: hasMatters,
      title: "Find your notes",
      body: "Attendance notes appear under the matter they belong to, ready for the fee earner to review and adopt.",
      href: "/cases",
      cta: "Open Matters",
    },
  ];
  if (steps.every((s) => s.done)) return null;

  const dismiss = () => {
    try {
      window.localStorage.setItem(dismissKey(firm.id), "1");
    } catch {
      // Private window: the card simply comes back next visit.
    }
    setDismissed(true);
  };

  return (
    <section
      className="mb-8 rounded-lg border border-border bg-card p-5"
      aria-labelledby="first-run-heading"
      data-testid="first-run-checklist"
    >
      <div className="flex items-start justify-between gap-4 mb-4">
        <div>
          <h2 id="first-run-heading" className="text-lg font-semibold text-foreground">
            Getting your firm started
          </h2>
          <p className="text-sm text-muted-foreground">Three steps, in any order.</p>
        </div>
        <Button variant="ghost" size="icon" onClick={dismiss} aria-label="Hide this checklist">
          <X className="h-4 w-4" />
        </Button>
      </div>
      <ol className="space-y-4">
        {steps.map((s) => (
          <li key={s.title} className="flex gap-3">
            {s.done ? (
              <CheckCircle2 className="h-5 w-5 mt-0.5 text-green-600 shrink-0" aria-label="Done" />
            ) : (
              <Circle className="h-5 w-5 mt-0.5 text-muted-foreground shrink-0" aria-label="To do" />
            )}
            <div className="min-w-0 flex-1">
              <p className={`font-medium ${s.done ? "text-muted-foreground" : "text-foreground"}`}>{s.title}</p>
              <p className="text-sm text-muted-foreground">{s.body}</p>
              {!s.done && (
                <Button asChild variant="ghost" className="px-0 h-auto mt-1 underline-offset-4 hover:underline hover:bg-transparent">
                  <Link href={s.href}>{s.cta}</Link>
                </Button>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
