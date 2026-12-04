import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { SecondaryPageHeader } from "@/components/SecondaryPageHeader";
import { LegalPageFooter } from "@/components/LegalPageFooter";
import { LegalAgreementMarkdown } from "@/components/LegalAgreementMarkdown";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/hooks/useAuth";
import { apiRequest, getApiErrorMessage } from "@/lib/queryClient";
import { PRIMARY_ROLE_LABELS, type PrimaryRole } from "@shared/schema";
import { PLACEHOLDER_VAT_WORDING, SELF_SERVE_MAX_SEATS, SIGNUP_ROLES } from "@shared/selfServeSignup";
import AccessPending from "./AccessPending";

type Offer =
  | { enabled: false }
  | { enabled: true; tier: "founding" | "list"; unitAmount: number; currency: string; interval: string };

type SignupState = {
  enabled: boolean;
  step: "firm" | "terms" | "checkout" | "done" | "not_eligible";
  firm: { id: string; name: string; sraNumber: string | null; seats: number | null } | null;
  acceptanceId: string | null;
};

const ink = "text-[hsl(25,30%,12%)] dark:text-foreground";
const muted = "text-[hsl(25,20%,45%)] dark:text-muted-foreground";
const primaryBtn = "bg-[hsl(18,65%,45%)] hover:bg-[hsl(18,65%,38%)] text-white";
const panel =
  "rounded-md border border-[hsl(25,15%,85%)] dark:border-border bg-white/70 dark:bg-card px-5 py-5";

function formatPounds(pence: number): string {
  return `£${(pence / 100).toLocaleString("en-GB", { minimumFractionDigits: pence % 100 ? 2 : 0 })}`;
}

function ErrorBox({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div
      className="rounded-md border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-800 dark:text-red-200"
      role="alert"
    >
      {message}
    </div>
  );
}

function StepMarker({ step }: { step: SignupState["step"] }) {
  const steps = [
    { key: "firm", label: "Your firm" },
    { key: "terms", label: "Agreements" },
    { key: "checkout", label: "Payment" },
  ];
  const current = steps.findIndex((s) => s.key === step);
  return (
    <ol className="flex flex-wrap gap-x-6 gap-y-1 text-sm mb-8" aria-label="Signup steps">
      {steps.map((s, i) => (
        <li
          key={s.key}
          className={i === current ? `${ink} font-medium` : muted}
          aria-current={i === current ? "step" : undefined}
        >
          {i + 1}. {s.label}
        </li>
      ))}
    </ol>
  );
}

function OfferPanel({ offer }: { offer: Offer | undefined }) {
  if (!offer || !offer.enabled) return null;
  return (
    <div className={`${panel} mb-8`} data-testid="signup-offer">
      <p className={`text-2xl font-medium ${ink}`}>
        {formatPounds(offer.unitAmount)}{" "}
        <span className={`text-base font-normal ${muted}`}>per fee earner a month, {PLACEHOLDER_VAT_WORDING}</span>
      </p>
      {offer.tier === "founding" && (
        <p className={`mt-1 text-sm ${muted}`}>Founding price for the first 50 firms.</p>
      )}
    </div>
  );
}

