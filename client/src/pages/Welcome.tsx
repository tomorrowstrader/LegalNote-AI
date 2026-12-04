import { useEffect, useState } from "react";
import { Link } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

type SignupState = { step: "firm" | "terms" | "checkout" | "done" | "not_eligible" };

/**
 * Public: /welcome, where Stripe Checkout returns. The firm opens when Stripe's webhook arrives,
 * which can be a few seconds after the redirect, so this waits for it before entering the app.
 */
export default function Welcome() {
  const queryClient = useQueryClient();
  const [waitedTooLong, setWaitedTooLong] = useState(false);
  const { data } = useQuery<SignupState>({
    queryKey: ["/api/signup/state"],
    refetchInterval: (q) => (q.state.data?.step === "done" ? false : 2000),
  });
  const ready = data?.step === "done";

  useEffect(() => {
    const t = setTimeout(() => setWaitedTooLong(true), 60_000);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!ready) return;
    queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
    // Full load, so the app opens with the firm's new access everywhere.
    window.location.replace("/?welcome=1");
  }, [ready, queryClient]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md">
        <CardContent className="pt-10 pb-10 text-center space-y-4">
          <h1 className="text-xl font-semibold" data-testid="heading-welcome">
            Payment received
          </h1>
          {!waitedTooLong ? (
            <p className="text-muted-foreground text-sm flex items-center justify-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin" /> Setting up your firm…
            </p>
          ) : (
            <>
              <p className="text-muted-foreground text-sm">
                This is taking longer than usual. Your payment is safe. Try again in a minute, or contact support@legalnote.ai.
              </p>
              <Button asChild variant="outline">
                <Link href="/get-started">Try again</Link>
              </Button>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
