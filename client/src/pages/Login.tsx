import { useEffect } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Lock, ArrowRight } from "lucide-react";
import { SiGoogle } from "react-icons/si";
import { FaMicrosoft } from "react-icons/fa";
import Logo from "@/components/Logo";
import { useAuth } from "@/hooks/useAuth";
import { clearSignedInMarker } from "@/lib/authSession";
import { SESSION_EXPIRED_REASON } from "@shared/signedInRoutes";

function isSafeReturnTo(path: string | null): path is string {
  if (!path) return false;
  return path.startsWith("/") && !path.startsWith("//") && !path.includes("://");
}

function buildOAuthStartUrl(path: string, returnTo: string | null): string {
  if (!returnTo || !isSafeReturnTo(returnTo)) return path;
  const params = new URLSearchParams();
  params.set("returnTo", returnTo);
  return `${path}?${params.toString()}`;
}

export default function Login() {
  const [, setLocation] = useLocation();
  const { isAuthenticated, isLoading } = useAuth();

  const urlParams = new URLSearchParams(window.location.search);
  const returnTo = urlParams.get("returnTo");
  const authProvider = urlParams.get("authProvider");
  const authError = urlParams.get("error");
  const sessionExpired = urlParams.get("reason") === SESSION_EXPIRED_REASON;

  // The timeout has been explained; a later visit to the public home page
  // should show it normally rather than bouncing back here.
  useEffect(() => {
    if (sessionExpired) clearSignedInMarker();
  }, [sessionExpired]);

  useEffect(() => {
    if (!isLoading && isAuthenticated) {
      if (isSafeReturnTo(returnTo)) {
        setLocation(returnTo);
      } else {
        setLocation("/");
      }
    }
  }, [isAuthenticated, isLoading, returnTo, setLocation]);

  // Hold the failure banner until the session check finishes. A successful
  // sign-in used to land here with ?error= set and a valid cookie, so the
  // banner painted for a moment and then the dashboard replaced it.
  const authErrorMessage =
    isLoading || isAuthenticated
      ? null
      : authError === "email_already_registered"
        ? "This email address is already registered. Sign in using the method you used originally."
        : authError === "email_required"
          ? "Your firm's Microsoft account did not release an email address. Contact your firm administrator for help."
          : authError
            ? "Authentication failed. Please try again or contact support."
            : null;

  const showGoogle = authProvider !== "microsoft";
  const showMicrosoft = authProvider !== "google";

  const inviteProviderMessage =
    authProvider === "microsoft"
      ? "Your firm invited you to sign in with Microsoft."
      : authProvider === "google"
        ? "Your firm invited you to sign in with Google."
        : null;

  const handleGoogleLogin = () => {
    window.location.href = buildOAuthStartUrl("/api/auth/google", returnTo);
  };

  const handleMicrosoftLogin = () => {
    window.location.href = buildOAuthStartUrl("/api/auth/microsoft", returnTo);
  };

  return (
    <div className="flex min-h-[calc(100dvh-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] lg:min-h-screen">
      {/* Left panel - brand */}
      <div
        className="hidden lg:flex lg:w-1/2 relative overflow-hidden items-center justify-center"
        style={{ background: "linear-gradient(160deg, #3A2B21 0%, #2E221B 45%, #1F1712 100%)" }}
      >
        {/* Warm glows that drift slowly, as before, in the brand golds */}
        <div className="absolute inset-0 pointer-events-none">
          <div
            className="ln-login-drift absolute top-[12%] left-[18%] w-[460px] h-[460px] rounded-full opacity-30 blur-3xl"
            style={{ background: "radial-gradient(circle, #C9A15A 0%, transparent 70%)" }}
          />
          <div
            className="ln-login-drift-b absolute bottom-[18%] right-[12%] w-96 h-96 rounded-full opacity-20 blur-3xl"
            style={{ background: "radial-gradient(circle, #B07A4C 0%, transparent 70%)" }}
          />
          <div
            className="ln-login-drift absolute top-[62%] left-[30%] w-72 h-72 rounded-full opacity-15 blur-3xl"
            style={{ background: "radial-gradient(circle, #E2C27E 0%, transparent 70%)", animationDelay: "-9s" }}
          />
        </div>

        {/* Gilt shimmer sweeping across the panel, and a fixed sheen */}
        <div className="absolute inset-0 pointer-events-none overflow-hidden">
          <div
            className="ln-login-shimmer absolute inset-0 opacity-[0.09]"
            style={{
              background: "linear-gradient(105deg, transparent 25%, #F2D9A0 50%, transparent 75%)",
              backgroundSize: "200% 100%",
            }}
          />
          <div
            className="absolute inset-0 opacity-[0.07]"
            style={{ background: "linear-gradient(135deg, #FFF6E6 0%, transparent 40%, transparent 60%, #FFF6E6 100%)" }}
          />
        </div>

        {/* Soft round light directly behind the words, as on the earlier panel */}
        <div
          className="absolute left-1/2 top-1/2 h-[640px] w-[640px] -translate-x-1/2 -translate-y-1/2 rounded-full pointer-events-none"
          style={{ background: "radial-gradient(circle, rgba(255,236,206,0.16) 0%, rgba(226,194,126,0.08) 35%, transparent 68%)" }}
          aria-hidden="true"
        />

        <div className="relative z-10 max-w-md px-12 space-y-8">
          <Logo variant="wordmark" size="lg" tone="dark" animate />
          <div className="space-y-4">
            <h1 className="ln-display text-[40px] leading-[1.1] text-[#FFF8EC]" data-testid="text-login-headline">
              The defensible record for every client appointment.
            </h1>
            <p className="text-[15px] leading-relaxed text-[#EEDFC8]" data-testid="text-login-description">
              Meeting-to-Matter turns each client appointment into a contemporaneous attendance note, aligned with SRA expectations.
            </p>
          </div>
          <ul className="space-y-3 pt-6 border-t border-[rgba(217,184,112,.32)]">
            {[
              { id: "1", text: "Consent captured on the recording" },
              { id: "2", text: "A tamper-evident audit trail" },
              { id: "3", text: "Every change attributed to the person who made it" },
            ].map((item) => (
              <li key={item.id} className="flex items-center gap-3">
                <span className="w-1.5 h-1.5 rounded-full bg-[#D9B870]" aria-hidden="true" />
                <span className="text-sm text-[#F6EBDD]" data-testid={`text-login-feature-${item.id}`}>
                  {item.text}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Right panel - login */}
      <div className="w-full lg:w-1/2 flex items-start lg:items-center justify-center px-6 pt-8 pb-12 lg:py-12 bg-background">
        <div className="w-full max-w-sm space-y-8">
          {/* Mobile logo - only visible on small screens */}
          <div className="lg:hidden text-center mb-4">
            <Logo variant="wordmark" size="lg" animate />
            <p className="text-muted-foreground text-xs mt-2">
              The defensible record for every client appointment.
            </p>
          </div>

          <div className="space-y-2">
            <div className="w-10 h-[3px] rounded-full bg-[linear-gradient(90deg,#7A5522,#B08A45,#E2C27E)] mb-4" />
            <h2 className="ln-display text-[32px] leading-tight text-foreground">Welcome back</h2>
            <p className="text-sm text-[var(--ln-text)]">
              Sign in to your matters and notes.
            </p>
          </div>

          {sessionExpired && !authErrorMessage && !isAuthenticated && (
            <div
              className="flex gap-3 rounded-md border border-border bg-muted/50 px-3 py-3"
              role="status"
              data-testid="notice-session-expired"
            >
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ln-label)]" />
              <p className="text-sm text-foreground">
                For your security, you were signed out after a period of inactivity.
                {returnTo ? " Sign in to pick up where you left off." : " Sign in to continue."}
              </p>
            </div>
          )}

          {inviteProviderMessage && (
            <p className="text-sm text-muted-foreground" data-testid="text-invite-auth-provider">
              {inviteProviderMessage}
            </p>
          )}

          {authErrorMessage && (
            <div className="rounded-md bg-destructive/10 border border-destructive/30 px-3 py-2" data-testid="alert-auth-error">
              <p className="text-xs text-destructive">
                {authErrorMessage}
              </p>
            </div>
          )}

          <div className="space-y-4">
            {showGoogle && (
              <Button
                onClick={handleGoogleLogin}
                className="w-full gap-3"
                size="lg"
                data-testid="button-google-login"
              >
                <SiGoogle className="w-4 h-4" />
                Continue with Google
                <ArrowRight className="w-4 h-4 ml-auto" />
              </Button>
            )}
            {showMicrosoft && (
              <Button
                onClick={handleMicrosoftLogin}
                variant={showGoogle ? "outline" : "default"}
                className="w-full gap-3"
                size="lg"
                data-testid="button-microsoft-login"
              >
                <FaMicrosoft className="w-4 h-4" />
                Continue with Microsoft
                <ArrowRight className="w-4 h-4 ml-auto" />
              </Button>
            )}
          </div>

          <div className="space-y-3 pt-6 border-t border-[var(--ln-hair-soft)]">
            <p className="text-xs text-[var(--ln-text)] text-center">
              By signing in, you agree to our{" "}
              <a href="/terms" className="underline" data-testid="link-terms" target="_blank" rel="noopener noreferrer">
                Terms of Service
              </a>
              ,{" "}
              <a href="/privacy" className="underline" data-testid="link-privacy" target="_blank" rel="noopener noreferrer">
                Privacy Policy
              </a>
              , and{" "}
              <a href="/cookies" className="underline" data-testid="link-cookies" target="_blank" rel="noopener noreferrer">
                Cookie Policy
              </a>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
