import { Link, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { isNotificationStillUseful } from "@shared/notificationFreshness";
import { Bell, ChevronLeft } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { openMobileMore, openNotifications } from "@/lib/mobileChromeEvents";
import { mobileRouteInfo } from "@shared/mobileRouteInfo";

/**
 * Phone and tablet top bar (below lg). The desktop top bar is hidden at these sizes, so this
 * carries the page title, Back on deeper pages, notifications and the account menu.
 */
interface MobileTopBarProps {
  /** The public showroom: wordmark and bell only, as on the live dashboard. */
  variant?: "app" | "showroom";
}

export default function MobileTopBar({ variant = "app" }: MobileTopBarProps) {
  const showroom = variant === "showroom";
  const [rawLocation, setLocation] = useLocation();
  const location = showroom ? "/" : rawLocation;
  const { user } = useAuth();
  const info = mobileRouteInfo(location);

  // Read the matter or client name from the cache the page itself fills. Never fetches.
  const { data: matter } = useQuery<{ title?: string | null }>({
    queryKey: [`/api/cases/${info.caseId ?? ""}`],
    enabled: false,
  });
  const { data: client } = useQuery<{ name?: string | null }>({
    queryKey: ["/api/clients", info.clientId ?? ""],
    enabled: false,
  });
  const { data: notifications = [] } = useQuery<{ type: string; createdAt: string; readAt?: string | null }[]>({
    queryKey: ["/api/notifications"],
  });
  // Same rule as the panel, so the badge and the panel agree.
  const unread = notifications.filter((n) => isNotificationStillUseful(n) && !n.readAt).length;

  const title =
    (info.caseId && matter?.title) || (info.clientId && client?.name) || info.title;

  const goBack = () => {
    if (window.history.length > 1) window.history.back();
    else setLocation(info.parent ?? "/");
  };

  const initials =
    [user?.firstName?.[0], user?.lastName?.[0]].filter(Boolean).join("").toUpperCase() ||
    user?.email?.[0]?.toUpperCase() ||
    "?";

  return (
    <div
      className="lg:hidden border-b border-[rgba(176,138,69,.2)] bg-background/95 backdrop-blur-md supports-[backdrop-filter]:bg-background/85"
      data-testid="mobile-top-bar"
    >
      <div className="flex h-12 items-center gap-1 px-1.5">
        {info.isRoot ? (
          <Link href="/" className="flex h-11 items-center px-2.5" aria-label="LegalNote, home" data-testid="mobile-top-home">
            <span className="ln-wordmark" role="img" aria-label="LegalNote" />
          </Link>
        ) : (
          <button
            type="button"
            onClick={goBack}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-foreground active:bg-muted"
            aria-label="Back"
            data-testid="mobile-top-back"
          >
            <ChevronLeft className="h-6 w-6" strokeWidth={1.75} />
          </button>
        )}

        {!info.isHome && (
          <h1
            className="ln-display min-w-0 flex-1 truncate text-[19px] leading-tight text-foreground"
            data-testid="mobile-top-title"
          >
            {title}
          </h1>
        )}
        {info.isHome && <span className="flex-1" />}

        <button
          type="button"
          onClick={() => openNotifications()}
          className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-foreground active:bg-muted"
          aria-label={`Notifications${unread > 0 ? `, ${unread} unread` : ""}`}
          data-testid="mobile-top-notifications"
        >
          <Bell className="h-5 w-5" strokeWidth={1.75} />
          {unread > 0 && (
            <span className="absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#9A3A24] px-1 text-[11px] font-semibold leading-none text-white">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </button>
        {!showroom && (
        <button
          type="button"
          onClick={() => openMobileMore()}
          className="flex h-11 w-11 shrink-0 items-center justify-center"
          aria-label="Account and more"
          data-testid="mobile-top-account"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-full border border-[rgba(176,138,69,.4)] bg-[rgba(244,236,225,.9)] font-mono text-[12px] font-medium text-[#4E3E32] dark:bg-white/10 dark:text-[#E6D6C1]">
            {initials}
          </span>
        </button>
        )}
      </div>
    </div>
  );
}
