import { Link, useLocation } from "wouter";
import { User, HelpCircle, Shield, Home, Mic, FolderOpen, Settings, CheckSquare, Users, BarChart3, ChevronDown, BadgePoundSterling, Link2, CalendarDays } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import GlobalSearch from "@/components/GlobalSearch";
import QuickRecordButton from "@/components/QuickRecordButton";
import CaseQuickSwitch from "@/components/CaseQuickSwitch";
import ThemeToggle from "@/components/ThemeToggle";
import { NotificationsPanel } from "@/components/NotificationsPanel";
import { PenBadge } from "@/components/ink/PenBadge";
import { useAuth } from "@/hooks/useAuth";
import AdminQuickAccess from "@/components/AdminQuickAccess";
import { useFeatureVisibility } from "@/hooks/useFeatureVisibility";
import { signOut } from "@/lib/authSession";

interface TopNavigationProps {
  onRestartTour: () => void;
}

interface NavLinkItem {
  path: string;
  label: string;
  icon: typeof Home;
  testId?: string;
}

const primaryNavLinks: NavLinkItem[] = [
  { path: "/", label: "Dashboard", testId: "link-dashboard", icon: Home },
  { path: "/capture", label: "Capture", testId: "link-capture", icon: Mic },
  { path: "/cases", label: "Matters", testId: "link-cases", icon: FolderOpen },
  { path: "/calendar", label: "Calendar", testId: "link-calendar", icon: CalendarDays },
];

const moreNavLinks: NavLinkItem[] = [
  { path: "/my-actions", label: "My Obligations", icon: CheckSquare },
  { path: "/clients", label: "Clients", icon: Users },
  { path: "/time-summary", label: "Summary", icon: BarChart3 },
  { path: "/settings", label: "Settings", icon: Settings },
];

