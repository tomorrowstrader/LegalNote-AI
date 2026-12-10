/** What the phone top bar shows for a signed-in route: its title, and where Back goes. */
export interface MobileRouteInfo {
  title: string;
  /** A bottom-bar destination: the bar shows the wordmark there, not Back. */
  isRoot: boolean;
  isHome: boolean;
  /** Where Back goes when there is no history to return to. */
  parent?: string;
  caseId?: string;
  clientId?: string;
}

const EXACT: Record<string, { title: string; parent?: string }> = {
  "/capture": { title: "Capture" },
  "/cases": { title: "Matters" },
  "/my-actions": { title: "My Obligations", parent: "/" },
  "/clients": { title: "Clients", parent: "/" },
  "/time-summary": { title: "Summary", parent: "/" },
  "/settings": { title: "Settings", parent: "/" },
  "/profile": { title: "My Profile", parent: "/" },
  "/audit-logs": { title: "Audit Logs", parent: "/settings" },
  "/app/security": { title: "Security", parent: "/settings" },
  "/undertakings": { title: "Undertakings", parent: "/" },
  "/team": { title: "Team", parent: "/settings" },
  "/firm": { title: "Firm Overview", parent: "/settings" },
  "/compliance": { title: "Firm Compliance", parent: "/" },
  "/subscribe": { title: "Subscription", parent: "/settings" },
  "/support": { title: "Help and Support", parent: "/" },
  "/write": { title: "Handwritten notes", parent: "/" },
};

const ROOTS = new Set(["/", "/capture", "/cases"]);

export function mobileRouteInfo(location: string): MobileRouteInfo {
  const path = (location.split(/[?#]/)[0] || "/").replace(/\/+$/, "") || "/";

  if (path === "/") return { title: "Dashboard", isRoot: true, isHome: true };

  const caseMatch = path.match(/^\/case\/([^/]+)$/);
  if (caseMatch) {
    return { title: "Matter", isRoot: false, isHome: false, parent: "/cases", caseId: decodeURIComponent(caseMatch[1]) };
  }

  const clientMatch = path.match(/^\/clients\/([^/]+)$/);
  if (clientMatch) {
    return { title: "Client", isRoot: false, isHome: false, parent: "/clients", clientId: decodeURIComponent(clientMatch[1]) };
  }

  const known = EXACT[path];
  if (known) return { title: known.title, isRoot: ROOTS.has(path), isHome: false, parent: known.parent };

  if (path.startsWith("/admin")) return { title: "Admin", isRoot: false, isHome: false, parent: "/" };

  return { title: "LegalNote", isRoot: false, isHome: false, parent: "/" };
}
