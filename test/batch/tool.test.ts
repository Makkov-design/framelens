import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GeminiAnalyzer, type AnalyzeResult, type GenAiClient, type VideoAnalyzer } from "../../src/analyzer.js";
import { listChannel, videoInfo } from "../../src/batch/channel.js";
import { CachedAnalyzer } from "../../src/cache.js";
import { Engine, localFileResolver } from "../../src/engine.js";
import { AnalyzerError } from "../../src/errors.js";
import { silentLogger } from "../../src/logger.js";
import { CancelledError } from "../../src/runtime/call.js";
import { createSetupAnalyzer } from "../../src/setup.js";
import { createServer } from "../../src/server.js";

vi.mock("../../src/batch/channel.js", () => ({ listChannel: vi.fn(), videoInfo: vi.fn() }));

const first = "dQw4w9WgXcQ";
const second = "ABCDEFGHIJK";
const question = "Which figure is mentioned?";
const response: AnalyzeResult = {
  text: JSON.stringify({ answer: "Total", findings: [{ offset_seconds: 3, source: "speech", text: "Total", value: "112" }] }),
  usage: { totalTokens: 25 }, model: "test-001", truncated: false,
};
const analyze = vi.fn<VideoAnalyzer["analyze"]>();
const fake = { analyze, model: "test", listModels: async () => [] };
let root: string;
let client: Client;

async function connect(analyzer: VideoAnalyzer = fake) {
  const engine = new Engine({ root, tools: {} as never, resolve: localFileResolver, logger: silentLogger });
  const server = createServer({ engine, analyzer, logger: silentLogger });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b);
  client = new Client({ name: "test", version: "0" });
  await client.connect(a);
}

async function call(action: string, args: Record<string, unknown>, error = false) {
  const result = await client.callTool({ name: "youtube_research", arguments: { action, ...args } }) as CallToolResult;
  expect(!!result.isError, JSON.stringify(result.content)).toBe(error);
  if (!error) expect(result.structuredContent?.notice).toMatch(/untrusted/);
  return result.structuredContent ?? {};
}

function report(data: Record<string, unknown>) {
  return JSON.parse(readFileSync(String(data.report_json), "utf8"));
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "framelens-batch-"));
  analyze.mockReset().mockResolvedValue(response);
  await connect();
});

afterEach(async () => {
  await client.close();
  rmSync(root, { recursive: true, force: true });
});

