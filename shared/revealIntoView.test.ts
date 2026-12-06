import { describe, expect, it } from "vitest";
import { REVEAL_WINDOW_MS, shouldRevealIntoView } from "./revealIntoView";

const view = { top: 100, bottom: 700, height: 600 };

describe("shouldRevealIntoView", () => {
  it("scrolls to a box that opened below the visible area right after a click", () => {
    expect(
      shouldRevealIntoView({ view, element: { top: 650, bottom: 900, height: 250 }, msSinceInteraction: 50 }),
    ).toBe(true);
  });

  it("scrolls to content that appeared above the visible area", () => {
    expect(
      shouldRevealIntoView({ view, element: { top: 20, bottom: 140, height: 120 }, msSinceInteraction: 50 }),
    ).toBe(true);
  });

  it("leaves content that is already fully visible alone", () => {
    expect(
      shouldRevealIntoView({ view, element: { top: 300, bottom: 500, height: 200 }, msSinceInteraction: 50 }),
    ).toBe(false);
  });

  it("ignores a sliver that is barely cut off", () => {
    expect(
      shouldRevealIntoView({ view, element: { top: 400, bottom: 710, height: 310 }, msSinceInteraction: 50 }),
    ).toBe(false);
  });

  it("never scrolls for content that arrives without a recent click, such as background updates", () => {
    expect(
      shouldRevealIntoView({
        view,
        element: { top: 650, bottom: 900, height: 250 },
        msSinceInteraction: REVEAL_WINDOW_MS + 1,
      }),
    ).toBe(false);
  });

  it("ignores empty elements", () => {
    expect(
      shouldRevealIntoView({ view, element: { top: 800, bottom: 800, height: 0 }, msSinceInteraction: 10 }),
    ).toBe(false);
  });
});
