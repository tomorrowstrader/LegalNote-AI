import { describe, expect, it } from "vitest";
import { matchMatters } from "./matterSearch";

const matters = [
  { id: "a", title: "Estate administration", clientName: "Ann Hughes", matterReference: "PRO/0412", createdAt: "2026-10-01" },
  { id: "b", title: "Lease renewal", clientName: "Hugh Patel", matterReference: "COM-77", createdAt: "2026-11-01" },
  { id: "c", title: "Hughes v Lane", clientName: "Mark Lane", matterReference: null, createdAt: "2026-12-01" },
];

describe("matchMatters", () => {
  it("suggests nothing until something is typed", () => {
    expect(matchMatters(matters, "")).toEqual([]);
    expect(matchMatters(matters, "  ")).toEqual([]);
  });

  it("matches word starts in client, title and reference, client first", () => {
    // Two client matches (newest first), then the title match.
    expect(matchMatters(matters, "hug").map((m) => m.id)).toEqual(["b", "a", "c"]);
  });

  it("needs every word to match", () => {
    expect(matchMatters(matters, "ann estate").map((m) => m.id)).toEqual(["a"]);
    expect(matchMatters(matters, "ann lease")).toEqual([]);
  });

  it("finds a reference typed with or without its separators", () => {
    expect(matchMatters(matters, "0412").map((m) => m.id)).toEqual(["a"]);
    expect(matchMatters(matters, "com77").map((m) => m.id)).toEqual(["b"]);
  });

  it("does not match the middle of a name", () => {
    expect(matchMatters(matters, "ughes")).toEqual([]);
  });
});
