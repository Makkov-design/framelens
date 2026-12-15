import { createHash } from "node:crypto";
import { z } from "zod";
import { InvalidInputError } from "../errors.js";
import { reportProgress, throwIfCancelled } from "../runtime/call.js";
import { Workspace } from "../workspace/workspace.js";
import { parseClip, parseVideoRef } from "../youtube.js";
import { videoInfo } from "./channel.js";

const duration = z.int().positive().max(7 * 86400);
const chapters = z.array(z.int().nonnegative().max(7 * 86400)).max(5000);
const url = z.string().trim().min(1).max(2000);
const time = z.union([z.int().nonnegative(), z.string().min(1).max(20)]);
const question = z.string().trim().min(1).max(4000);
const detail = z.enum(["default", "low"]);
const language = z.string().trim().min(2).max(40);
const expected = z.string().trim().min(1).max(100);
const id = z.string().regex(/^[a-f0-9]{32}$/);
const entry = z.strictObject({ youtube_url: url, duration_seconds: duration.optional(), chapters: chapters.optional() });

export const input = {
  action: z.enum(["channel", "plan", "verify", "run", "status"]),
  channel: z.string().trim().min(1).max(500).optional().describe("channel: YouTube @handle or channel URL."),
  from: z.string().length(10).optional().describe("channel: first upload date (YYYY-MM-DD, UTC)."),
  to: z.string().length(10).optional().describe("channel: last upload date, inclusive."),
  limit: z.int().min(1).max(500).optional().describe("channel: scan at most this many per tab and return up to this many overall (100)."),
  channel_id: id.optional().describe("plan: use one saved channel list instead of urls."),
  urls: z.array(z.union([url, entry])).min(1).max(500).optional().describe("plan: links or IDs. Supply duration_seconds and chapter start seconds to split long videos."),
  probe_metadata: z.boolean().optional().describe("plan: explicitly query public YouTube metadata via yt-dlp for duration and chapters."),
  chunk_seconds: z.int().min(60).max(1800).optional().describe("plan: maximum part length for known durations (1200)."),
  youtube_url: url.optional().describe("verify: YouTube link or ID."),
  start: time.optional().describe("verify: clip start (seconds, M:SS or H:MM:SS)."),
  end: time.optional().describe("verify: clip end, 1–300 seconds after start."),
  expected_value: expected.optional().describe("verify: optional figure to compare as text locally. Never sent to Gemini."),
  question: question.optional().describe("plan or verify: one question. When checking a number, omit the expected answer."),
  detail: detail.optional(),
  response_language: language.optional(),
  job_id: id.optional().describe("run or status: job_id from plan or verify."),
  max_calls: z.int().min(1).max(1000).optional().describe("run: required cap on Gemini requests in this invocation, including retries."),
  retry_failed: z.boolean().optional().describe("run: also retry errors other than uncertain outcomes. May spend quota again."),
  retry_uncertain: z.boolean().optional().describe("run: explicitly accept possible duplicate charges after interrupted requests."),
};

export type Args = z.infer<z.ZodObject<typeof input>>;

const allowed = {
  channel: ["channel", "from", "to", "limit"],
  plan: ["urls", "channel_id", "probe_metadata", "chunk_seconds", "question", "detail", "response_language"],
  verify: ["youtube_url", "start", "end", "question", "detail", "response_language", "expected_value"],
  run: ["job_id", "max_calls", "retry_failed", "retry_uncertain"],
  status: ["job_id"],
};

export function checkAction(args: Args): void {
  for (const key of Object.keys(args)) {
    if (key !== "action" && !allowed[args.action].includes(key)) {
      throw new InvalidInputError(`${key} is not valid for ${args.action}.`);
    }
  }
}

const task = z.strictObject({
  video_id: z.string().regex(/^[a-zA-Z0-9_-]{11}$/),
  start: z.int().nonnegative().max(7 * 86400),
  end: duration.optional(),
  boundary: z.enum(["time", "chapter", "end", "unknown", "verification"]),
});
export type Task = z.infer<typeof task>;

const planSchema = z.strictObject({
  version: z.literal(1),
  model: z.string().min(1).max(500),
  mode: z.enum(["plan", "verify"]),
  question,
  detail,
  response_language: language.optional(),
  expected_value: expected.optional(),
  tasks: z.array(task).min(1).max(5000),
});
export type Plan = z.infer<typeof planSchema>;

export function digest(data: unknown): string {
  return createHash("sha256").update(JSON.stringify(data)).digest("hex").slice(0, 32);
}

