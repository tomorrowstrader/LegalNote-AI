import { beforeEach, describe, expect, it, vi } from "vitest";

const { getObjectEntityFileMock } = vi.hoisted(() => ({ getObjectEntityFileMock: vi.fn() }));

vi.mock("../objectStorage", () => ({
  ObjectStorageService: class {
    getObjectEntityFile = getObjectEntityFileMock;
  },
}));

import { AssemblyAIService } from "./assemblyAIService";
import { removeAssemblyTranscriptAfterStorage } from "./assemblyAIRetention";

type Route = { method: string; match: RegExp; status: number; body?: unknown };

function mockFetch(routes: Route[]) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const route = routes.find((r) => r.method === method && r.match.test(url));
    if (!route) throw new Error(`Unexpected ${method} ${url}`);
    const body = route.body === undefined ? null : JSON.stringify(route.body);
    return new Response(body, { status: route.status });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function deleteCalls(fetchMock: ReturnType<typeof mockFetch>) {
  return fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === "DELETE");
}

const upload: Route = { method: "POST", match: /\/v2\/upload$/, status: 200, body: { upload_url: "https://cdn/x" } };
const create: Route = { method: "POST", match: /\/v2\/transcript$/, status: 200, body: { id: "tr_1" } };
const completed = (extra: Record<string, unknown> = {}): Route => ({
  method: "GET",
  match: /\/v2\/transcript\/tr_1$/,
  status: 200,
  body: { id: "tr_1", status: "completed", text: "hello", utterances: null, audio_duration: 5, speech_model_used: null, error: null, ...extra },
});
const del = (status = 200): Route => ({ method: "DELETE", match: /\/v2\/transcript\/tr_1$/, status, body: status === 200 ? { id: "tr_1" } : "nope" });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  process.env.ASSEMBLYAI_API_KEY = "test-key";
});

describe("AssemblyAIService.deleteTranscript", () => {
  it("sends DELETE to the EU transcript endpoint with the API key", async () => {
    const fetchMock = mockFetch([del()]);
    await new AssemblyAIService().deleteTranscript("tr_1");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.eu.assemblyai.com/v2/transcript/tr_1");
    expect(init.method).toBe("DELETE");
    expect((init.headers as Record<string, string>).Authorization).toBe("test-key");
  });

  it("treats 404 as already deleted", async () => {
    mockFetch([del(404)]);
    await expect(new AssemblyAIService().deleteTranscript("tr_1")).resolves.toBeUndefined();
  });

  it("throws on other failures, and the quiet version logs instead", async () => {
    mockFetch([del(500)]);
    const service = new AssemblyAIService();
    await expect(service.deleteTranscript("tr_1")).rejects.toThrow(/500/);
    await expect(service.deleteTranscriptQuietly("tr_1")).resolves.toBe(false);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("tr_1 not deleted"));
  });
});

describe("quick note transcription (transcribeBuffer)", () => {
  it("deletes AssemblyAI's transcript after returning the text", async () => {
    const fetchMock = mockFetch([upload, create, completed(), del()]);
    await expect(new AssemblyAIService().transcribeBuffer(Buffer.from("a"))).resolves.toBe("hello");
    expect(deleteCalls(fetchMock)).toHaveLength(1);
  });

  it("still deletes when the transcription fails", async () => {
    const fetchMock = mockFetch([upload, create, completed({ status: "error", error: "bad audio" }), del()]);
    await expect(new AssemblyAIService().transcribeBuffer(Buffer.from("a"))).rejects.toThrow(/bad audio/);
    expect(deleteCalls(fetchMock)).toHaveLength(1);
  });

  it("returns the text even if the delete fails", async () => {
    const fetchMock = mockFetch([upload, create, completed(), del(500)]);
    await expect(new AssemblyAIService().transcribeBuffer(Buffer.from("a"))).resolves.toBe("hello");
    expect(deleteCalls(fetchMock)).toHaveLength(1);
  });
});

