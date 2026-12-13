import { useState, useEffect } from "react";
import { Loader2 } from "lucide-react";
import { Switch, Route, useLocation } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { MobileViewportSync } from "@/components/MobileViewportSync";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useAuth } from "@/hooks/useAuth";
import { FocusModeProvider, useFocusMode } from "@/contexts/FocusModeContext";
import { LiveBotSessionProvider } from "@/contexts/LiveBotSessionContext";
import { NewNoteRecordingProvider } from "@/contexts/NewNoteRecordingContext";
import { LiveBotSessionIndicator } from "@/components/LiveBotSessionIndicator";
import { PenAccess } from "@/components/ink/PenBadge";
import { PenStripHost } from "@/components/ink/StripPen";
import { HandwritingLauncher } from "@/components/ink/HandwritingLauncher";
import { MiniAudioPlayer } from "@/components/audio/MiniAudioPlayer";
import { useCaptureShortcut } from "@/hooks/useCaptureShortcut";
import { useQuickRecordShortcut } from "@/hooks/useQuickRecordShortcut";
import TopNavigation from "@/components/TopNavigation";
import MobileBottomNav from "@/components/MobileBottomNav";
import MobileTopBar from "@/components/MobileTopBar";
import FirmSetupPrompt from "@/components/FirmSetupPrompt";
import EvaluationPeriodBanner from "@/components/EvaluationPeriodBanner";
import DisplayNameOnboarding from "@/components/DisplayNameOnboarding";
import IntegrationsOnboarding from "@/components/IntegrationsOnboarding";
import OnboardingTour from "@/components/OnboardingTour";
import { UpcomingMeetingPrompt } from "@/components/UpcomingMeetingPrompt";
import { RecordingRescue } from "@/components/RecordingRescue";
import { VideoBotRecoveryModal, useVideoBotRecovery } from "@/components/VideoBotRecoveryModal";
import Dashboard from "@/pages/Dashboard";
import Capture from "@/pages/Capture";
import CaseDetail from "@/pages/CaseDetail";
import SavedCases from "@/pages/SavedCases";
import Settings from "@/pages/Settings";
import MyProfile from "@/pages/MyProfile";
import AuditLogs from "@/pages/AuditLogs";
import AdminDashboard from "@/pages/AdminDashboard";
import AdminDpaMintPage from "@/pages/AdminDpaMintPage";
import AdminDpaAcceptancesPage from "@/pages/AdminDpaAcceptancesPage";
import AdminProvisionFirmPage from "@/pages/AdminProvisionFirmPage";
import AdminSupportTicketsPage from "@/pages/AdminSupportTicketsPage";
import AdminBillingPage from "@/pages/AdminBillingPage";
import AdminBookingLinksPage from "@/pages/AdminBookingLinksPage";
import CallLinkPage from "@/pages/talk/CallLinkPage";
import SupportPage from "@/pages/SupportPage";
import FirmOverview from "@/pages/FirmOverview";
import SecurityFeatures from "@/pages/SecurityFeatures";
import Landing from "@/pages/Landing";
import Home from "@/pages/Home";
import CampaignFunnel from "@/pages/CampaignFunnel";
import SubscribePage from "@/pages/SubscribePage";
import ShareLinkView from "@/pages/ShareLinkView";
import BookMeetingPage from "@/pages/BookMeetingPage";
import JoinMeetingPage from "@/pages/JoinMeetingPage";
import OAuthCallback from "@/pages/OAuthCallback";
import CalendarSyncConfirmation from "@/pages/CalendarSyncConfirmation";
import WaitlistPage from "@/pages/WaitlistPage";
import NotFound from "@/pages/not-found";
import SecurityPage from "@/pages/SecurityPage";
import PrivacyPage from "@/pages/PrivacyPage";
import TermsPage from "@/pages/TermsPage";
import CookiePage from "@/pages/CookiePage";
import SubProcessorsPage from "@/pages/SubProcessorsPage";
import DpaPage from "@/pages/DpaPage";
import DpaCompletePage from "@/pages/DpaCompletePage";
import DpaPreviewPage from "@/pages/DpaPreviewPage";
import DpaConfirmPage from "@/pages/DpaConfirmPage";
import AcceptanceCertificatePage from "@/pages/AcceptanceCertificatePage";
import EvaluationSetupPage from "@/pages/EvaluationSetupPage";
import Features from "@/pages/Features";
import MyActions from "@/pages/MyActions";
import CalendarPage from "@/pages/CalendarPage";
import Clients from "@/pages/Clients";
import ClientProfile from "@/pages/ClientProfile";
import Login from "@/pages/Login";
import TimeSummary from "@/pages/TimeSummary";
import UndertakingsDashboard from "@/pages/UndertakingsDashboard";
import TeamManagement from "@/pages/TeamManagement";
import FirmCompliance from "@/pages/FirmCompliance";
import AcknowledgePage from "@/pages/AcknowledgePage";
import ComplianceBadge from "@/pages/ComplianceBadge";
import InviteAccept from "@/pages/InviteAccept";
import PendingApproval from "@/pages/PendingApproval";
import AccessPending from "@/pages/AccessPending";
import ScrollToTop from "@/components/ScrollToTop";
import { ErrorBoundary, PageErrorBoundary } from "@/components/ErrorBoundary";
import PublicDemo from "@/pages/PublicDemo";
import TalkPage from "@/pages/talk/TalkPage";
import GetStarted from "@/pages/GetStarted";
import Welcome from "@/pages/Welcome";
import BookedPage from "@/pages/talk/BookedPage";
import DemoGenerator from "@/pages/DemoGenerator";
import MeetingNotesPopout from "@/pages/MeetingNotesPopout";
import MeetingStripPage from "@/pages/MeetingStripPage";
import InkWritePage from "@/pages/InkWritePage";
import { isMeetingStripRoute } from "@/lib/meetingStrip";
import { isFeatureVisible } from "@/lib/features";
import { useFeatureVisibility } from "@/hooks/useFeatureVisibility";
import { isMeetingNotesPopoutRoute } from "@/lib/meetingNotesPopout";
import { markSignedIn, wasSignedInThisTab } from "@/lib/authSession";
import { signInRedirectFor } from "@shared/signedInRoutes";
import { isCalendarOAuthPopupWindow } from "@/lib/calendarOAuthBridge";
import { usePageRevealOnInteraction } from "@/lib/revealOnInteraction";
import { crossHostUrl, currentHostRole } from "@/lib/siteHost";

