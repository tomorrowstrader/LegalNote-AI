import { describe, expect, it } from "vitest";
import { belongsOnHost, hostFromUrl, hostRedirectFor, hostRole, pathRole } from "./siteHosts";

const on = { appHost: "app.legalnote.ai", siteHost: "legalnote.ai" };
const off = { appHost: null, siteHost: "legalnote.ai" };

describe("pathRole", () => {
  it("marks marketing pages as website", () => {
    for (const p of ["/features", "/security", "/privacy", "/terms", "/talk", "/demo/family", "/pricing/"]) {
      expect(pathRole(p)).toBe("website");
    }
  });

  it("marks app pages as app, including signed-in security and checkout", () => {
    for (const p of ["/", "/login", "/case/1", "/app/security", "/get-started", "/welcome", "/subscribe", "/share/x", "/join/t", "/dpa", "/demo-generator", "/support"]) {
      expect(pathRole(p)).toBe("app");
    }
  });

  it("marks the API, files and the consent page as shared", () => {
    for (const p of ["/api/cases", "/assets/email/logo.png", "/fonts/a.woff2", "/consent/abc", "/favicon.ico", "/og-security.png", "/robots.txt", "/healthz", "/objects/x"]) {
      expect(pathRole(p)).toBe("shared");
    }
  });
});

describe("hostRole", () => {
  it("is off until APP_HOST is set", () => {
    expect(hostRole("legalnote.ai", off)).toBe("other");
    expect(hostRole("app.legalnote.ai", off)).toBe("other");
  });

  it("knows the website, www and the app", () => {
    expect(hostRole("legalnote.ai", on)).toBe("website");
    expect(hostRole("www.legalnote.ai", on)).toBe("website");
    expect(hostRole("APP.legalnote.ai", on)).toBe("app");
    expect(hostRole("localhost", on)).toBe("other");
    expect(hostRole("legalnote-production.up.railway.app", on)).toBe("other");
  });
});

describe("belongsOnHost", () => {
  it("shows the website at / on the website host, and the app at / on the app host", () => {
    expect(belongsOnHost("website", "/")).toBe(true);
    expect(belongsOnHost("app", "/")).toBe(true);
  });

  it("keeps sign-in starts off the website host", () => {
    expect(belongsOnHost("website", "/api/auth/google")).toBe(false);
    expect(belongsOnHost("website", "/api/auth/google/callback")).toBe(true);
    expect(belongsOnHost("app", "/api/auth/google")).toBe(true);
  });
});

describe("hostRedirectFor", () => {
  it("does nothing while the split is off", () => {
    expect(hostRedirectFor({ hostname: "legalnote.ai", pathname: "/case/1", config: off })).toBeNull();
  });

  it("sends app pages on the website to the app, keeping path and query", () => {
    expect(hostRedirectFor({ hostname: "legalnote.ai", pathname: "/share/abc", search: "?x=1", config: on })).toBe(
      "https://app.legalnote.ai/share/abc?x=1",
    );
    expect(hostRedirectFor({ hostname: "legalnote.ai", pathname: "/login", config: on })).toBe(
      "https://app.legalnote.ai/login",
    );
    expect(hostRedirectFor({ hostname: "legalnote.ai", pathname: "/api/login", config: on })).toBe(
      "https://app.legalnote.ai/api/login",
    );
  });

  it("sends marketing pages on the app to the website", () => {
    expect(hostRedirectFor({ hostname: "app.legalnote.ai", pathname: "/features", config: on })).toBe(
      "https://legalnote.ai/features",
    );
  });

  it("serves shared paths and the right pages where they are", () => {
    expect(hostRedirectFor({ hostname: "legalnote.ai", pathname: "/", config: on })).toBeNull();
    expect(hostRedirectFor({ hostname: "legalnote.ai", pathname: "/api/stripe/webhook", config: on })).toBeNull();
    expect(hostRedirectFor({ hostname: "legalnote.ai", pathname: "/consent/t", config: on })).toBeNull();
    expect(hostRedirectFor({ hostname: "app.legalnote.ai", pathname: "/case/1", config: on })).toBeNull();
    expect(hostRedirectFor({ hostname: "localhost", pathname: "/features", config: on })).toBeNull();
  });
});

describe("hostFromUrl", () => {
  it("reads a host from a URL setting", () => {
    expect(hostFromUrl("https://App.LegalNote.ai/")).toBe("app.legalnote.ai");
    expect(hostFromUrl("not a url")).toBeNull();
    expect(hostFromUrl(undefined)).toBeNull();
  });
});