function FirmStep({ state, onSaved }: { state: SignupState; onSaved: () => void }) {
  const [firmName, setFirmName] = useState(state.firm?.name ?? "");
  const [sraNumber, setSraNumber] = useState(state.firm?.sraNumber ?? "");
  const [role, setRole] = useState<string>("");
  const [seats, setSeats] = useState(String(state.firm?.seats ?? 1));
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: () => apiRequest("POST", "/api/signup/firm", { firmName, sraNumber, role, seats }),
    onSuccess: onSaved,
    onError: (err) => setError(getApiErrorMessage(err, "Couldn't save your firm.")),
  });

  const seatsNumber = Number(seats);
  const tooMany = Number.isFinite(seatsNumber) && seatsNumber > SELF_SERVE_MAX_SEATS;

  return (
    <form
      className="space-y-5 max-w-lg"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        save.mutate();
      }}
    >
      <div className="space-y-1.5">
        <Label htmlFor="firm-name">Firm name</Label>
        <Input id="firm-name" value={firmName} onChange={(e) => setFirmName(e.target.value)} required data-testid="input-firm-name" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="sra-number">SRA number</Label>
        <Input
          id="sra-number"
          inputMode="numeric"
          value={sraNumber}
          onChange={(e) => setSraNumber(e.target.value)}
          required
          data-testid="input-sra-number"
        />
        <p className={`text-xs ${muted}`}>Your firm's SRA ID, shown on the SRA register.</p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="role">Your role</Label>
        <Select value={role} onValueChange={setRole}>
          <SelectTrigger id="role" data-testid="select-role">
            <SelectValue placeholder="Choose your role" />
          </SelectTrigger>
          <SelectContent>
            {SIGNUP_ROLES.map((r) => (
              <SelectItem key={r} value={r}>
                {PRIMARY_ROLE_LABELS[r as PrimaryRole]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="seats">How many fee earners will use LegalNote?</Label>
        <Input
          id="seats"
          type="number"
          min={1}
          max={SELF_SERVE_MAX_SEATS}
          value={seats}
          onChange={(e) => setSeats(e.target.value)}
          className="max-w-[8rem]"
          data-testid="input-seats"
        />
        {tooMany ? (
          <p className="text-xs text-red-700 dark:text-red-300">
            For more than {SELF_SERVE_MAX_SEATS} fee earners,{" "}
            <Link href="/talk" className="underline">talk to us</Link>.
          </p>
        ) : (
          <p className={`text-xs ${muted}`}>You can invite them once you're set up.</p>
        )}
      </div>
      <ErrorBox message={error} />
      <Button type="submit" disabled={save.isPending || !role || tooMany} className={primaryBtn} data-testid="button-save-firm">
        {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        Continue
      </Button>
    </form>
  );
}

function TermsStep({ onAccepted, onBack }: { onAccepted: () => void; onBack: () => void }) {
  const [tab, setTab] = useState<"subscription" | "dpa">("subscription");
  const [subscriptionAccepted, setSubscriptionAccepted] = useState(false);
  const [dpaAccepted, setDpaAccepted] = useState(false);
  const [signerTitle, setSignerTitle] = useState("");
  const [error, setError] = useState<string | null>(null);

  const { data, isLoading } = useQuery<{
    subscription: { text: string; contentHash: string };
    dpa: { text: string; contentHash: string };
  }>({ queryKey: ["/api/signup/terms"] });

  const accept = useMutation({
    mutationFn: () =>
      apiRequest("POST", "/api/signup/terms", {
        subscriptionAccepted: true as const,
        dpaAccepted: true as const,
        signerTitle,
      }),
    onSuccess: onAccepted,
    onError: (err) => setError(getApiErrorMessage(err, "Couldn't record your acceptance.")),
  });

  if (isLoading || !data) {
    return (
      <div className={`flex items-center gap-2 ${muted}`}>
        <Loader2 className="h-4 w-4 animate-spin" /> Loading agreements…
      </div>
    );
  }

  return (
    <div className="min-w-0">
      <p className={`text-sm ${muted} mb-4`}>
        You accept these on your firm's behalf. We email you a copy, with a certificate of what was accepted.
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-3" role="tablist" aria-label="Agreements">
        <Button
          type="button"
          role="tab"
          aria-selected={tab === "subscription"}
          variant={tab === "subscription" ? "default" : "outline"}
          onClick={() => setTab("subscription")}
          className="w-full h-auto min-h-10 whitespace-normal"
        >
          Subscription Agreement
        </Button>
        <Button
          type="button"
          role="tab"
          aria-selected={tab === "dpa"}
          variant={tab === "dpa" ? "default" : "outline"}
          onClick={() => setTab("dpa")}
          className="w-full h-auto min-h-10 whitespace-normal"
        >
          Data Processing Agreement
        </Button>
      </div>
      <div className="min-w-0 overflow-x-auto mb-6 max-h-[60vh] overflow-y-auto rounded-md border border-[hsl(25,15%,85%)] dark:border-border">
        <LegalAgreementMarkdown text={tab === "dpa" ? data.dpa.text : data.subscription.text} data-testid="signup-agreement-body" />
      </div>

      <div className="space-y-4 mb-6">
        <div className="flex items-start gap-3">
          <Checkbox id="accept-subscription" checked={subscriptionAccepted} onCheckedChange={(v) => setSubscriptionAccepted(v === true)} className="mt-0.5" data-testid="checkbox-accept-subscription" />
          <Label htmlFor="accept-subscription" className="text-sm leading-relaxed cursor-pointer">
            I have read and accept the Subscription Agreement on behalf of my firm
          </Label>
        </div>
        <div className="flex items-start gap-3">
          <Checkbox id="accept-dpa" checked={dpaAccepted} onCheckedChange={(v) => setDpaAccepted(v === true)} className="mt-0.5" data-testid="checkbox-accept-dpa" />
          <Label htmlFor="accept-dpa" className="text-sm leading-relaxed cursor-pointer">
            I have read and accept the Data Processing Agreement on behalf of my firm
          </Label>
        </div>
        <div className="space-y-1.5 max-w-sm">
          <Label htmlFor="signer-title">Your job title</Label>
          <Input id="signer-title" value={signerTitle} onChange={(e) => setSignerTitle(e.target.value)} placeholder="e.g. Managing Partner" data-testid="input-signer-title" />
        </div>
      </div>

      <ErrorBox message={error} />
      <div className="flex flex-wrap gap-3 mt-4">
        <Button
          type="button"
          disabled={!subscriptionAccepted || !dpaAccepted || signerTitle.trim().length < 2 || accept.isPending}
          onClick={() => {
            setError(null);
            accept.mutate();
          }}
          className={primaryBtn}
          data-testid="button-accept-terms"
        >
          {accept.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Accept both agreements
        </Button>
        <Button type="button" variant="ghost" onClick={onBack}>
          Change firm details
        </Button>
      </div>
    </div>
  );
}

function CheckoutStep({ state }: { state: SignupState }) {
  const [error, setError] = useState<string | null>(null);
  const checkout = useMutation({
    mutationFn: () => apiRequest<{ url: string }>("POST", "/api/billing/checkout", {}),
    onSuccess: (r) => {
      window.location.href = r.url;
    },
    onError: (err) => setError(getApiErrorMessage(err, "Couldn't open checkout.")),
  });
  return (
    <div className="space-y-5 max-w-lg">
      <div className={panel}>
        <p className={`font-medium ${ink}`}>{state.firm?.name}</p>
        <p className={`text-sm ${muted}`}>
          {state.firm?.seats ?? 1} fee earner{(state.firm?.seats ?? 1) === 1 ? "" : "s"}
        </p>
      </div>
      <p className={`text-sm ${muted}`}>Payment is taken securely by Stripe. You'll come straight back here.</p>
      <ErrorBox message={error} />
      <Button type="button" onClick={() => { setError(null); checkout.mutate(); }} disabled={checkout.isPending} className={primaryBtn} data-testid="button-checkout">
        {checkout.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        Continue to payment
      </Button>
    </div>
  );
}

/** Public: /get-started. Website button -> sign in -> firm -> agreements -> Stripe. */
export default function GetStarted() {
  const { isAuthenticated, isLoading: authLoading, user } = useAuth();
  const queryClient = useQueryClient();
  const [, setLocation] = useLocation();
  const [editingFirm, setEditingFirm] = useState(false);
  const cancelled = new URLSearchParams(window.location.search).get("checkout") === "cancel";

  const { data: offer, isLoading: offerLoading } = useQuery<Offer>({ queryKey: ["/api/signup/offer"] });
  const { data: state, isLoading: stateLoading } = useQuery<SignupState>({
    queryKey: ["/api/signup/state"],
    enabled: isAuthenticated,
  });

  useEffect(() => {
    if (state?.step === "done") setLocation("/");
  }, [state?.step, setLocation]);

  const refresh = () => {
    setEditingFirm(false);
    queryClient.invalidateQueries({ queryKey: ["/api/signup/state"] });
  };

  if (authLoading || offerLoading || (isAuthenticated && stateLoading)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  // Signed in but online signup is closed: same screen as before self-serve existed.
  if (isAuthenticated && user?.accessAllowed === false && (!state?.enabled || state.step === "not_eligible")) {
    return <AccessPending />;
  }

  const step = editingFirm ? "firm" : state?.step;

  return (
    <div className="min-h-screen bg-[hsl(30,25%,97%)] dark:bg-background">
      <SecondaryPageHeader />
      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-10 sm:py-16 overflow-x-hidden">
        <h1 className={`text-3xl font-medium mb-2 ${ink}`} data-testid="heading-get-started">
          Get started with LegalNote
        </h1>

        {!offer?.enabled ? (
          <div className="space-y-4 mt-6">
            <p className={muted}>Online signup isn't open yet. We'd be glad to set your firm up with you.</p>
            <Button asChild className={primaryBtn}>
              <Link href="/talk">Talk to us</Link>
            </Button>
          </div>
        ) : !isAuthenticated ? (
          <>
            <p className={`${muted} mb-8`}>
              Set up your firm, accept the agreements and pay online. You can make your first recording straight after.
            </p>
            <OfferPanel offer={offer} />
            <Button asChild className={primaryBtn} data-testid="button-sign-in-get-started">
              <Link href={`/login?returnTo=${encodeURIComponent("/get-started")}`}>Sign in to start</Link>
            </Button>
            <p className={`mt-3 text-xs ${muted}`}>Use your work Google or Microsoft account.</p>
          </>
        ) : !state ? null : state.step === "not_eligible" ? (
          <div className="space-y-4 mt-6">
            <p className={muted}>
              This account already belongs to a firm on LegalNote. Your firm's administrator can manage the subscription in Settings.
            </p>
            <Button asChild variant="outline"><Link href="/">Go to LegalNote</Link></Button>
          </div>
        ) : (
          <>
            <p className={`${muted} mb-6`}>Signed in as {user?.email}</p>
            <OfferPanel offer={offer} />
            {step !== "done" && <StepMarker step={step as SignupState["step"]} />}
            {cancelled && step === "checkout" && (
              <p className={`text-sm ${muted} mb-4`}>Payment wasn't completed. You can try again whenever you're ready.</p>
            )}
            {step === "firm" && <FirmStep state={state} onSaved={refresh} />}
            {step === "terms" && <TermsStep onAccepted={refresh} onBack={() => setEditingFirm(true)} />}
            {step === "checkout" && <CheckoutStep state={state} />}
          </>
        )}
      </main>
      <LegalPageFooter />
    </div>
  );
}