const publicComplianceBadgeVisible = isFeatureVisible("publicComplianceBadge");
const POST_LOGIN_COOKIE = "ln_post_login";

/** True only for the navigation that follows a successful OAuth redirect. */
function hasPostLoginFlag(): boolean {
  if (typeof document === "undefined") return false;
  return document.cookie.split(";").some((part) => part.trim().startsWith(`${POST_LOGIN_COOKIE}=`));
}

function clearPostLoginFlag() {
  document.cookie = `${POST_LOGIN_COOKIE}=; Max-Age=0; path=/`;
}

function SessionCheck() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </div>
  );
}

/** legalnote.ai shows the website, app.legalnote.ai the app; "other" is everything before the split. */
const hostRole = currentHostRole();

/** "/" on the app host while signed out: sign in, never the website. */
function SignedOutAppRoot() {
  const { isLoading } = useAuth();
  return isLoading ? <SessionCheck /> : <Login />;
}

/** Full page load to the other host (in-app navigation never reaches the server's redirects). */
function CrossHost({ to }: { to: string }) {
  useEffect(() => { window.location.replace(to); }, [to]);
  return <SessionCheck />;
}

function RedirectTo({ to, replace = false }: { to: string; replace?: boolean }) {
  const [, setLocation] = useLocation();
  useEffect(() => { setLocation(to, { replace }); }, [setLocation, to, replace]);
  return null;
}

/** /pricing: the buy flow while online signup is open, otherwise a conversation (Jazz, 4 Dec 2026). */
function PricingRedirect() {
  const { data, isLoading } = useQuery<{ enabled: boolean }>({ queryKey: ["/api/signup/offer"] });
  if (isLoading) return null;
  return <RedirectTo to={data?.enabled ? "/get-started" : "/talk"} replace />;
}

/** Deep link from emails - sign in first, then land on Help & Support. */
function SupportRoute() {
  const { isAuthenticated, isLoading } = useAuth();
  const [, setLocation] = useLocation();

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      setLocation(`/login?returnTo=${encodeURIComponent("/support")}`);
    }
  }, [isLoading, isAuthenticated, setLocation]);

  if (isLoading || !isAuthenticated) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return <SupportPage />;
}

