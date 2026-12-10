import { useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { Loader2, RotateCcw } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, getApiErrorMessage, queryClient } from "@/lib/queryClient";

type BillingFirm = {
  id: string;
  name: string;
  subscriptionStatus: string | null;
  subscriptionSeatQuantity: number | null;
  convertedAt: string | null;
};

type FirstMonth = {
  firmId: string;
  paidAt: string | null;
  amountPaid: number;
  amountRefunded: number;
  currency: string;
  status:
    | { eligible: true; refundable: number; windowEndsAt: string; daysLeft: number }
    | { eligible: false; reason: string; windowEndsAt: string | null };
};

const REASON_TEXT: Record<string, string> = {
  no_paid_invoice: "No paid invoice yet",
  already_refunded: "Already refunded",
  window_closed: "30-day window has closed",
  nothing_paid: "Nothing was paid",
};

function money(pence: number, currency: string) {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: currency.toUpperCase() }).format(pence / 100);
}

function FirstMonthCell({ firm, onRefund }: { firm: BillingFirm; onRefund: (firm: BillingFirm, info: FirstMonth) => void }) {
  const { data, isLoading, error } = useQuery<FirstMonth>({
    queryKey: [`/api/admin/billing/firms/${firm.id}/first-month`],
  });
  if (isLoading) return <Loader2 className="h-4 w-4 animate-spin" />;
  if (error || !data) return <span className="text-sm text-muted-foreground">Couldn't load</span>;
  const s = data.status;
  return (
    <div className="flex items-center gap-3">
      <div className="text-sm">
        {data.paidAt ? (
          <>
            {money(data.amountPaid, data.currency)} paid {format(new Date(data.paidAt), "d MMM yyyy")}
            {data.amountRefunded > 0 && <> · {money(data.amountRefunded, data.currency)} refunded</>}
          </>
        ) : (
          "No payment yet"
        )}
        <div className="text-muted-foreground">
          {s.eligible ? `${s.daysLeft} day${s.daysLeft === 1 ? "" : "s"} left to refund` : REASON_TEXT[s.reason] ?? s.reason}
        </div>
      </div>
      {s.eligible && (
        <Button size="sm" variant="outline" onClick={() => onRefund(firm, data)} data-testid={`button-refund-${firm.id}`}>
          <RotateCcw className="mr-2 h-4 w-4" />
          Refund first month
        </Button>
      )}
    </div>
  );
}

export default function AdminBillingPage() {
  const { toast } = useToast();
  const [target, setTarget] = useState<{ firm: BillingFirm; info: FirstMonth } | null>(null);
  const [reason, setReason] = useState("");
  const [cancel, setCancel] = useState(true);

  const { data: firms, isLoading } = useQuery<BillingFirm[]>({ queryKey: ["/api/admin/billing/firms"] });

  const refund = useMutation({
    mutationFn: async () => {
      if (!target) throw new Error("No firm selected");
      return apiRequest<{ amount: number; currency: string; canceled: boolean }>(
        "POST",
        `/api/admin/billing/firms/${target.firm.id}/refund-first-month`,
        { reason, cancelSubscription: cancel },
      );
    },
    onSuccess: (r) => {
      toast({
        title: "Refund issued",
        description: `${money(r.amount, r.currency)} refunded${r.canceled ? " and the subscription cancelled" : ""}.`,
      });
      if (target) queryClient.invalidateQueries({ queryKey: [`/api/admin/billing/firms/${target.firm.id}/first-month`] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/billing/firms"] });
      setTarget(null);
      setReason("");
      setCancel(true);
    },
    onError: (err) => toast({ title: "Refund failed", description: getApiErrorMessage(err), variant: "destructive" }),
  });

  return (
    <div className="container mx-auto max-w-5xl space-y-6 p-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Billing</h1>
        <Link href="/admin" className="text-sm underline">
          Back to admin
        </Link>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Subscribed firms</CardTitle>
          <CardDescription>
            The first-month promise: if LegalNote isn't right for a firm in its first month, refund that month. Available for 30 days
            after the first payment. Every refund is recorded in the audit trail.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : !firms?.length ? (
            <p className="text-sm text-muted-foreground">No firms have a subscription yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Firm</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Seats</TableHead>
                  <TableHead>First month</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {firms.map((f) => (
                  <TableRow key={f.id}>
                    <TableCell className="font-medium">{f.name}</TableCell>
                    <TableCell>
                      <Badge variant="secondary">{f.subscriptionStatus ?? "unknown"}</Badge>
                    </TableCell>
                    <TableCell>{f.subscriptionSeatQuantity ?? "-"}</TableCell>
                    <TableCell>
                      <FirstMonthCell firm={f} onRefund={(firm, info) => setTarget({ firm, info })} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <AlertDialog open={!!target} onOpenChange={(open) => !open && setTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Refund {target?.firm.name}'s first month?</AlertDialogTitle>
            <AlertDialogDescription>
              {target && target.info.status.eligible
                ? `${money(target.info.status.refundable, target.info.currency)} goes back to the card they paid with. This can't be undone.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="refund-reason">Reason (recorded in the audit trail)</Label>
              <Textarea id="refund-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
            </div>
            <div className="flex items-center gap-3">
              <Switch id="refund-cancel" checked={cancel} onCheckedChange={setCancel} />
              <Label htmlFor="refund-cancel">Also cancel the subscription now</Label>
            </div>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep</AlertDialogCancel>
            <AlertDialogAction
              disabled={reason.trim().length < 3 || refund.isPending}
              onClick={(e) => {
                e.preventDefault();
                refund.mutate();
              }}
            >
              {refund.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Refund"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