export default function TopNavigation({ onRestartTour }: TopNavigationProps) {
  const [location, setLocation] = useLocation();
  const { user, isAdmin, isFirmAdmin, canAccessFirmCompliance } = useAuth();
  const firmComplianceDashboardVisible = useFeatureVisibility("firmComplianceDashboard");
  const visibleMoreNavLinks = moreNavLinks;

  return (
    <nav className="hidden lg:block relative w-full z-50 legalnote-nav px-4 pt-[calc(env(safe-area-inset-top,0px)+12px)] pb-1 sm:px-6 lg:px-8">
      <div className="ln-glass max-w-7xl mx-auto rounded-full pl-5 pr-2">
        <div className="flex items-center h-14 gap-2">
          <Link href="/" data-testid="link-home">
            <div className="rounded-full px-1 py-1 -ml-1 flex-shrink-0">
              <span className="ln-wordmark" role="img" aria-label="LegalNote" />
            </div>
          </Link>

          <div className="hidden lg:flex items-center gap-1 flex-shrink-0">
            {primaryNavLinks.map((link) => {
              const isActive = location === link.path || (link.path !== "/" && location.startsWith(link.path));
              return (
                <Link key={link.path} href={link.path} data-testid={link.testId}>
                  <button
                    className={`px-3.5 py-2 text-sm rounded-full transition-colors whitespace-nowrap ${
                      isActive
                        ? "font-medium text-foreground bg-[rgba(176,138,69,.14)] dark:bg-[rgba(217,184,112,.14)]"
                        : "text-[var(--ln-text)] hover:bg-[rgba(176,138,69,.08)]"
                    }`}
                  >
                    {link.label}
                  </button>
                </Link>
              );
            })}

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  className={`px-3.5 py-2 text-sm rounded-full transition-colors whitespace-nowrap flex items-center gap-1 ${
                    visibleMoreNavLinks.some(l => location === l.path)
                      ? "font-medium text-foreground bg-[rgba(176,138,69,.14)] dark:bg-[rgba(217,184,112,.14)]"
                      : "text-[var(--ln-text)] hover:bg-[rgba(176,138,69,.08)]"
                  }`}
                  data-testid="button-more-nav"
                >
                  More
                  <ChevronDown className="w-3 h-3" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-48">
                {visibleMoreNavLinks.map((link) => {
                  const isActive = location === link.path;
                  const Icon = link.icon;
                  return (
                    <DropdownMenuItem
                      key={link.path}
                      onClick={() => setLocation(link.path)}
                      className={isActive ? "bg-[rgba(176,138,69,.14)]" : ""}
                      data-testid={`more-link-${link.label.toLowerCase().replace(/\s+/g, '-')}`}
                    >
                      <Icon className="w-4 h-4 mr-2" />
                      {link.label}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          <div className="flex items-center gap-1.5 ml-auto min-w-0 flex-1 justify-end">
            {/* Always mounted so bottom-nav Search can open the dialog on phones */}
            <GlobalSearch />

            <div className="hidden lg:contents">
              <CaseQuickSwitch />
              <QuickRecordButton />
            </div>

            <PenBadge />

            <NotificationsPanel />

            <div className="hidden lg:contents">
              <ThemeToggle />

              {isAdmin && <AdminQuickAccess />}

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="text-foreground" data-testid="button-user-menu">
                    <User className="w-5 h-5" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  <div className="px-2 py-1.5">
                    <p className="text-sm font-medium">
                      {user?.firstName && user?.lastName 
                        ? `${user.firstName} ${user.lastName}` 
                        : user?.email?.split('@')[0] || 'User'}
                    </p>
                    <p className="text-xs text-muted-foreground">{user?.email || ''}</p>
                  </div>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild data-testid="menu-item-profile">
                    <Link href="/profile">My Profile</Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild data-testid="menu-item-firm-settings">
                    <Link href="/settings">Firm Settings</Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild data-testid="menu-item-undertakings">
                    <Link href="/undertakings">Undertakings Register</Link>
                  </DropdownMenuItem>
                  {canAccessFirmCompliance && firmComplianceDashboardVisible && (
                    <DropdownMenuItem asChild data-testid="menu-item-firm-compliance">
                      <Link href="/compliance">
                        <BadgePoundSterling className="w-4 h-4 mr-2" />
                        Firm Compliance
                      </Link>
                    </DropdownMenuItem>
                  )}
                  {isAdmin && (
                    <>
                      <DropdownMenuItem asChild data-testid="menu-item-audit-logs">
                        <Link href="/audit-logs">Audit Logs</Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild data-testid="menu-item-security">
                        <Link href="/app/security">
                          <Shield className="w-4 h-4 mr-2" />
                          Security & Compliance
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild data-testid="menu-item-booking-links">
                        <Link href="/admin/booking-links">
                          <Link2 className="w-4 h-4 mr-2" />
                          Booking Links
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild data-testid="menu-item-demo-generator">
                        <Link href="/demo-generator">
                          <Link2 className="w-4 h-4 mr-2" />
                          Demo Link Generator
                        </Link>
                      </DropdownMenuItem>
                    </>
                  )}
                  {isFirmAdmin && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem asChild data-testid="menu-item-team-management">
                        <Link href="/team">Team Management</Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild data-testid="menu-item-firm-overview">
                        <Link href="/firm">Firm Overview</Link>
                      </DropdownMenuItem>
                    </>
                  )}
                  {isAdmin && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem asChild data-testid="menu-item-admin-dashboard">
                        <Link href="/admin">Admin Dashboard</Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild data-testid="menu-item-admin-provision-firm-nav">
                        <Link href="/admin/provision-firm">Provision evaluation firm</Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild data-testid="menu-item-admin-support-tickets">
                        <Link href="/admin/support-tickets">Support queue</Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild data-testid="menu-item-admin-dpa-mint-nav">
                        <Link href="/admin/dpa-mint">Mint DPA Link</Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild data-testid="menu-item-admin-dpa-acceptances-nav">
                        <Link href="/admin/dpa-acceptances">DPA Acceptances</Link>
                      </DropdownMenuItem>
                    </>
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild data-testid="menu-item-support">
                    <Link href="/support">Help &amp; Support</Link>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={onRestartTour} data-testid="menu-item-restart-tour">
                    <HelpCircle className="w-4 h-4 mr-2" />
                    Restart Tour
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem 
                    onClick={signOut} 
                    data-testid="menu-item-logout"
                  >
                    Log Out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </div>
      </div>
    </nav>
  );
}