function Router() {
  const { user, isAuthenticated, isLoading, isAdmin, isWaitlisted, isFirmAdmin, canAccessFirmCompliance } = useAuth();
  const firmComplianceDashboardVisible = useFeatureVisibility("firmComplianceDashboard");
  const isPendingApproval = user?.inviteStatus === "pending_approval";
  const isAccessPending = user?.accessAllowed === false && !isAdmin;
  const [signingIn] = useState(() => hasPostLoginFlag());

  // Subscribe to navigation so the signed-out redirect below re-evaluates.
  const [location] = useLocation();

  useEffect(() => {
    if (!isLoading && signingIn) clearPostLoginFlag();
  }, [isLoading, signingIn]);

  useEffect(() => {
    if (isAuthenticated) markSignedIn();
  }, [isAuthenticated]);

  // A page that belongs on the other host (website vs app): load it there.
  const crossHostTarget = crossHostUrl(location, window.location.search);
  if (crossHostTarget) return <CrossHost to={crossHostTarget} />;

  if (isLoading && signingIn) {
    return <SessionCheck />;
  }

  // Signed out on a page that needs an account (usually an idle timeout while
  // a case was open): go to sign in and come back here, not "page not found".
  if (!isLoading && !isAuthenticated) {
    const signInTarget = signInRedirectFor(
      window.location.pathname,
      window.location.search,
      wasSignedInThisTab(),
    );
    if (signInTarget) return <RedirectTo to={signInTarget} replace />;
  }

  return (
    <Switch>
      {/* On legalnote.ai the home page is always the website, signed in or not. */}
      {hostRole === "website" && <Route path="/" component={Home} />}
      {/* Public routes (accessible without authentication) */}
      <Route path="/demo/:practiceArea" component={PublicDemo} />
      <Route path="/demo-generator" component={DemoGenerator} />
      <Route path="/demo-generation" component={() => <RedirectTo to="/demo-generator" />} />
      <Route path="/share/:linkId" component={ShareLinkView} />
      <Route path="/book/:token" component={BookMeetingPage} />
      <Route path="/talk" component={TalkPage} />
      <Route path="/booked" component={BookedPage} />
      <Route path="/call/:token" component={CallLinkPage} />
      <Route path="/join/:token" component={JoinMeetingPage} />
      <Route path="/acknowledge/:token" component={AcknowledgePage} />
      {publicComplianceBadgeVisible && <Route path="/badge/:slug" component={ComplianceBadge} />}
      <Route path="/invite/accept/:token" component={InviteAccept} />
      <Route path="/oauth/callback" component={OAuthCallback} />
      <Route path="/calendar-sync-confirmation" component={CalendarSyncConfirmation} />
      {/* New home page (MainV2 board), viewable while signed in; the previous landing page stays at /landing-old. */}
      <Route path="/landing-preview" component={Home} />
      <Route path="/landing-old" component={Landing} />
      <Route path="/start" component={CampaignFunnel} />
      {/* Old public price list retired 29 Nov 2026 (it showed plans that no longer exist); prices are shared after a conversation. */}
      <Route path="/pricing" component={PricingRedirect} />
      <Route path="/get-started" component={GetStarted} />
      <Route path="/welcome" component={Welcome} />
      <Route path="/security" component={SecurityPage} />
      <Route path="/privacy" component={PrivacyPage} />
      <Route path="/terms" component={TermsPage} />
      <Route path="/cookies" component={CookiePage} />
      <Route path="/sub-processors" component={SubProcessorsPage} />
      <Route path="/dpa/complete" component={DpaCompletePage} />
      <Route path="/dpa/preview" component={DpaPreviewPage} />
      <Route path="/dpa/confirm/:token" component={DpaConfirmPage} />
      <Route path="/dpa" component={DpaPage} />
      <Route path="/legal/acceptance/:id" component={AcceptanceCertificatePage} />
      <Route path="/evaluation/setup/:token" component={EvaluationSetupPage} />
      <Route path="/features" component={Features} />
      <Route path="/login" component={Login} />
      <Route path="/support" component={SupportRoute} />

      {/* Admin tools - always registered so deep links don't blank before/without auth.
          API still enforces isAuthenticated + isAdmin. */}
      <Route path="/admin/dpa-mint" component={AdminDpaMintPage} />
      <Route path="/admin/dpa-acceptances" component={AdminDpaAcceptancesPage} />
      <Route path="/admin/provision-firm" component={AdminProvisionFirmPage} />
      <Route path="/admin/support-tickets" component={AdminSupportTicketsPage} />
      <Route path="/admin/billing" component={AdminBillingPage} />
      <Route path="/admin/booking-links" component={AdminBookingLinksPage} />
      <Route path="/admin" component={AdminDashboard} />
      
      {isLoading || !isAuthenticated ? (
        <Route path="/" component={hostRole === "app" ? SignedOutAppRoot : Home} />
      ) : isAccessPending ? (
        <>
          <Route path="/access-pending" component={AccessPending} />
          {/* Self-serve: a signed-in person without access goes to signup (which shows the
              access-pending screen itself when online signup is closed). */}
          <Route component={() => <RedirectTo to="/get-started" replace />} />
        </>
      ) : isPendingApproval && !isAdmin ? (
        <>
          <Route path="/pending-approval" component={PendingApproval} />
          <Route component={PendingApproval} />
        </>
      ) : isWaitlisted && !isAdmin ? (
        <>
          <Route path="/waitlist" component={WaitlistPage} />
          <Route component={WaitlistPage} />
        </>
      ) : (
        <>
          <Route path="/meeting-notes-popout" component={MeetingNotesPopout} />
          <Route path="/meeting-strip" component={MeetingStripPage} />
          <Route path="/write" component={InkWritePage} />
          <Route path="/" component={Dashboard} />
          <Route path="/capture" component={Capture} />
          <Route path="/new-note" component={() => <RedirectTo to="/capture" />} />
          <Route path="/case/:id" component={CaseDetail} />
          <Route path="/cases" component={SavedCases} />
          <Route path="/settings" component={Settings} />
          <Route path="/profile" component={MyProfile} />
          <Route path="/audit-logs" component={AuditLogs} />
          <Route path="/app/security" component={SecurityFeatures} />
          <Route path="/my-actions" component={MyActions} />
          <Route path="/calendar" component={CalendarPage} />
          <Route path="/clients" component={Clients} />
          <Route path="/clients/:id" component={ClientProfile} />
          <Route path="/time-summary" component={TimeSummary} />
          <Route path="/undertakings" component={UndertakingsDashboard} />
          {isFirmAdmin && <Route path="/team" component={TeamManagement} />}
          {isFirmAdmin && <Route path="/firm" component={FirmOverview} />}
          <Route path="/subscribe" component={SubscribePage} />
          {canAccessFirmCompliance && firmComplianceDashboardVisible && <Route path="/compliance" component={FirmCompliance} />}
          <Route path="/waitlist" component={WaitlistPage} />
        </>
      )}
      {/* Only show 404 after auth is resolved to prevent flash during OAuth callback */}
      {!isLoading && <Route component={NotFound} />}
    </Switch>
  );
}

