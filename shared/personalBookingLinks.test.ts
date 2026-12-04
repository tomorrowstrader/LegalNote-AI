import { describe, expect, it } from "vitest";
import { freeOfBusy } from "./personalBookingLinks";

const at = (iso: string) => new Date(iso);
const slot = (start: string, end: string) => ({ startsAt: at(start), endsAt: at(end) });

describe("freeOfBusy", () => {
  const slots = [
    slot("2026-12-08T10:00:00Z", "2026-12-08T10:30:00Z"),
    slot("2026-12-08T11:00:00Z", "2026-12-08T11:30:00Z"),
    slot("2026-12-08T14:00:00Z", "2026-12-08T14:30:00Z"),
  ];

  it("drops a time that overlaps a diary entry", () => {
    const busy = [{ start: at("2026-12-08T10:15:00Z"), end: at("2026-12-08T10:45:00Z") }];
    expect(freeOfBusy(slots, busy).map((s) => s.startsAt.toISOString().slice(11, 16))).toEqual(["11:00", "14:00"]);
  });

  it("keeps a time that only touches a diary entry", () => {
    const busy = [{ start: at("2026-12-08T10:30:00Z"), end: at("2026-12-08T11:00:00Z") }];
    expect(freeOfBusy(slots, busy)).toHaveLength(3);
  });

  it("keeps everything when the diary is empty", () => {
    expect(freeOfBusy(slots, [])).toHaveLength(3);
  });
});
