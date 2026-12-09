import { describe, expect, it } from "vitest";
import { mergeUndertakingCandidates, undertakingsToConfirm } from "./undertakingCandidates";

const c = (q: string, s?: string) => ({ wording: q, speaker: null, sourceQuote: q, deadline: null, meetingSessionId: s });

describe("mergeUndertakingCandidates", () => {
  it("keeps an earlier meeting's suggestions when a later meeting adds its own", () => {
    const out = mergeUndertakingCandidates([c("a", "s1")], [c("b", "s2")], "s2");
    expect(out.map((x) => x.sourceQuote)).toEqual(["a", "b"]);
  });
  it("replaces only the same meeting's suggestions when it is run again", () => {
    const out = mergeUndertakingCandidates([c("a", "s1"), c("old", "s2")], [c("new", "s2")], "s2");
    expect(out.map((x) => x.sourceQuote)).toEqual(["a", "new"]);
  });
  it("does not duplicate a quote already kept", () => {
    expect(mergeUndertakingCandidates([c("a", "s1")], [c("a", "s2")], "s2")).toHaveLength(1);
  });
  it("copes with nothing stored yet", () => {
    expect(mergeUndertakingCandidates(undefined, [c("a", "s1")], "s1")).toHaveLength(1);
  });
});

describe("undertakingsToConfirm", () => {
  it("leaves out dismissed and registered ones", () => {
    const out = undertakingsToConfirm([c("a"), c("b"), c("d")], ["b"], ["d"]);
    expect(out.map((x) => x.sourceQuote)).toEqual(["a"]);
  });
});