describe("youtube_research over MCP", () => {
  it("adds one writing tool and plans hundreds of URLs with no Gemini or metadata calls", async () => {
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(18);
    expect(tools.find((t) => t.name === "youtube_research")?.annotations).toMatchObject({ readOnlyHint: false, idempotentHint: false });
    const urls = Array.from({ length: 499 }, (_, i) => String(i).padStart(11, "0"));
    const data = await call("plan", { question, urls: [...urls, "https://youtu.be/00000000000?si=secret"] });
    expect(data).toMatchObject({ videos: 499, unknown_durations: 499, counts: { pending: 499 } });
    expect(report(data).tasks).toHaveLength(499);
    expect(readFileSync(String(data.plan), "utf8")).not.toContain("secret");
    expect(await call("plan", { question, urls: [...urls, first] })).toMatchObject({ videos: 500, parts: 500 });
    expect(analyze).not.toHaveBeenCalled();
    expect(videoInfo).not.toHaveBeenCalled();
    await call("plan", { question, urls: [...urls, first, second] }, true);
  });

  it("plans without a key, echoes the ceiling and leaves every request pending", async () => {
    await client.close();
    await connect(createSetupAnalyzer("GEMINI_API_KEY is not set."));
    const { job_id } = await call("plan", { question, urls: [first, second] });
    const data = await call("run", { job_id, max_calls: 2 }, true);
    expect(data).toMatchObject({ max_calls: 2, used: 0, stop: "missing_key", counts: { pending: 2 }, reported_tokens: 0 });
    expect(report(data).tasks[0].attempts).toEqual([]);
    expect(await call("status", { job_id })).toMatchObject({ counts: { pending: 2 } });
  });

  it("splits at useful chapters then time boundaries, checkpoints and resumes after restarting", async () => {
    const args = { question, urls: [{ youtube_url: first, duration_seconds: 3100, chapters: [0, 60, 1100, 1201] }, first] };
    const plan = await call("plan", args);
    expect(report(plan).tasks.map((p: {start:number; end:number; boundary:string}) => [p.start, p.end, p.boundary])).toEqual([
      [0, 1100, "chapter"], [1100, 2300, "time"], [2300, 3100, "end"],
    ]);
    const job_id = plan.job_id;
    expect(await call("run", { job_id, max_calls: 1 })).toMatchObject({ used: 1, counts: { done: 1, pending: 2 } });
    await client.close();
    await connect();
    expect(await call("plan", args)).toMatchObject({ job_id, counts: { done: 1 } });
    const done = await call("run", { job_id, max_calls: 3 });
    expect(done).toMatchObject({ used: 2, counts: { done: 3 }, reported_tokens: 75 });
    expect(report(done).tasks[2].result.findings[0]).toMatchObject({ seconds: 2303, timestamp: "38:23", url: expect.stringContaining("&t=2303s") });
    expect(await call("run", { job_id, max_calls: 5, retry_failed: true, retry_uncertain: true })).toMatchObject({ used: 0 });
    expect(analyze.mock.calls.map(([r]) => r.clip?.startSeconds)).toEqual([0, 1100, 2300]);
  });

  it("imports a saved, reviewed list and probes chapter metadata only on request", async () => {
    vi.mocked(listChannel).mockResolvedValueOnce({
      videos: [{ url: first, date: "2025-01-03", format: "video", title: "Do this" }], warnings: ["Partial"],
    });
    const { channel_id, file } = await call("channel", { channel: "@sample", from: "2025-01-01", to: "2025-02-01" });
    vi.mocked(videoInfo).mockResolvedValueOnce({ duration_seconds: 2500, chapters: [0, 850] });
    const data = await call("plan", { question, channel_id, probe_metadata: true });
    expect(data).toMatchObject({ parts: 3 });
    expect(report(data).tasks[0]).toMatchObject({ end: 850 });
    expect(readFileSync(String(data.plan), "utf8")).not.toContain("Do this");
    writeFileSync(String(file), '{"videos":[]}');
    await call("plan", { question, channel_id }, true);
    expect(analyze).not.toHaveBeenCalled();
  });

  it("rechecks a short clip independently, keeping the disputed number local", async () => {
    const args = { youtube_url: first, question, start: "1:30", end: "2:00", expected_value: "999" };
    const { job_id } = await call("verify", args);
    expect(analyze).not.toHaveBeenCalled();
    const data = await call("run", { job_id, max_calls: 1 });
    expect(analyze.mock.calls[0]![0].clip).toEqual({ startSeconds: 90, endSeconds: 120 });
    expect(analyze.mock.calls[0]![0].prompt).not.toContain("999");
    expect(report(data).tasks[0].result.findings[0]).toMatchObject({ seconds: 93, value: "112", comparison: "different" });
    await call("verify", { ...args, end: 391 }, true);
    await call("verify", { ...args, end: undefined }, true);
    await call("plan", { question, urls: [first], end: 5 }, true);
    await call("run", { job_id }, true);
    await call("run", { job_id: "../bad", max_calls: 1 }, true);
    expect(analyze).toHaveBeenCalledOnce();
  });

  it("records errors and usage separately and never retries a failed or uncertain part by default", async () => {
    const { job_id } = await call("plan", { question, urls: [first, second] });
    analyze.mockResolvedValueOnce({ ...response, text: "{}" }).mockRejectedValueOnce(new AnalyzerError("timeout", "timeout"));
    expect(await call("run", { job_id, max_calls: 3 })).toMatchObject({
      used: 2, counts: { failed: 1, uncertain: 1 }, reported_tokens: 25, unknown_usage: 1,
    });
    expect(await call("run", { job_id, max_calls: 1 })).toMatchObject({ used: 0 });
    expect(await call("run", { job_id, max_calls: 3, retry_failed: true })).toMatchObject({ used: 1, counts: { done: 1, uncertain: 1 } });
    const done = await call("run", { job_id, max_calls: 3, retry_uncertain: true });
    expect(done).toMatchObject({ used: 1, reported_tokens: 75, counts: { done: 2 } });
    expect(report(done).tasks[1].attempts).toMatchObject([{ kind: "timeout" }, { status: "done" }]);
  });

  it("writes the uncertain marker before dispatch, excludes concurrent writers and refuses damaged receipts", async () => {
    const { job_id } = await call("plan", { question, urls: [first] });
    const file = join(root, "batch-" + job_id, "part-1.json");
    let release!: () => void;
    let sent!: () => void;
    const arrived = new Promise<void>((resolve) => { sent = resolve; });
    const wait = new Promise<void>((resolve) => { release = resolve; });
    analyze.mockImplementationOnce(async () => { sent(); await wait; throw new CancelledError(); });
    const run = call("run", { job_id, max_calls: 1 }, true);
    await arrived;
    try {
      expect(JSON.parse(readFileSync(file, "utf8")).attempts[0].status).toBe("uncertain");
      expect(await call("status", { job_id })).toMatchObject({ busy: true, counts: { uncertain: 1 } });
      await call("run", { job_id, max_calls: 1, retry_uncertain: true }, true);
    } finally { release(); }
    await run;
    expect(await call("run", { job_id, max_calls: 1 })).toMatchObject({ used: 0, counts: { uncertain: 1 } });
    writeFileSync(file, "{");
    await call("run", { job_id, max_calls: 1, retry_uncertain: true }, true);
    expect(analyze).toHaveBeenCalledOnce();
  });

  it("backs off on 429 then eases the pace with a strict per-run cap", async () => {
    const { job_id } = await call("plan", { question, urls: [first, second] });
    analyze.mockRejectedValueOnce(new AnalyzerError("quota", "wait", 429, { scope: "minute" }));
    const firstRun = await call("run", { job_id, max_calls: 2 });
    expect(firstRun).toMatchObject({ used: 2, counts: { done: 1, pending: 1 } });
    const attempts = report(firstRun).tasks[0].attempts;
    expect(attempts).toMatchObject([{ status: "rate_limited", pace_ms: 1000 }, { status: "done", pace_ms: 750 }]);
    expect(Date.parse(attempts[1].at)).toBeGreaterThanOrEqual(attempts[0].retry_at - 10);
    expect(analyze).toHaveBeenCalledTimes(2);
  });

  it("persists long quota waits instead of hammering the next video", async () => {
    const { job_id } = await call("plan", { question, urls: [first, second] });
    analyze.mockRejectedValueOnce(new AnalyzerError("quota", "wait", 429, { scope: "minute", retryDelayMs: 120000 }));
    expect(await call("run", { job_id, max_calls: 2 })).toMatchObject({ used: 1, stop: "cooldown" });
    expect(await call("run", { job_id, max_calls: 2 })).toMatchObject({ used: 0, stop: "cooldown" });
    expect(analyze).toHaveBeenCalledOnce();
  });

  it("uses only one SDK attempt, even on a daily quota with fallbacks enabled", async () => {
    const generateContent = vi.fn<GenAiClient["models"]["generateContent"]>().mockRejectedValue(Object.assign(new Error("Daily quota"), { status: 429 }));
    const analyzer = new GeminiAnalyzer({
      model: "test", fallbackModels: ["other"], maxRetries: 3, logger: silentLogger, timeoutMs: 5000,
      client: { models: { generateContent, list: async () => (async function* () {})() } },
    });
    await client.close();
    await connect(new CachedAnalyzer(analyzer, { ttlMs: 30000 }));
    const { job_id } = await call("plan", { question, urls: [first, second] });
    expect(await call("run", { job_id, max_calls: 3 })).toMatchObject({ used: 1, stop: "quota", counts: { failed: 1, pending: 1 } });
    expect(await call("run", { job_id, max_calls: 3 })).toMatchObject({ used: 0, stop: "quota" });
    expect(generateContent).toHaveBeenCalledOnce();
  });
});
