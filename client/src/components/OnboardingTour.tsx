import { useState, useEffect } from "react";
import Joyride, { CallBackProps, STATUS, Step, Styles } from "react-joyride";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { queryClient } from "@/lib/queryClient";
import type { UserPreferences } from "@shared/schema";

interface OnboardingTourProps {
  restartTrigger?: number;
}

export default function OnboardingTour({ restartTrigger = 0 }: OnboardingTourProps) {
  const { user, isLoading: authLoading, isAdmin } = useAuth();
  const [run, setRun] = useState(false);
  const [hasStarted, setHasStarted] = useState(false);

  // Fetch user preferences to check onboarding completion
  const { data: preferences, isLoading } = useQuery<UserPreferences>({
    queryKey: ["/api/user-preferences"],
    enabled: !authLoading && !!user,
  });

  // Start the tour when preferences load and onboarding is not complete.
  // Wait until display name is confirmed and the integrations wizard is finished
  // so the flows don't overlap.
  useEffect(() => {
    if (!isLoading && !authLoading && preferences && !hasStarted && user) {
      if (!user.displayNameConfirmedAt) return;
      const integrationsDone = preferences.completedIntegrationsOnboarding !== false;
      if (!preferences.completedOnboarding && integrationsDone) {
        setRun(true);
        setHasStarted(true);
      }
    }
  }, [isLoading, authLoading, preferences, hasStarted, user]);

  // Restart tour when restartTrigger changes
  useEffect(() => {
    if (restartTrigger > 0 && !isLoading && !authLoading) {
      setRun(false);
      setHasStarted(false);
      setTimeout(() => {
        setRun(true);
        setHasStarted(true);
      }, 100);
    }
  }, [restartTrigger, isLoading, authLoading]);

  // Mutation to mark onboarding as complete
  const completeMutation = useMutation({
    mutationFn: async () => {
      const response = await fetch("/api/user-preferences", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ completedOnboarding: true }),
      });
      if (!response.ok) throw new Error('Failed to update preferences');
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/user-preferences"] });
    },
  });

  const steps: Step[] = [
    {
      target: "body",
      content: (
        <div className="space-y-3">
          <h2 className="text-2xl font-bold tracking-tight">Welcome to LegalNote</h2>
          <p className="text-base leading-relaxed text-muted-foreground">
            Let me show you the key features to help you get started. This quick tour will only take a minute.
          </p>
        </div>
      ),
      placement: "center",
      disableBeacon: true,
    },
    {
      target: '[data-testid="button-quick-record"]',
      content: (
        <div className="space-y-2">
          <h3 className="text-lg font-semibold">Record now</h3>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Instantly start recording with consent capture. On a matter it adds a session; elsewhere it creates a new matter after you stop. Perfect when the client is already in the room.
          </p>
        </div>
      ),
      placement: "bottom",
      disableBeacon: true,
    },
    {
      target: '[data-testid="link-capture"]',
      content: (
        <div className="space-y-2">
          <h3 className="text-lg font-semibold">Capture</h3>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Choose how to capture: in-person recording, video meeting, import, transcript upload, or phone dictation.
          </p>
        </div>
      ),
      placement: "bottom",
      disableBeacon: true,
      spotlightClicks: true,
    },
    {
      target: '[data-testid="link-cases"]',
      content: (
        <div className="space-y-2">
          <h3 className="text-lg font-semibold">Matters</h3>
          <p className="text-sm leading-relaxed text-muted-foreground">
            View and manage all your cases in one place. Filter by priority, status, or use search to find specific clients quickly.
          </p>
        </div>
      ),
      placement: "bottom",
      disableBeacon: true,
      spotlightClicks: true,
    },
    {
      target: '[data-testid="button-user-menu"]',
      content: (
        <div className="space-y-2">
          <h3 className="text-lg font-semibold">User Menu & Settings</h3>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {isAdmin
              ? "Access your profile, firm settings, audit logs, and more from this menu. You can also restart this tour anytime from here."
              : "Access your profile, firm settings, and more from this menu. You can also restart this tour anytime from here."}
          </p>
        </div>
      ),
      placement: "bottom-end",
      disableBeacon: true,
    },
    {
      target: "body",
      content: (
        <div className="space-y-3">
          <h2 className="text-2xl font-bold tracking-tight">Quick Tip: Ctrl+L</h2>
          <p className="text-base leading-relaxed text-muted-foreground">
            Press <kbd className="px-2 py-1 bg-muted border border-border rounded text-sm font-mono">Ctrl+L</kbd> from anywhere to start recording immediately - the same as the red microphone in the top bar.
          </p>
        </div>
      ),
      placement: "center",
      disableBeacon: true,
    },
    {
      target: "body",
      content: isAdmin ? (
        <div className="space-y-3">
          <h2 className="text-2xl font-bold tracking-tight">Your audit trail is active.</h2>
          <p className="text-muted-foreground leading-relaxed">
            Create your first matter to begin generating contemporaneous, cryptographically-sealed attendance notes. Every recording, transcript and document is preserved - you can review the audit log anytime from your user menu.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <h2 className="text-2xl font-bold tracking-tight">You're ready to start.</h2>
          <p className="text-muted-foreground leading-relaxed">
            Create your first matter to begin generating contemporaneous, cryptographically-sealed attendance notes. Every recording, transcript and document is preserved from the moment of creation.
          </p>
        </div>
      ),
      placement: "center",
      disableBeacon: true,
    },
  ];

  const handleJoyrideCallback = (data: CallBackProps) => {
    const { status } = data;
    const finishedStatuses: string[] = [STATUS.FINISHED, STATUS.SKIPPED];

    if (finishedStatuses.includes(status)) {
      setRun(false);
      if (!preferences?.completedOnboarding) {
        completeMutation.mutate();
      }
    }
  };

  if (isLoading || !preferences) {
    return null;
  }

  if (!run) {
    return null;
  }

  // Premium styling with dark/light mode support
  const styles: Partial<Styles> = {
    options: {
      arrowColor: "hsl(var(--popover))",
      backgroundColor: "hsl(var(--popover))",
      beaconSize: 36,
      overlayColor: "rgba(0, 0, 0, 0.6)",
      primaryColor: "hsl(var(--accent))",
      textColor: "hsl(var(--popover-foreground))",
      width: 400,
      zIndex: 10000,
    },
    tooltip: {
      borderRadius: 12,
      padding: 28,
      boxShadow: "0 20px 25px -5px rgb(0 0 0 / 0.3), 0 8px 10px -6px rgb(0 0 0 / 0.3)",
      opacity: 1,
    },
    tooltipContainer: {
      textAlign: "left",
      opacity: 1,
      paddingRight: 8,
    },
    tooltipTitle: {
      fontSize: "1.25rem",
      fontWeight: 600,
      margin: 0,
      color: "hsl(var(--popover-foreground))",
    },
    tooltipContent: {
      fontSize: "0.875rem",
      padding: "12px 0 0 0",
      lineHeight: 1.6,
      color: "hsl(var(--muted-foreground))",
    },
    tooltipFooter: {
      marginTop: 24,
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 12,
      paddingTop: 4,
    },
    buttonNext: {
      backgroundColor: "hsl(var(--accent))",
      color: "hsl(var(--accent-foreground))",
      fontSize: "0.875rem",
      fontWeight: 500,
      padding: "10px 20px",
      borderRadius: 8,
      border: "none",
      cursor: "pointer",
      transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
    },
    buttonBack: {
      color: "hsl(var(--muted-foreground))",
      fontSize: "0.875rem",
      fontWeight: 500,
      padding: "10px 20px",
      borderRadius: 8,
      marginRight: 8,
      border: "1px solid hsl(var(--border))",
      backgroundColor: "transparent",
      cursor: "pointer",
      transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
    },
    buttonSkip: {
      color: "hsl(var(--muted-foreground))",
      fontSize: "0.875rem",
      fontWeight: 500,
      padding: "10px 16px",
      marginLeft: 0,
      backgroundColor: "transparent",
      border: "none",
      cursor: "pointer",
      transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
    },
    buttonClose: {
      color: "hsl(var(--muted-foreground))",
      fontSize: "0.75rem",
      padding: 8,
      position: "absolute",
      right: 16,
      top: 16,
      width: 28,
      height: 28,
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      border: "none",
      backgroundColor: "transparent",
      cursor: "pointer",
      borderRadius: 6,
      transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
    },
    spotlight: {
      borderRadius: 8,
      transition: "all 0.6s cubic-bezier(0.4, 0, 0.2, 1)",
    },
    overlay: {
      transition: "opacity 0.6s cubic-bezier(0.4, 0, 0.2, 1)",
    },
    beacon: {
      transition: "all 0.6s cubic-bezier(0.4, 0, 0.2, 1)",
    },
  };

  return (
    <Joyride
      steps={steps}
      run={run}
      continuous
      showProgress
      showSkipButton
      callback={handleJoyrideCallback}
      styles={styles}
      floaterProps={{
        disableAnimation: false,
        styles: {
          floater: {
            filter: "drop-shadow(0 10px 15px rgb(0 0 0 / 0.2))",
            transition: "all 0.3s cubic-bezier(0.4, 0, 0.2, 1)",
          },
        },
      }}
      locale={{
        back: "Back",
        close: "Close",
        last: "Finish Tour",
        next: "Next",
        skip: "Skip Tour",
      }}
      disableScrolling={false}
      disableScrollParentFix
      spotlightClicks
      spotlightPadding={8}
    />
  );
}
