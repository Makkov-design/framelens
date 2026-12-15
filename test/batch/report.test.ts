import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { Plan, Task } from "../../src/batch/plan.js";
import type { Row } from "../../src/batch/queue.js";
import { writeReports } from "../../src/batch/report.js";
import { Workspace } from "../../src/workspace/workspace.js";

const root = mkdtempSync(join(tmpdir(), "framelens-report-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const ws = new Workspace(root, "batch-abc");
const task: Task = { video_id: "dQw4w9WgXcQ", start: 3600, end: 3650, boundary: "verification" };
const plan: Plan = {
  version: 1, mode: "verify", model: "test", detail: "default",
  question: "How many copies?", expected_value: "110", tasks: [task],
};
const attempt = { at: "2026-01-01T10:00:00Z", model: "test", pace_ms: 0 };

describe("batch reports", () => {
  it("counts known usage across all attempts, keeps pending parts and escapes third-party text", () => {
    const tasks: Task[] = ["abcdefghijk", "12345678901", "yyyyyyyyyyy"].map((video_id) => ({ video_id, start: 0, boundary: "unknown" }));
    const rows: Row[] = tasks.map((task, i) => ({ task, file: ws.path(`part-${i + 1}.json`), attempts: [] }));
    rows[0]!.attempts.push(
      { ...attempt, status: "rate_limited", kind: "quota", error: "Wait\n# fake heading" },
      { ...attempt, status: "failed", error: "<img src=x>", usage: { totalTokens: 10 } },
    );
    rows[1]!.attempts.push(
      { ...attempt, status: "uncertain", usage: { promptTokens: 25 } },
      { ...attempt, status: "done", usage: { totalTokens: 0 } },
    );
    rows[1]!.result = { answer: "![image](https://bad.example)", evidence: "inferred", findings: [] };
    const paths = writeReports(ws, { ...plan, mode: "plan", expected_value: undefined, tasks }, rows);
    expect(paths).toEqual({ report_json: ws.path("report.json"), report_md: ws.path("report.md"), reported_tokens: 10, unknown_usage: 2 });
    expect(ws.readJson("report.json")).toMatchObject({
      job_id: "abc", reported_tokens: 10, unknown_usage: 2,
      tasks: [
        { status: "failed", attempts: rows[0]!.attempts, file: rows[0]!.file },
        { status: "done", attempts: rows[1]!.attempts, result: rows[1]!.result },
        { status: "pending", attempts: [], result: null, start: 0, end: null },
      ],
    });
    const md = readFileSync(paths.report_md, "utf8");
    expect(md).toContain("third-party");
    expect(md).toContain("No supporting findings");
    expect(md).toContain("input 25");
    expect(md).toContain("unknown tokens");
    expect(md).not.toContain("\n# fake heading");
    expect(md).toContain("\\<img src=x\\>");
    expect(md).not.toMatch(/(?<!\\)<img/);
    expect(md).not.toContain("![image]");
    expect(md).not.toContain("https://bad.example");
  });

  it("links each absolute time and compares exact strings without treating a match as proof", () => {
    const item = { source: "speech", text: "Sales", evidence: "inferred", unit: "copies", period: "January" } as const;
    const paths = writeReports(ws, plan, [{
      task, file: ws.path("part-1.json"), attempts: [{ ...attempt, status: "done", usage: { totalTokens: 30 } }],
      result: {
        answer: "Two figures.", evidence: "inferred",
        findings: [
          { ...item, seconds: 3601, value: "110", quote: "110 copies" },
          { ...item, seconds: 3610, value: "110.0", source: "on_screen" },
          { ...item, seconds: 3620 },
        ],
      },
    }]);
    const url = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
    expect(ws.readJson("report.json")).toMatchObject({
      expected_value: "110",
      tasks: [{ ...task, url: `${url}&t=3600s`, result: { findings: [
        { comparison: "match", timestamp: "1:00:01", url: `${url}&t=3601s` },
        { comparison: "different", timestamp: "1:00:10" },
        { comparison: "no_value", timestamp: "1:00:20" },
      ] } }],
    });
    const md = readFileSync(paths.report_md, "utf8");
    expect(md).toContain(`[1:00:01](${url}&t=3601s)`);
    expect(md).toContain("period January");
    expect(md).toContain("110 copies");
    expect(md).toContain("inferred");
    expect(md).toContain("does not verify");
    expect(md).toContain("different");
  });
});
