/**
 * Website and app on separate addresses (13 Dec 2026).
 *
 * The website lives at legalnote.ai and the app at app.legalnote.ai, both served by the same
 * server. Nothing here does anything until APP_HOST is set, so the switch (and its undo) is a
 * setting, not a deploy. With APP_HOST unset, or on any other host (localhost, Railway's own
 * address, staging), every path is served as it always was.
 *
 * - Website host: "/" and the marketing pages are the website, even for someone signed in.
 *   Any app page is sent to the same address on the app host, so links already in emails work.
 * - App host: "/" is the dashboard (or sign in). Marketing pages are sent to the website.
 * - Shared paths (the API, files, the consent page) are served on both, so webhooks, calendar
 *   callbacks and emailed images registered under the old address keep working.
 */

export type HostRole = "website" | "app" | "other";
export type PathRole = "website" | "app" | "shared";

/** Marketing pages: served on the website host only. "/" is handled by host, not listed here. */
const WEBSITE_PATHS = new Set([
  "/features",
  "/security",
  "/privacy",
  "/terms",
  "/cookies",
  "/sub-processors",
  "/talk",
  "/booked",
  "/start",
  "/pricing",
  "/landing-preview",
  "/landing-old",
]);
const WEBSITE_PREFIXES = ["/demo/"];

/** Served on both hosts and never redirected. */
const SHARED_PATHS = new Set([
  "/health",
  "/healthz",
  "/robots.txt",
  "/sitemap.xml",
  "/sw.js",
  "/site.webmanifest",
]);
const SHARED_PREFIXES = [
  "/api/",
  "/assets/",
  "/fonts/",
  "/images/",
  "/objects/",
  "/consent/",
  "/badge/",
  "/download",
  "/static-pdf",
  // Vite dev server internals.
  "/@",
  "/src/",
  "/node_modules/",
];

/**
 * Sign-in starts that must happen on the app host. Sign-in keeps its check value in the session,
 * and the session cookie belongs to one host, so a sign-in started on the website host would
 * come back to the app host with no session and fail.
 */
const SIGN_IN_STARTS = new Set(["/api/login", "/api/auth/google", "/api/auth/microsoft"]);

function normalisePath(pathname: string): string {
  if (!pathname) return "/";
  if (pathname.length > 1 && pathname.endsWith("/")) return pathname.replace(/\/+$/, "") || "/";
  return pathname;
}

/** Which side a path belongs to. "/" is "app" here; the website host treats it as the website. */
export function pathRole(pathname: string): PathRole {
  const path = normalisePath(pathname);
  if (SHARED_PATHS.has(path)) return "shared";
  if (SHARED_PREFIXES.some((p) => path.startsWith(p))) return "shared";
  // Static files: anything whose last segment has an extension (favicon.ico, og-security.png).
  const last = path.slice(path.lastIndexOf("/") + 1);
  if (/\.[a-z0-9]{2,5}$/i.test(last)) return "shared";
  if (WEBSITE_PATHS.has(path)) return "website";
  if (WEBSITE_PREFIXES.some((p) => path.startsWith(p))) return "website";
  return "app";
}

/** Host name from a URL setting such as APP_URL or SITE_URL, lower case, no port. */
export function hostFromUrl(url: string | undefined | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export interface HostConfig {
  /** e.g. app.legalnote.ai. Empty means the split is off. */
  appHost: string | null;
  /** e.g. legalnote.ai. www.<siteHost> counts as the website too. */
  siteHost: string;
}

export function hostRole(hostname: string, config: HostConfig): HostRole {
  if (!config.appHost) return "other";
  const host = hostname.toLowerCase();
  if (host === config.appHost) return "app";
  if (host === config.siteHost || host === `www.${config.siteHost}`) return "website";
  return "other";
}

/** Whether a path is shown on this host as it is (true) or belongs on the other host (false). */
export function belongsOnHost(role: HostRole, pathname: string): boolean {
  if (role === "other") return true;
  const path = normalisePath(pathname);
  const kind = pathRole(path);
  if (kind === "shared") return !(role === "website" && SIGN_IN_STARTS.has(path));
  if (role === "website") return path === "/" || kind === "website";
  return kind === "app";
}

/**
 * Where a GET request should go instead, or null to serve it here. Keeps the path and query.
 */
export function hostRedirectFor(params: {
  hostname: string;
  pathname: string;
  search?: string;
  config: HostConfig;
}): string | null {
  const role = hostRole(params.hostname, params.config);
  if (role === "other" || belongsOnHost(role, params.pathname)) return null;
  const target = role === "website" ? params.config.appHost : params.config.siteHost;
  if (!target) return null;
  return `https://${target}${params.pathname}${params.search ?? ""}`;
}