function AuthenticatedAppContent() {
  const { user, isAuthenticated, isLoading, isAdmin } = useAuth();
  // The website host never shows app chrome, even with an old session cookie from before the split.
  const hasAppAccess =
    hostRole !== "website" && isAuthenticated && (isAdmin || user?.accessAllowed !== false);
  const { isFocusMode } = useFocusMode();
  const [restartTourTrigger, setRestartTourTrigger] = useState(0);
  const [location] = useLocation();
  const { showVideoBotRecovery, setShowVideoBotRecovery } = useVideoBotRecovery(
    !isLoading && hasAppAccess,
  );
  useCaptureShortcut();
  useQuickRecordShortcut();

  useEffect(() => {
    if (!isLoading && hasAppAccess) {
      document.body.classList.add('app-body');
    } else {
      document.body.classList.remove('app-body');
    }
    return () => document.body.classList.remove('app-body');
  }, [isLoading, hasAppAccess]);

  const handleRestartTour = () => {
    setRestartTourTrigger(prev => prev + 1);
  };

  // The public showroom and the booking pages show no app chrome, even when signed in.
  const isChromelessPublicRoute = location.startsWith("/demo/") || location === "/talk" || location === "/booked" || location.startsWith("/call/") || location === "/get-started" || location === "/welcome";
  const isNotesPopout = isMeetingNotesPopoutRoute(location) || isMeetingStripRoute(location);
  const isOAuthPopup = isCalendarOAuthPopupWindow();
  const hideAppChrome = isChromelessPublicRoute || isNotesPopout || isFocusMode || isOAuthPopup;
  const recoveryBlocking = showVideoBotRecovery;
  const showAppChrome = !isLoading && hasAppAccess && !hideAppChrome;

  // Stray OAuth popup that landed on a full app route (e.g. Settings after
  // opener was severed) - close it so onboarding cannot run in the wrong window.
  useEffect(() => {
    if (!isOAuthPopup) return;
    if (location.startsWith("/oauth/callback")) return;
    try {
      window.close();
    } catch {
      /* ignore */
    }
  }, [isOAuthPopup, location]);

  // If the browser blocked window.close(), show a minimal shell instead of the full app.
  if (isOAuthPopup && !location.startsWith("/oauth/callback")) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-8">
        <div className="mx-auto max-w-sm space-y-4 px-2 text-center">
          <h1 className="text-xl font-semibold tracking-tight">You can close this window</h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Calendar connection finished in the background. Return to your original LegalNote tab to continue setup.
          </p>
          <button
            type="button"
            className="inline-flex h-10 items-center justify-center rounded-md bg-primary px-6 text-sm font-medium text-primary-foreground"
            onClick={() => {
              try {
                window.close();
              } catch {
                /* ignore */
              }
            }}
          >
            Close window
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`bg-background ${showAppChrome ? "flex h-[100dvh] flex-col overflow-hidden" : "ln-signed-out min-h-[100dvh]"}`}
    >
      {/* z-50: above page sticky headers (z-40 and below) so menus opening from the top bar
          are never cut through; dialogs (also z-50, portalled later) still cover it. */}
      {showAppChrome && (
        <header className="relative shrink-0 z-50 max-lg:pt-[env(safe-area-inset-top,0px)]">
          <MobileTopBar />
          <TopNavigation onRestartTour={handleRestartTour} />
          <EvaluationPeriodBanner />
        </header>
      )}
      <main
        id={showAppChrome ? "app-scroll" : undefined}
        className={
          showAppChrome
            ? "min-h-0 flex-1 overflow-y-auto overflow-x-hidden pb-[calc(4rem+env(safe-area-inset-bottom,0px))] lg:pb-0"
            : undefined
        }
      >
        {!isNotesPopout && <ScrollToTop />}
        <PageErrorBoundary>
          <Router />
        </PageErrorBoundary>
      </main>
      {showAppChrome && <MobileBottomNav onRestartTour={handleRestartTour} />}
      {showAppChrome && <FirmSetupPrompt />}
      {showAppChrome && <DisplayNameOnboarding />}
      {showAppChrome && <IntegrationsOnboarding />}
      {showAppChrome && <OnboardingTour restartTrigger={restartTourTrigger} />}
      {showAppChrome && (
        <UpcomingMeetingPrompt blocked={recoveryBlocking} />
      )}
      {!isLoading && hasAppAccess && !isChromelessPublicRoute && !isNotesPopout && (
        <RecordingRescue enabled={!isOAuthPopup} />
      )}
      {!isLoading && hasAppAccess && !isChromelessPublicRoute && !isNotesPopout && (
        <VideoBotRecoveryModal
          open={showVideoBotRecovery}
          onOpenChange={setShowVideoBotRecovery}
        />
      )}
      {!isLoading && hasAppAccess && !isChromelessPublicRoute && !isNotesPopout && <LiveBotSessionIndicator />}
      {/* The smartpen belongs to the app, so it stays connected from page to page. */}
      {!isLoading && hasAppAccess && !isChromelessPublicRoute && !isNotesPopout && (
        <>
          <PenAccess />
          <PenStripHost />
        </>
      )}
      {/* Bottom left: handwritten notes (was voice command). */}
      {showAppChrome && <HandwritingLauncher />}
      {/* A recording keeps playing after leaving its matter page. */}
      {showAppChrome && <MiniAudioPlayer />}
    </div>
  );
}

function AuthenticatedApp() {
  return (
    <FocusModeProvider>
      <LiveBotSessionProvider>
        <NewNoteRecordingProvider>
          <AuthenticatedAppContent />
        </NewNoteRecordingProvider>
      </LiveBotSessionProvider>
    </FocusModeProvider>
  );
}

function App() {
  // Content revealed by a click (an expanded section, a confirm box) scrolls into view app-wide.
  usePageRevealOnInteraction();
  return (
    <ErrorBoundary variant="app">
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <MobileViewportSync />
          <AuthenticatedApp />
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

export default App;
