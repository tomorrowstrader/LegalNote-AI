import { belongsOnHost, type HostRole } from "@shared/siteHosts";

/**
 * Which host this page was served on (website at legalnote.ai, app at app.legalnote.ai). The
 * server writes it into the page head; see server/siteHostConfig.ts. "other" means the split is
 * off or this is a local, staging or preview server, and everything behaves as before.
 */

function meta(name: string): string {
  if (typeof document === "undefined") return "";
  return document.querySelector(`meta[name="${name}"]`)?.getAttribute("content") ?? "";
}

export function currentHostRole(): HostRole {
  const role = meta("ln-host-role");
  return role === "website" || role === "app" ? role : "other";
}

/** The public website, for marketing links (demo, /talk). Same origin when the split is off. */
export function siteOrigin(): string {
  if (currentHostRole() === "other") return window.location.origin;
  return meta("ln-site-origin").replace(/\/$/, "") || window.location.origin;
}

/** The app, for links from the website into the app. Same origin when the split is off. */
export function appOrigin(): string {
  if (currentHostRole() === "other") return window.location.origin;
  return meta("ln-app-origin").replace(/\/$/, "") || window.location.origin;
}

/**
 * Full address to load when an in-app navigation crosses to the other host, or null to stay.
 * In-app links never reach the server, so its redirects can't catch them.
 */
export function crossHostUrl(pathname: string, search = ""): string | null {
  const role = currentHostRole();
  if (role === "other" || belongsOnHost(role, pathname)) return null;
  const origin = role === "website" ? appOrigin() : siteOrigin();
  if (origin === window.location.origin) return null;
  return `${origin}${pathname}${search}`;
}
