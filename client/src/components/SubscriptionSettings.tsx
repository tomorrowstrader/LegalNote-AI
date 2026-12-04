import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useAuth } from "@/hooks/useAuth";
import { apiRequest, getApiErrorMessage } from "@/lib/queryClient";
import { formatRefundLastDay, type RefundEligibility } from "@shared/refundWindow";

type BoutiqueInfo = {
  hasPaidAccess: boolean;
  subscriptionStatus: string | null;
  subscriptionSeatQuantity: number | null;
  selfServe: boolean;
  refund: RefundEligibility;
};

/**
 * Settings > Firm: the firm's subscription, and the first-month cancel and refund for firms that
 * signed up online. Firm admins only. No LegalNote person is involved.
 */
export function SubscriptionSettings() {
  const { isFirmAdmin } = useAuth();
  const { data, refetch } = useQuery<BoutiqueInfo>({ queryKey: ["/api/billing/boutique"], enabled: isFirmAdmin });
  const [open, setOpen] = useState(false);
  const [understood, setUnderstood] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const refund = useMutation({
    mutationFn: () => apiRequest("POST", "/api/billing/cancel-and-refund", { confirm: true }),
    onSuccess: () => {
      setDone(true);
      setOpen(false);
      refetch();
    },
    onError: (err) => setError(getApiErrorMessage(err, "Couldn't cancel. Please try again.")),
  });

  const [endsAt, setEndsAt] = useState<string | null>(null);
  const [periodEndError, setPeriodEndError] = useState<string | null>(null);
  const periodEnd = useMutation({
    mutationFn: () => apiRequest<{ endsAt: string | null }>("POST", "/api/billing/cancel-at-period-end", { confirm: true }),
    onSuccess: (r) => setEndsAt(r.endsAt ?? new Date().toISOString()),
    onError: (err) => setPeriodEndError(getApiErrorMessage(err, "Couldn't cancel. Please try again.")),
  });

  if (!isFirmAdmin || !data || !data.selfServe) return null;

  const status = (data.subscriptionStatus || "").toLowerCase();
  const eligible = data.refund.eligible;

  return (
    <Card data-testid="card-subscription">
      <CardHeader>
        <CardTitle>Subscription</CardTitle>
        <CardDescription>
          {status === "active" || status === "trialing" || status === "past_due"
            ? `Active, ${data.subscriptionSeatQuantity ?? 1} fee earner${(data.subscriptionSeatQuantity ?? 1) === 1 ? "" : "s"}.`
            : status === "canceled"
              ? "Cancelled."
              : "Not active."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {done && (
          <p className="text-sm text-foreground" role="status">
            Your subscription is cancelled and your first payment is being refunded. Refunds usually reach the card within 5 to 10 working days.
          </p>
        )}
        {eligible && !done && (
          <>
            <p className="text-sm text-muted-foreground">
              You can cancel and have your first payment refunded in full until {formatRefundLastDay(data.refund.lastDay)}.
            </p>
            <Button variant="outline" onClick={() => { setError(null); setUnderstood(false); setOpen(true); }} data-testid="button-cancel-refund">
              Cancel and refund
            </Button>
          </>
        )}
        {!eligible && !done && (status === "active" || status === "past_due") && (
          endsAt ? (
            <p className="text-sm text-foreground" role="status">
              Your subscription will end on {new Date(endsAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}.
            </p>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                If you cancel, LegalNote stays available until the end of the period you've paid for.
              </p>
              <Button
                variant="outline"
                disabled={periodEnd.isPending}
                onClick={() => {
                  if (window.confirm("Cancel your firm's subscription at the end of this billing period?")) periodEnd.mutate();
                }}
                data-testid="button-cancel-period-end"
              >
                {periodEnd.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Cancel subscription
              </Button>
              {periodEndError && <p className="text-sm text-red-700 dark:text-red-300" role="alert">{periodEndError}</p>}
            </>
          )
        )}
      </CardContent>

      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel and refund your first payment?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm">
                <p>Your subscription ends now, for everyone at your firm, and your first payment is refunded in full.</p>
                <p>Only the first payment is refunded. Charges for fee earners added later are not.</p>
                <p>Your recordings, notes, consent records and audit trail are not deleted. They are kept as the Data Processing Agreement sets out.</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex items-start gap-3">
            <Checkbox id="refund-understood" checked={understood} onCheckedChange={(v) => setUnderstood(v === true)} className="mt-0.5" />
            <Label htmlFor="refund-understood" className="text-sm leading-relaxed cursor-pointer">
              I understand my firm will lose access to LegalNote straight away
            </Label>
          </div>
          {error && <p className="text-sm text-red-700 dark:text-red-300" role="alert">{error}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel>Keep my subscription</AlertDialogCancel>
            <Button variant="destructive" disabled={!understood || refund.isPending} onClick={() => refund.mutate()} data-testid="button-confirm-cancel-refund">
              {refund.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Cancel and refund
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