export function readPlan(ws: Workspace): Plan {
  const saved = planSchema.safeParse(ws.readJson("plan.json"));
  if (!saved.success || ws.id !== `batch-${digest(saved.data)}`) {
    throw new InvalidInputError("Missing or changed plan. Check job_id and the workspace before spending quota.");
  }
  return saved.data;
}

/** Prefer the last chapter in the second half of a window. A dense set of chapters cannot cause hundreds of tiny calls. */
export function chunks(video_id: string, seconds: number, marks: number[], size: number): Task[] {
  const sorted = [...marks].sort((a, b) => b - a);
  const parts: Task[] = [];
  let start = 0;
  while (start + size < seconds) {
    const chapter = sorted.find((at) => at >= start + size / 2 && at <= start + size);
    const end = chapter ?? start + size;
    parts.push({ video_id, start, end, boundary: chapter ? "chapter" : "time" });
    start = end;
  }
  parts.push({ video_id, start, end: seconds, boundary: "end" });
  return parts;
}

function readChannel(root: string, channelId: string): z.infer<typeof entry>[] {
  const ws = new Workspace(root, `channel-${channelId}`);
  const data = ws.readJson("channel.json");
  const parsed = z.object({
    videos: z.array(z.object({ url, duration_seconds: duration.optional(), chapters: chapters.optional() })).max(500),
  }).safeParse(data);
  if (!parsed.success || digest(data) !== channelId) throw new InvalidInputError("Missing or modified channel list. Check channel_id.");
  if (!parsed.data.videos.length) throw new InvalidInputError("No matching videos in this channel list.");
  return parsed.data.videos.map(({ url, ...rest }) => ({ youtube_url: url, ...rest }));
}

export async function makePlan(root: string, args: Args, model: string): Promise<Plan> {
  if (!args.question) throw new InvalidInputError("Supply a question for the review.");
  const tasks: Task[] = [];
  if (args.action === "verify") {
    if (!args.youtube_url || args.start === undefined || args.end === undefined) {
      throw new InvalidInputError("verify needs youtube_url, start and end.");
    }
    const clip = parseClip(args.start, args.end)!;
    const start = clip.startSeconds!;
    const end = clip.endSeconds!;
    if (end > 7 * 86400 || end - start > 300) throw new InvalidInputError("Verify a clip of 1–300 seconds within the first seven days.");
    tasks.push({ video_id: parseVideoRef(args.youtube_url).videoId, start, end, boundary: "verification" });
  } else {
    if (!!args.urls === !!args.channel_id) throw new InvalidInputError("Pass either urls or channel_id.");
    const entries = args.urls ?? readChannel(root, args.channel_id!);
    const videos = new Map<string, z.infer<typeof entry>>();
    for (const item of entries) {
      const row = typeof item === "string" ? { youtube_url: item } : item;
      const video = parseVideoRef(row.youtube_url);
      const old = videos.get(video.videoId);
      if (old?.duration_seconds && row.duration_seconds && old.duration_seconds !== row.duration_seconds) {
        throw new InvalidInputError(`Conflicting durations for ${video.videoId}.`);
      }
      videos.set(video.videoId, { ...old, ...row, youtube_url: video.url });
    }
    for (const [video_id, row] of videos) {
      throwIfCancelled();
      if (args.probe_metadata) {
        reportProgress(`Reading public metadata for ${video_id}`);
        const meta = await videoInfo(row.youtube_url);
        row.duration_seconds ??= meta.duration_seconds;
        row.chapters ??= meta.chapters;
      }
      if (!row.duration_seconds) {
        if (row.chapters?.length || args.chunk_seconds) throw new InvalidInputError(`Splitting ${video_id} needs duration_seconds or probe_metadata.`);
        tasks.push({ video_id, start: 0, boundary: "unknown" });
      } else {
        if (row.chapters?.some((at) => at >= row.duration_seconds!)) throw new InvalidInputError(`Chapter outside ${video_id}.`);
        tasks.push(...chunks(video_id, row.duration_seconds, row.chapters ?? [], args.chunk_seconds ?? 1200));
      }
      if (tasks.length > 5000) throw new InvalidInputError("More than 5000 parts. Use a smaller list or longer chunks.");
    }
  }
  return planSchema.parse({
    version: 1, model, mode: args.action, question: args.question, detail: args.detail ?? "default",
    response_language: args.response_language, expected_value: args.expected_value, tasks,
  });
}
