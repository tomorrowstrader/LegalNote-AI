import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Where one handwritten note ends and the next begins, on the same sheet of paper. Runs the app's
 * own pen session against a stand-in server that records which client's writing reached which note.
 */
type Note = { target: string; holds: Set<string>; sealed: boolean };
let notes: Record<string, Note>;
let pen: any;
const MIN = 60_000;

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ now: new Date("2026-12-23T10:00:00Z") });
  notes = {};
  const win: any = Object.assign(Object.create(globalThis), { addEventListener() {}, removeEventListener() {} });
  win.setTimeout = (...a: any[]) => (globalThis.setTimeout as any)(...a);
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => null }), addEventListener() {} });
  vi.stubGlobal("localStorage", { getItem: () => null, setItem() {}, removeItem() {} });
  vi.stubGlobal("fetch", async (url: string, init?: { body?: string }) => {
    const body = init?.body ? JSON.parse(init.body) : {};
    let reply: any = {};
    const m = String(url).match(/\/api\/ink\/pages\/([^/]+)\/(\w+)$/);
    if (String(url).endsWith("/api/ink/pages")) {
      const id = `note${Object.keys(notes).length + 1}`;
      notes[id] = { target: body.caseId ?? body.meetingImportId ?? body.scheduledMeetingId ?? "unfiled", holds: new Set(), sealed: false };
      reply = { id, caseId: body.caseId ?? null, meetingSessionId: null };
    } else if (m?.[2] === "strokes") for (const s of body.strokes) notes[m[1]].holds.add(s.p[0][0] < 100 ? "A" : "B");
    else if (m?.[2] === "close") notes[m[1]].sealed = true;
    return new Response(JSON.stringify(reply), { status: 200, headers: { "content-type": "application/json" } });
  });
  pen = (await import("../client/src/lib/penSession")).createPenSession();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const settle = () => vi.advanceTimersByTimeAsync(20);
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
/** Client A at the top left of the sheet, client B lower down and to the right. */
async function write(who: "A" | "B", page = 5) {
  for (let i = 0; i < 3; i++)
    for (const dotType of [0, 1, 2])
      pen.onDot("mac", { dotType, x: who === "A" ? 1 + i : 40 + i, y: who === "A" ? 10 : 60, f: 500, timeStamp: Date.now(), pageInfo: { section: 3, owner: 27, book: 1, page } });
  await settle();
  await pen.flushLive();
}
const got = () => Object.values(notes).map((n) => `${n.target}: ${Array.from(n.holds).join("+")}${n.sealed ? " (saved)" : ""}`);

describe("notes sharing a sheet of paper", () => {
  it("Start new note keeps two clients apart with no pause at all", async () => {
    await write("A");
    pen.startNewNote();
    expect(pen.activeStrokes()).toEqual([]);
    await write("B");
    expect(got()).toEqual(["unfiled: A (saved)", "unfiled: B"]);
  });

  it("sends only the note on screen after a long pause; the earlier one waits in Unfiled pages", async () => {
    await write("A");
    await wait(10 * MIN);
    await write("B");
    expect(pen.getState().notePageCount).toBe(1);
    expect(await pen.sealForFiling()).toEqual(["note2"]);
    expect(got()).toEqual(["unfiled: A (saved)", "unfiled: B (saved)"]);
  });

  it("sends every page of a note that runs over", async () => {
    await write("A", 5);
    await write("A", 6);
    expect(pen.getState().notePageCount).toBe(2);
    expect(await pen.sealForFiling()).toEqual(["note1", "note2"]);
  });

  it("in a meeting, a new note stays out of it until the fee earner goes back", async () => {
    pen.claim({ meetingImportId: "callA" }, "Call A");
    await write("A");
    pen.startNewNote();
    expect(pen.getState().into.unfiled).toBe(true);
    expect(pen.getState().setAside).toEqual({ label: "Call A" });
    await write("B");
    pen.returnToMeeting();
    expect(pen.getState().setAside).toBeNull();
    await write("A");
    expect(got()).toEqual(["callA: A (saved)", "unfiled: B (saved)", "callA: A"]);
  });

  it("never asks during a call, however long the pause", async () => {
    pen.claim({ meetingImportId: "callA" }, "Call A");
    await write("A");
    await wait(60 * MIN);
    await write("A");
    expect(pen.getState().askSame).toBeNull();
    expect(got()).toEqual(["callA: A"]);
  });

  it("asks before adding writing to a call that is over, and holds it until answered", async () => {
    const id = pen.claim({ meetingImportId: "callA" }, "Call A");
    await write("A");
    pen.updateClaim(id, { meetingImportId: "callA" }, "Call A", undefined, { over: true });
    await write("B");
    expect(pen.getState().askSame).toEqual({ minutes: null });
    expect(got()).toEqual(["callA: A"]);
    const answered = pen.answerSame(false);
    await settle();
    await answered;
    await settle();
    await pen.flushLive();
    expect(got()).toEqual(["callA: A (saved)", "unfiled: B"]);
  });

  it("asks once after a call, then lets the fee earner write it up", async () => {
    pen.claim({ meetingImportId: "callA" }, "Call A", undefined, { over: true });
    await write("A");
    await pen.answerSame(true);
    await write("A");
    expect(pen.getState().askSame).toBeNull();
    expect(got()).toEqual(["callA: A"]);
  });

  it("in person: asks after a pause once the planned end has passed, not while overrunning", async () => {
    pen.claim({ scheduledMeetingId: "meetA" }, "Meeting A", undefined, { endsAt: Date.now() + 30 * MIN });
    await write("A");
    await wait(28 * MIN);
    await write("A");
    await wait(4 * MIN);
    await write("A"); // two minutes over, still writing
    expect(pen.getState().askSame).toBeNull();
    await wait(15 * MIN);
    await write("B");
    expect(pen.getState().askSame).toEqual({ minutes: 15 });
    expect(got()).toEqual(["meetA: A"]);
  });
});
