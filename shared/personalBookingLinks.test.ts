import { describe, expect, it } from "vitest";
import { earliestBookableStart, expandOfferedTimes, freeOfBusy, normaliseExtraGuests } from "./personalBookingLinks";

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

describe("expandOfferedTimes", () => {
  const now = at("2026-12-01T09:00:00Z");
  const hhmm = (ds: Date[]) => ds.map((d) => d.toISOString().slice(11, 16));

  it("keeps a single time as it is", () => {
    expect(hhmm(expandOfferedTimes([{ start: at("2026-12-08T10:00:00Z") }], 30, now))).toEqual(["10:00"]);
  });

  it("offers every 30 minute start that finishes inside a window", () => {
    const out = expandOfferedTimes([{ start: at("2026-12-08T10:00:00Z"), end: at("2026-12-08T11:30:00Z") }], 20, now);
    expect(hhmm(out)).toEqual(["10:00", "10:30", "11:00"]);
  });

  it("stops booking an hour before the start", () => {
    expect(earliestBookableStart(now).toISOString()).toBe("2026-12-01T10:00:00.000Z");
  });

  it("offers nothing from a window shorter than the call", () => {
    expect(expandOfferedTimes([{ start: at("2026-12-08T10:00:00Z"), end: at("2026-12-08T10:20:00Z") }], 30, now)).toEqual([]);
  });

  it("mixes times and windows, sorted, without duplicates or past times", () => {
    const out = expandOfferedTimes(
      [
        { start: at("2026-12-08T14:00:00Z") },
        { start: at("2026-12-08T10:00:00Z"), end: at("2026-12-08T10:45:00Z") },
        { start: at("2026-12-08T10:15:00Z") },
        { start: at("2026-11-30T10:00:00Z") },
      ],
      30,
      now,
    );
    expect(hhmm(out)).toEqual(["10:00", "10:15", "14:00"]);
  });
});

describe("normaliseExtraGuests", () => {
  it("trims, lower-cases, drops blanks, duplicates and people already invited", () => {
    const out = normaliseExtraGuests(
      [
        { name: " Sam ", email: " Sam@Firm.co.uk " },
        { name: "Sam again", email: "sam@firm.co.uk" },
        { name: "Main", email: "main@firm.co.uk" },
        { name: "", email: "" },
        { name: "", email: "alex@firm.co.uk" },
      ],
      ["Main@firm.co.uk", null],
    );
    expect(out).toEqual([
      { name: "Sam", email: "sam@firm.co.uk" },
      { name: "alex@firm.co.uk", email: "alex@firm.co.uk" },
    ]);
  });
});
