import { describe, expect, it } from "vitest";
import { filterMatters, isDueWithinDays, practiceAreasPresent } from "./matterFilters";

const now = new Date("2026-12-06T12:00:00Z");
const matters = [
  { id: "a", practiceArea: "family", deadline: "2026-12-08T00:00:00Z" },
  { id: "b", practiceArea: "family", deadline: null },
  { id: "c", practiceArea: "criminal", deadline: "2026-11-26T00:00:00Z" },
  { id: "d", practiceArea: null, deadline: "2026-12-30T00:00:00Z" },
];

describe("matter quick filters", () => {
  it("keeps everything with no filters", () => {
    expect(filterMatters(matters, { practiceAreas: [], dueThisWeek: false }, now)).toHaveLength(4);
  });

  it("filters to chosen practice areas", () => {
    expect(filterMatters(matters, { practiceAreas: ["family"], dueThisWeek: false }, now).map((m) => m.id)).toEqual(["a", "b"]);
  });

  it("due this week includes overdue and excludes undated or later", () => {
    expect(filterMatters(matters, { practiceAreas: [], dueThisWeek: true }, now).map((m) => m.id)).toEqual(["a", "c"]);
    expect(isDueWithinDays(null, 7, now)).toBe(false);
  });

  it("combines both filters", () => {
    expect(filterMatters(matters, { practiceAreas: ["criminal"], dueThisWeek: true }, now).map((m) => m.id)).toEqual(["c"]);
  });

  it("lists practice areas present, most used first", () => {
    expect(practiceAreasPresent(matters)).toEqual([
      { area: "family", count: 2 },
      { area: "criminal", count: 1 },
    ]);
  });
});
