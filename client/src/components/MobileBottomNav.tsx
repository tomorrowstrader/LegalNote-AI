import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import {
  Home,
  FolderOpen,
  Mic,
  Search,
  MoreHorizontal,
  CheckSquare,
  Users,
  BarChart3,
  Settings,
  User,
  Moon,
  Sun,
  HelpCircle,
  Shield,
  BadgePoundSterling,
  Link2,
  LogOut,
  PenLine,
  Bell,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { OPEN_MOBILE_MORE_EVENT, openGlobalSearch, openHandwriting, openNotifications } from "@/lib/mobileChromeEvents";
import { useAuth } from "@/hooks/useAuth";
import { isFeatureVisible } from "@/lib/features";
import { useFeatureVisibility } from "@/hooks/useFeatureVisibility";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { useQuery } from "@tanstack/react-query";
import { isNotificationStillUseful } from "@shared/notificationFreshness";
import { QUICK_RECORD_SHORTCUT_EVENT } from "@/hooks/useQuickRecordShortcut";
import { applyTheme, getStoredTheme, type AppTheme } from "@/lib/theme";
import { signOut } from "@/lib/authSession";

interface MobileBottomNavProps {
  onRestartTour: () => void;
}

const moreNavLinks = [
  { path: "/my-actions", label: "My Obligations", icon: CheckSquare },
  { path: "/clients", label: "Clients", icon: Users },
  { path: "/time-summary", label: "Summary", icon: BarChart3 },
  { path: "/settings", label: "Settings", icon: Settings },
] as const;

function useThemeToggle() {
  const [theme, setTheme] = useState<AppTheme>(() => getStoredTheme());

  const toggle = () => {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    applyTheme(next);
  };

  return { theme, toggle };
}

export default function MobileBottomNav({ onRestartTour }: MobileBottomNavProps) {
  const firmComplianceDashboardVisible = useFeatureVisibility("firmComplianceDashboard");
  const [location, setLocation] = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    const onOpen = () => setMoreOpen(true);
    window.addEventListener(OPEN_MOBILE_MORE_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_MOBILE_MORE_EVENT, onOpen);
  }, []);
  const { user, isAdmin, isFirmAdmin, canAccessFirmCompliance } = useAuth();
  const { theme, toggle: toggleTheme } = useThemeToggle();

  const { data: notifications = [] } = useQuery<{ type: string; createdAt: string; readAt?: string | null }[]>({
    queryKey: ["/api/notifications"],
    refetchInterval: 30000,
  });
  const startQuickRecord = () => {
    // Quick Record is mounted (hidden) in the desktop bar on every app page; its countdown,
    // consent and controls open over the page. While it runs the button is gone: nothing to do.
    if (document.querySelector('[data-testid="button-quick-record"]')) {
      window.dispatchEvent(new CustomEvent(QUICK_RECORD_SHORTCUT_EVENT));
    } else if (!document.querySelector('[data-testid="button-stop-quick-record"], [data-testid="button-cancel-countdown"]')) {
      setLocation("/capture");
    }
  };

  const unreadCount = notifications.filter((n) => isNotificationStillUseful(n) && !n.readAt).length;

  const isHome = location === "/";
  const isCases = location === "/cases" || location.startsWith("/case/");
  const isCapture = location === "/capture" || location.startsWith("/capture");
  const moreActive = moreNavLinks.some((l) => location === l.path) || moreOpen;

  const go = (path: string) => {
    setLocation(path);
    setMoreOpen(false);
  };

  const tabClass = (active: boolean) =>
    cn(
      "flex flex-1 flex-col items-center justify-center gap-0.5 min-h-[44px] min-w-0 px-1 py-1",
      "text-[11px] font-medium tracking-tight transition-colors",
      active ? "text-foreground" : "text-muted-foreground",
    );

  return (
    <>
      <nav
        className="fixed bottom-0 left-0 right-0 z-50 lg:hidden border-t border-border bg-background/95 backdrop-blur-md supports-[backdrop-filter]:bg-background/90 pb-[env(safe-area-inset-bottom,0px)]"
        aria-label="Primary"
        data-testid="mobile-bottom-nav"
      >
        <div className="flex items-end h-16 max-w-7xl mx-auto px-1">
          <Link href="/" className={tabClass(isHome)} data-testid="mobile-tab-home">
            <Home className={cn("w-5 h-5", isHome && "text-foreground")} strokeWidth={isHome ? 2.25 : 1.75} />
            <span>Home</span>
          </Link>

          <Link href="/cases" className={tabClass(isCases)} data-testid="mobile-tab-cases">
            <FolderOpen className={cn("w-5 h-5", isCases && "text-foreground")} strokeWidth={isCases ? 2.25 : 1.75} />
            <span>Matters</span>
          </Link>

          {/* One tap starts an in-person Quick Record, as the Record button does on desktop.
              Join a meeting and Log a call stay on the dashboard. */}
          <button
            type="button"
            onClick={startQuickRecord}
            className="relative flex flex-1 flex-col items-center justify-end min-h-[44px] -mt-5 pb-1"
            aria-label="Record now"
            data-testid="mobile-tab-capture"
          >
            <span
              className={cn(
                "flex h-14 w-14 items-center justify-center rounded-full shadow-lg border-4 border-background",
                "bg-[linear-gradient(180deg,#3A2B21,#2E221B)] text-[#F1DDB0] dark:bg-[linear-gradient(180deg,#E9D3A4,#C9A25A)] dark:text-[#2E221B]",
                isCapture && "ring-2 ring-[rgba(176,138,69,.55)]",
              )}
            >
              <Mic className="w-6 h-6" />
            </span>
            <span className={cn("text-[11px] font-medium mt-0.5", isCapture ? "text-foreground" : "text-muted-foreground")}>
              Record
            </span>
          </button>

          <button
            type="button"
            className={tabClass(false)}
            onClick={() => openGlobalSearch()}
            data-testid="mobile-tab-search"
          >
            <Search className="w-5 h-5" strokeWidth={1.75} />
            <span>Search</span>
          </button>

          <button
            type="button"
            className={tabClass(moreActive)}
            onClick={() => setMoreOpen(true)}
            data-testid="mobile-tab-more"
            aria-expanded={moreOpen}
          >
            <span className="relative">
              <MoreHorizontal className={cn("w-5 h-5", moreActive && "text-foreground")} strokeWidth={moreActive ? 2.25 : 1.75} />
              {/* The unread count now shows on the top bar bell. */}
            </span>
            <span>More</span>
          </button>
        </div>
      </nav>

      <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
        <SheetContent side="bottom" className="lg:hidden rounded-t-2xl max-h-[85vh] overflow-y-auto pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
          <div className="mx-auto mb-2 h-1 w-10 shrink-0 rounded-full bg-muted-foreground/30" aria-hidden />
          <SheetHeader className="text-left pb-2">
            <SheetTitle className="font-serif text-xl">More</SheetTitle>
            <p className="text-sm text-muted-foreground truncate">
              {user?.firstName && user?.lastName
                ? `${user.firstName} ${user.lastName}`
                : user?.email?.split("@")[0] || "Account"}
            </p>
          </SheetHeader>

          <div className="grid gap-1 py-2">
            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                openNotifications();
              }}
              className="flex items-center gap-3 rounded-lg px-3 py-3 text-left text-sm font-medium min-h-[44px] hover:bg-muted"
              data-testid="mobile-more-notifications"
            >
              <span className="relative">
                <Bell className="w-5 h-5 text-muted-foreground" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[14px] h-3.5 px-0.5 bg-[#9A3A24] text-white text-[10px] font-bold rounded-full flex items-center justify-center">
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </span>
              Notifications
              {unreadCount > 0 && (
                <span className="ml-auto text-xs text-muted-foreground">{unreadCount} new</span>
              )}
            </button>

            {moreNavLinks.map((link) => {
              const Icon = link.icon;
              const active = location === link.path;
              return (
                <button
                  key={link.path}
                  type="button"
                  onClick={() => go(link.path)}
                  className={cn(
                    "flex items-center gap-3 rounded-lg px-3 py-3 text-left text-sm font-medium min-h-[44px]",
                    active ? "bg-accent/20 text-foreground" : "hover:bg-muted text-foreground",
                  )}
                  data-testid={`mobile-more-${link.label.toLowerCase().replace(/\s+/g, "-")}`}
                >
                  <Icon className="w-5 h-5 text-muted-foreground" />
                  {link.label}
                </button>
              );
            })}
          </div>

          <Separator className="my-2" />

          <div className="grid gap-1 py-1">
            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                openHandwriting();
              }}
              className="flex items-center gap-3 rounded-lg px-3 py-3 text-left text-sm font-medium min-h-[44px] hover:bg-muted"
              data-testid="mobile-more-handwriting"
            >
              <PenLine className="w-5 h-5 text-muted-foreground" />
              Handwritten notes
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              className="flex items-center gap-3 rounded-lg px-3 py-3 text-left text-sm font-medium min-h-[44px] hover:bg-muted"
              data-testid="mobile-more-theme"
            >
              {theme === "light" ? (
                <Moon className="w-5 h-5 text-muted-foreground" />
              ) : (
                <Sun className="w-5 h-5 text-muted-foreground" />
              )}
              {theme === "light" ? "Dark mode" : "Light mode"}
            </button>
            <button
              type="button"
              onClick={() => go("/support")}
              className="flex items-center gap-3 rounded-lg px-3 py-3 text-left text-sm font-medium min-h-[44px] hover:bg-muted"
              data-testid="mobile-more-support"
            >
              <HelpCircle className="w-5 h-5 text-muted-foreground" />
              Help &amp; Support
            </button>
            <button
              type="button"
              onClick={() => go("/profile")}
              className="flex items-center gap-3 rounded-lg px-3 py-3 text-left text-sm font-medium min-h-[44px] hover:bg-muted"
              data-testid="mobile-more-profile"
            >
              <User className="w-5 h-5 text-muted-foreground" />
              My Profile
            </button>
            <button
              type="button"
              onClick={() => go("/undertakings")}
              className="flex items-center gap-3 rounded-lg px-3 py-3 text-left text-sm font-medium min-h-[44px] hover:bg-muted"
              data-testid="mobile-more-undertakings"
            >
              <Shield className="w-5 h-5 text-muted-foreground" />
              Undertakings Register
            </button>
            {canAccessFirmCompliance && firmComplianceDashboardVisible && (
              <button
                type="button"
                onClick={() => go("/compliance")}
                className="flex items-center gap-3 rounded-lg px-3 py-3 text-left text-sm font-medium min-h-[44px] hover:bg-muted"
                data-testid="mobile-more-compliance"
              >
                <BadgePoundSterling className="w-5 h-5 text-muted-foreground" />
                Firm Compliance
              </button>
            )}
            {isFirmAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => go("/team")}
                  className="flex items-center gap-3 rounded-lg px-3 py-3 text-left text-sm font-medium min-h-[44px] hover:bg-muted"
                  data-testid="mobile-more-team"
                >
                  <Users className="w-5 h-5 text-muted-foreground" />
                  Team Management
                </button>
                <button
                  type="button"
                  onClick={() => go("/firm")}
                  className="flex items-center gap-3 rounded-lg px-3 py-3 text-left text-sm font-medium min-h-[44px] hover:bg-muted"
                  data-testid="mobile-more-firm"
                >
                  <Settings className="w-5 h-5 text-muted-foreground" />
                  Firm Overview
                </button>
              </>
            )}
            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => go("/admin")}
                  className="flex items-center gap-3 rounded-lg px-3 py-3 text-left text-sm font-medium min-h-[44px] hover:bg-muted"
                  data-testid="mobile-more-admin"
                >
                  <Shield className="w-5 h-5 text-muted-foreground" />
                  Admin Dashboard
                </button>
                <button
                  type="button"
                  onClick={() => go("/demo-generator")}
                  className="flex items-center gap-3 rounded-lg px-3 py-3 text-left text-sm font-medium min-h-[44px] hover:bg-muted"
                  data-testid="mobile-more-demo"
                >
                  <Link2 className="w-5 h-5 text-muted-foreground" />
                  Demo Link Generator
                </button>
              </>
            )}
          </div>

          <Separator className="my-2" />

          <div className="grid gap-1 py-1">
            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                onRestartTour();
              }}
              className="flex items-center gap-3 rounded-lg px-3 py-3 text-left text-sm font-medium min-h-[44px] hover:bg-muted"
              data-testid="mobile-more-tour"
            >
              <HelpCircle className="w-5 h-5 text-muted-foreground" />
              Restart Tour
            </button>
            <Button
              variant="ghost"
              className="justify-start gap-3 px-3 py-3 h-auto min-h-[44px] text-destructive hover:text-destructive"
              onClick={() => {
                signOut();
              }}
              data-testid="mobile-more-logout"
            >
              <LogOut className="w-5 h-5" />
              Log Out
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
