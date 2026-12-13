import type { Express, Request } from "express";
import { hostFromUrl, hostRedirectFor, hostRole, type HostConfig, type HostRole } from "@shared/siteHosts";

/**
 * Website at SITE_URL (legalnote.ai), app at APP_URL (app.legalnote.ai).
 * APP_HOST switches the split on; unset, nothing changes. See shared/siteHosts.ts.
 */

const DEFAULT_SITE_URL = "https://legalnote.ai";

/** The public website's address, for links to marketing pages (demo, /talk, email footers). */
export function getSiteUrl(): string {
  return (process.env.SITE_URL || DEFAULT_SITE_URL).replace(/\/$/, "");
}

export function getHostConfig(): HostConfig {
  const appHost = (process.env.APP_HOST || "").trim().toLowerCase() || null;
  return { appHost, siteHost: hostFromUrl(getSiteUrl()) || "legalnote.ai" };
}

export function requestHostRole(req: Request): HostRole {
  return hostRole(req.hostname || "", getHostConfig());
}

/**
 * Sends each GET to the host it belongs on, keeping path and query. Registered before every
 * other route. Never touches non-GET requests, the API (bar sign-in starts) or files.
 */
export function registerHostRedirects(app: Express): void {
  const config = getHostConfig();
  if (!config.appHost) return;
  console.log(`[HOSTS] Website on ${config.siteHost}, app on ${config.appHost}`);
  app.use((req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    const queryAt = req.originalUrl.indexOf("?");
    const target = hostRedirectFor({
      hostname: req.hostname || "",
      pathname: req.path,
      search: queryAt >= 0 ? req.originalUrl.slice(queryAt) : "",
      config,
    });
    if (!target) return next();
    res.redirect(301, target);
  });
}

/** Tells the client which host it is on, so it can link across and pick what "/" shows. */
export function hostMetaTags(req: Request): string {
  const config = getHostConfig();
  const role = hostRole(req.hostname || "", config);
  const appOrigin = config.appHost ? `https://${config.appHost}` : "";
  return [
    `<meta name="ln-host-role" content="${role}">`,
    `<meta name="ln-site-origin" content="${getSiteUrl()}">`,
    `<meta name="ln-app-origin" content="${appOrigin}">`,
  ].join("\n    ");
}

export function injectHostMeta(html: string, req: Request): string {
  return html.replace("</head>", `    ${hostMetaTags(req)}\n  </head>`);
}
