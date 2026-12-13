import { describe, expect, it } from "vitest";
import { noteUpdateAction, pendingNoteUpdate } from "./meetingNoteUpdate";

describe("noteUpdateAction", () => {
  it("updates a note that is still LegalNote's own draft", () => {
    expect(noteUpdateAction([{ versionType: "system_generated", status: "draft" }])).toBe("update");
  });
  it("updates again after an earlier automatic update (two rejoins)", () => {
    expect(
      noteUpdateAction([
        { versionType: "system_generated", status: "draft" },
        { versionType: "system_generated", status: "draft" },
      ]),
    ).toBe("update");
  });
  it("only offers once the fee earner has edited the note", () => {
    expect(
      noteUpdateAction([
        { versionType: "system_generated", status: "draft" },
        { versionType: "fee_earner_amended", status: "draft" },
      ]),
    ).toBe("offer");
  });
  it("only offers once the note is adopted", () => {
    expect(noteUpdateAction([{ versionType: "system_generated", status: "approved" }])).toBe("offer");
    expect(
      noteUpdateAction([{ versionType: "system_generated", status: "draft", approvedAt: new Date() }]),
    ).toBe("offer");
  });
  it("only offers after a further version the fee earner asked for", () => {
    expect(
      noteUpdateAction([
        { versionType: "system_generated", status: "draft" },
        { versionType: "further_produced", status: "draft" },
      ]),
    ).toBe("offer");
  });
});

describe("pendingNoteUpdate", () => {
  const t1 = { id: "t1", createdAt: "2026-12-13T10:30:00Z" };
  const t2 = { id: "t2", createdAt: "2026-12-13T11:10:00Z" };

  it("is null with one transcript", () => {
    expect(pendingNoteUpdate([t1], [{ id: "d1", type: "attendance_note", isActive: true, transcriptSnapshotId: "t1" }])).toBeNull();
  });
  it("offers the update when the note was made before the rejoin", () => {
    expect(
      pendingNoteUpdate([t1, t2], [{ id: "d1", type: "attendance_note", isActive: true, transcriptSnapshotId: "t1" }]),
    ).toEqual({ documentId: "d1", transcriptId: "t2" });
  });
  it("is null once a note was made from the newest transcript", () => {
    expect(
      pendingNoteUpdate(
        [t2, t1],
        [
          { id: "d1", type: "attendance_note", isActive: false, transcriptSnapshotId: "t1" },
          { id: "d2", type: "attendance_note", isActive: true, transcriptSnapshotId: "t2" },
        ],
      ),
    ).toBeNull();
  });
  it("ignores client letters", () => {
    expect(
      pendingNoteUpdate([t1, t2], [{ id: "l1", type: "client_letter", isActive: true, transcriptSnapshotId: "t1" }]),
    ).toBeNull();
  });
});
