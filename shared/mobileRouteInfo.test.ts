import { describe, expect, it } from "vitest";
import { mobileRouteInfo } from "./mobileRouteInfo";

describe("mobileRouteInfo", () => {
  it("treats the dashboard as home, with no Back", () => {
    expect(mobileRouteInfo("/")).toMatchObject({ isHome: true, isRoot: true });
  });

  it("treats bottom-bar destinations as roots", () => {
    expect(mobileRouteInfo("/cases")).toMatchObject({ title: "Matters", isRoot: true, isHome: false });
    expect(mobileRouteInfo("/capture?mode=join")).toMatchObject({ title: "Capture", isRoot: true });
  });

  it("gives a matter page Back to Matters and its id", () => {
    expect(mobileRouteInfo("/case/abc-123?sessionId=s1")).toMatchObject({
      title: "Matter",
      isRoot: false,
      parent: "/cases",
      caseId: "abc-123",
    });
  });

  it("gives a client page Back to Clients and its id", () => {
    expect(mobileRouteInfo("/clients/c9")).toMatchObject({ title: "Client", parent: "/clients", clientId: "c9" });
    expect(mobileRouteInfo("/clients")).toMatchObject({ title: "Clients", isRoot: false, parent: "/" });
  });

  it("ignores a trailing slash and falls back safely", () => {
    expect(mobileRouteInfo("/settings/")).toMatchObject({ title: "Settings" });
    expect(mobileRouteInfo("/admin/billing")).toMatchObject({ title: "Admin" });
    expect(mobileRouteInfo("/something-new")).toMatchObject({ title: "LegalNote", parent: "/" });
  });
});
