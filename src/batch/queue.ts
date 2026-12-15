import { randomBytes } from "node:crypto";
import { readdirSync, rmSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import type { VideoAnalyzer } from "../analyzer.js";
import { AnalyzerError, InvalidInputError } from "../errors.js";
import { callSignal, CancelledError, reportProgress, throwIfCancelled } from "../runtime/call.js";
import { oneLine } from "../text.js";
import type { Workspace } from "../workspace/workspace.js";
import { parseVideoRef } from "../youtube.js";
import { evidenceRequest, evidenceSchema, parseEvidence, type Evidence } from "./evidence.js";
import type { Args, Plan, Task } from "./plan.js";

const count = z.int().nonnegative();
const attempt = z.strictObject({
  at: z.iso.datetime(),
  status: z.enum(["done", "failed", "uncertain", "rate_limited"]),
  model: z.string().max(500),
  kind: z.string().max(50).optional(),
  error: z.string().max(1000).optional(),
  usage: z.object({ promptTokens: count.optional(), outputTokens: count.optional(), totalTokens: count.optional() }).optional(),
  pace_ms: count.max(60000),
  retry_at: count.optional(),
});
const checkpoint = z.strictObject({
  job: z.string(), index: count, attempts: z.array(attempt).min(1), result: evidenceSchema.optional(),
});
export type Attempt = z.infer<typeof attempt>;
export type Row = { task: Task; attempts: Attempt[]; result?: Evidence; file: string };

export function readRows(ws: Workspace, plan: Plan): Row[] {
  return plan.tasks.map((task, index) => {
    const name = `part-${index + 1}.json`;
    const file = ws.path(name);
    const state = ws.fileState(name);
    if (state === "absent") return { task, attempts: [], file };
    const saved = checkpoint.safeParse(state === "file" ? ws.readJson(name) : undefined);
    if (!saved.success || saved.data.job !== ws.id || saved.data.index !== index ||
        (saved.data.attempts.at(-1)!.status === "done") !== !!saved.data.result) {
      throw new InvalidInputError(`Damaged checkpoint ${name}. Restore it before resuming to avoid paying twice.`);
    }
    const { attempts, result } = saved.data;
    return { task, attempts, result, file };
  });
}

export class JobBusy extends InvalidInputError {}

// Each runner claims a unique file *before* checking for other owners. Two racing calls may both back
// off, but cannot both proceed. Ignore dead PIDs after a crash without ever unlinking another runner's lock.
export async function locked<T>(ws: Workspace, work: () => Promise<T>): Promise<T> {
  const name = `run-${process.pid}-${randomBytes(8).toString("hex")}.lock`;
  const own = ws.writeTextOnce(name, "");
  if (!own) throw new InvalidInputError("Could not lock this job.");
  try {
    for (const other of readdirSync(ws.dir)) {
      const match = /^run-(\d{1,10})-[a-f0-9]{16}\.lock$/.exec(other);
      if (!match || other === name) continue;
      try {
        process.kill(Number(match[1]), 0);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ESRCH") continue;
      }
      throw new JobBusy("This job is already running. Check status before trying again.");
    }
    return await work();
  } finally {
    rmSync(own, { force: true });
  }
}

function failure(current: Attempt, error: unknown): boolean {
  const known = error instanceof AnalyzerError;
  const kind = known ? error.kind : "unknown";
  current.kind = kind;
  current.error = known ? oneLine(error.message, 1000) : "Request interrupted. Usage is unknown.";
  if (kind === "quota" && known && error.quota?.scope !== "day") {
    current.status = "rate_limited";
    current.pace_ms = Math.min(60_000, Math.max(1000, current.pace_ms * 2));
    current.retry_at = Date.now() + Math.max(current.pace_ms, error.quota?.retryDelayMs ?? 0);
    return true;
  }
  current.status = ["timeout", "unavailable", "unknown"].includes(kind) ? "uncertain" : "failed";
  // A daily limit, an unusable key/model or a broken connection affects the entire queue.
  return ["auth", "model_not_found", "quota", "invalid_request", "timeout", "unavailable", "unknown"].includes(kind);
}

/** Sequential calls only. A 429 slows subsequent parts too. Successful responses gradually restore throughput. */
export async function runQueue(ws: Workspace, plan: Plan, rows: Row[], analyzer: VideoAnalyzer, args: Args) {
  if (!args.max_calls) throw new InvalidInputError("Set max_calls for this run, including any rate-limit retries.");
  if (analyzer.setupRequired) return { used: 0, stop: "missing_key" };
  if (plan.model !== analyzer.model) throw new InvalidInputError("The configured model changed. Restore it or review a new plan.");
  let used = 0;
  let previous: Attempt | undefined;
  for (const row of rows) {
    const last = row.attempts.at(-1);
    if (last && (!previous || last.at >= previous.at)) previous = last;
  }
  // A new run with pending videos must not silently bypass a queue-wide failure on the preceding part.
  if (!args.retry_failed && previous?.status === "failed" && ["auth", "model_not_found", "quota", "invalid_request"].includes(previous.kind ?? "")) {
    return { used: 0, stop: previous.kind };
  }
  for (const [index, row] of rows.entries()) {
    const status = row.attempts.at(-1)?.status;
    if (status === "done" || (status === "failed" && !args.retry_failed) || (status === "uncertain" && !args.retry_uncertain)) continue;
    const { video_id, start, end } = row.task;
    const clip = end === undefined ? undefined : { startSeconds: start, endSeconds: end };
    const verify = plan.mode === "verify";
    const request = evidenceRequest(parseVideoRef(video_id), clip, plan.question, verify, plan.detail, plan.response_language);
    const save = () => ws.writeJson(`part-${index + 1}.json`, { job: ws.id, index, attempts: row.attempts, result: row.result });
    for (let retry = 0; ; retry++) {
      throwIfCancelled();
      if (used >= args.max_calls) return { used, stop: "max_calls" };
      const wait = (previous?.retry_at ?? 0) - Date.now();
      if (wait > 60_000) return { used, stop: "cooldown", retry_at: previous!.retry_at };
      if (wait > 0) {
        reportProgress(`Waiting ${wait} ms after rate limiting`);
        try {
          await sleep(wait, undefined, { signal: callSignal() });
        } catch (error) {
          throwIfCancelled();
          throw error;
        }
      }
      reportProgress(`Part ${index + 1}/${rows.length}, ${video_id}, request ${used + 1}/${args.max_calls}`);
      // A server crash, cancellation or disk failure beyond this point may leave a paid request.
      // Keep that outcome uncertain until a complete receipt replaces it atomically.
      const current: Attempt = {
        status: "uncertain", at: new Date().toISOString(), model: plan.model, pace_ms: previous?.pace_ms ?? 0,
        error: "No final receipt. This request may have used quota.",
      };
      row.attempts.push(current);
      save();
      used++;
      let stop = false;
      let retryLimit = analyzer.maxRetries ?? 3;
      try {
        const response = await analyzer.analyze({ ...request, singleAttempt: true, onUsage: (usage) => { current.usage = usage; } });
        current.usage = response.usage;
        current.model = response.model;
        row.result = parseEvidence(response, clip, verify);
        current.status = "done";
        delete current.error;
        current.pace_ms = current.pace_ms <= 250 ? 0 : Math.floor(current.pace_ms * 0.75);
        if (current.pace_ms) current.retry_at = Date.now() + current.pace_ms;
      } catch (error) {
        if (error instanceof CancelledError) throw error;
        stop = failure(current, error);
        if (error instanceof AnalyzerError && error.quota?.tooLarge) retryLimit = Math.min(retryLimit, 1);
      }
      current.at = new Date().toISOString();
      save();
      previous = current;
      if (current.status === "rate_limited" && retry < retryLimit && used < args.max_calls) continue;
      if (stop) return { used, stop: current.kind, retry_at: current.retry_at };
      break;
    }
  }
  return { used, stop: "no_eligible_parts" };
}