describe("diarized transcription", () => {
  it("returns the provider id and does not delete before LegalNote saves its copy", async () => {
    getObjectEntityFileMock.mockResolvedValue(Buffer.from("audio"));
    const fetchMock = mockFetch([upload, create, completed()]);
    const result = await new AssemblyAIService().transcribeWithDiarization("p", 5);
    expect(result.providerTranscriptId).toBe("tr_1");
    expect(deleteCalls(fetchMock)).toHaveLength(0);
  });

  it("deletes a failed saved job before starting a new one", async () => {
    getObjectEntityFileMock.mockResolvedValue(Buffer.from("audio"));
    const fetchMock = mockFetch([
      { method: "GET", match: /\/v2\/transcript\/old$/, status: 200, body: { id: "old", status: "error", error: "x" } },
      { method: "DELETE", match: /\/v2\/transcript\/old$/, status: 200, body: {} },
      upload,
      create,
      completed(),
    ]);
    const result = await new AssemblyAIService().transcribeWithDiarization("p", 5, undefined, undefined, {
      resumeTranscriptId: "old",
    });
    expect(result.providerTranscriptId).toBe("tr_1");
    expect(deleteCalls(fetchMock).map(([url]) => url)).toEqual(["https://api.eu.assemblyai.com/v2/transcript/old"]);
  });
});

describe("removeAssemblyTranscriptAfterStorage", () => {
  const utterances = [{ speaker: "A", text: "hello", start: 0, end: 1, confidence: 1 }];

  function setup(stored: unknown) {
    const storage = {
      getTranscript: vi.fn(async () => stored),
      createAuditLog: vi.fn(async () => ({})),
    };
    const assemblyAI = new AssemblyAIService();
    return { storage, assemblyAI };
  }

  const base = {
    providerTranscriptId: "tr_1",
    transcriptId: "t1",
    expectedContent: "hello",
    expectedUtterances: utterances,
    userId: "u1",
    caseId: "c1",
  };

  it("deletes once the saved transcript matches and logs it", async () => {
    const fetchMock = mockFetch([del()]);
    const { storage, assemblyAI } = setup({ id: "t1", content: "hello", utterances });
    await expect(
      removeAssemblyTranscriptAfterStorage({ ...base, storage: storage as never, assemblyAI }),
    ).resolves.toBe(true);
    expect(deleteCalls(fetchMock)).toHaveLength(1);
    expect(storage.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: "assemblyai_transcript_deleted", transcriptId: "t1", severity: "info" }),
    );
  });

  it("keeps AssemblyAI's copy when the saved transcript differs", async () => {
    const fetchMock = mockFetch([del()]);
    const { storage, assemblyAI } = setup({ id: "t1", content: "hel", utterances });
    await expect(
      removeAssemblyTranscriptAfterStorage({ ...base, storage: storage as never, assemblyAI }),
    ).resolves.toBe(false);
    expect(deleteCalls(fetchMock)).toHaveLength(0);
    expect(storage.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: "assemblyai_transcript_delete_failed", severity: "warning" }),
    );
  });

  it("logs a failed delete without throwing", async () => {
    mockFetch([del(500)]);
    const { storage, assemblyAI } = setup({ id: "t1", content: "hello", utterances });
    await expect(
      removeAssemblyTranscriptAfterStorage({ ...base, storage: storage as never, assemblyAI }),
    ).resolves.toBe(false);
    expect(storage.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "assemblyai_transcript_delete_failed",
        metadata: expect.objectContaining({ error: expect.stringContaining("500") }),
      }),
    );
  });

  it("does not throw when the audit log write fails", async () => {
    mockFetch([del()]);
    const { storage, assemblyAI } = setup({ id: "t1", content: "hello", utterances });
    storage.createAuditLog.mockRejectedValue(new Error("db down"));
    await expect(
      removeAssemblyTranscriptAfterStorage({ ...base, storage: storage as never, assemblyAI }),
    ).resolves.toBe(true);
  });
});
