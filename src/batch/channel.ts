import { z } from "zod";
import { InvalidInputError } from "../errors.js";
import { callSignal, CancelledError, reportProgress, throwIfCancelled } from "../runtime/call.js";
import { isBotCheckOrLimit } from "../sources/access.js";
import { oneLine } from "../text.js";
import { run, ToolError, ToolSetup } from "../tools/index.js";
import { parseVideoRef } from "../youtube.js";

const setup = new ToolSetup();
const day = z.iso.date();
const fields = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
  availability: z.literal("public"),
  live_status: z.enum(["not_live", "was_live"]).nullish(),
  upload_date: z.string().nullish(),
  title: z.string().catch(""),
  duration: z.number().positive().max(7 * 86400).nullish(),
  chapters: z.array(z.object({ start_time: z.number() }).catch({ start_time: -1 })).catch([]),
});

function channelUrl(channel: string): string {
  const invalid = new InvalidInputError("Use a YouTube @handle or a YouTube channel URL.");
  const text = channel.trim();
  let path: string;
  try {
    const url = new URL(text.startsWith("@") ? `https://www.youtube.com/${text}` : text);
    if (!/^https?:$/.test(url.protocol) || !/^(www\.|m\.)?youtube\.com$/.test(url.host) || url.username || url.password) throw invalid;
    path = decodeURIComponent(url.pathname).replace(/\/$/, "").replace(/\/(videos|shorts)$/, "");
  } catch {
    throw invalid;
  }
  if (!/^\/(?:channel\/UC[\w-]{22}|(?:@|c\/|user\/)[\p{L}\p{M}\p{N}_.·-]{1,100})$/u.test(path)) throw invalid;
  return new URL(path, "https://www.youtube.com").href;
}

/** Full extraction: flat playlist dates can be missing or approximate. Read only the fields we use. */
async function metadata(url: string, limit?: number) {
  throwIfCancelled();
  const signal = callSignal();
  const tool = await setup.locate("yt-dlp", signal);
  const args = [
    "--ignore-config", "--no-plugin-dirs", "--no-remote-components", "--use-extractors", "youtube:tab,youtube",
    "--simulate", "--skip-download", "--no-progress", "--sleep-requests", "1",
    "--retries", "0", "--extractor-retries", "0", "--abort-on-error",
    "--print", "%(.{id,upload_date,title,duration,availability,live_status,chapters})j",
    ...(limit ? ["--lazy-playlist", "--playlist-items", `1:${limit}`] : ["--no-playlist"]),
    "--", url,
  ];
  try {
    return await run(tool.path, args, {
      signal, timeoutMs: limit ? 60 * 60_000 : 120_000, maxOutputBytes: 16 * 1024 * 1024,
      env: { PYTHONIOENCODING: "utf-8", NO_COLOR: "1" },
    });
  } catch (error) {
    if (error instanceof ToolError && error.code === "aborted") throw new CancelledError("YouTube metadata lookup");
    if (limit && error instanceof ToolError && error.code === "timeout" && error.output) {
      return { ...error.output, code: null, truncated: true, heldOpen: false };
    }
    throw error;
  }
}

function parseRow(line: string) {
  let data: unknown;
  try {
    data = JSON.parse(line);
  } catch {
    return;
  }
  const parsed = fields.safeParse(data);
  if (!parsed.success) return;
  const { id, title, upload_date, duration, chapters } = parsed.data;
  const seconds = duration ? Math.ceil(duration) : undefined;
  const marks = chapters.map((c) => Math.floor(c.start_time)).filter((s) => seconds && s >= 0 && s < seconds);
  return {
    id, title: oneLine(title), date: upload_date?.replace(/^(\d{4})(\d\d)(\d\d)$/, "$1-$2-$3"),
    duration_seconds: seconds, chapters: [...new Set(marks)].sort((a, b) => a - b).slice(0, 5000),
  };
}

export async function videoInfo(url: string): Promise<{ duration_seconds: number; chapters: number[] }> {
  const video = parseVideoRef(url);
  const result = await metadata(video.url);
  const row = parseRow(result.stdout);
  if (isBotCheckOrLimit(result.stderr)) throw new InvalidInputError("YouTube requested a check or limited access. Stop and try later.");
  if (result.code !== 0 || result.truncated || result.heldOpen || row?.id !== video.videoId || !row.duration_seconds) {
    throw new InvalidInputError(`Cannot read public metadata for ${video.videoId}. Supply duration_seconds manually.`);
  }
  return { duration_seconds: row.duration_seconds, chapters: row.chapters };
}

interface ChannelVideo {
  url: string;
  date: string;
  format: "video" | "short";
  title: string;
  duration_seconds?: number;
  chapters?: number[];
}

export async function listChannel(input: { channel: string; from: string; to: string; limit: number }) {
  const { from, to, limit } = input;
  const url = channelUrl(input.channel);
  if (!day.safeParse(from).success || !day.safeParse(to).success || from > to) {
    throw new InvalidInputError("Use valid upload dates, from through to (YYYY-MM-DD, inclusive UTC).");
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) throw new InvalidInputError("Use a limit of 1–500.");
  const videos = new Map<string, ChannelVideo>();
  const warnings: string[] = [];
  let skipped = 0;
  let completed = 0;
  for (const tab of ["videos", "shorts"] as const) {
    reportProgress(`Reading up to ${limit} public entries from /${tab}`);
    const result = await metadata(`${url}/${tab}`, limit);
    throwIfCancelled();
    const lines = result.stdout.split(/\r?\n/).filter(Boolean);
    for (const line of lines.slice(0, limit)) {
      const row = parseRow(line);
      if (!row?.date || !day.safeParse(row.date).success) {
        skipped++;
        continue;
      }
      if (row.date < from || row.date > to) continue;
      videos.set(row.id, {
        url: parseVideoRef(row.id).url, title: row.title, date: row.date, format: tab === "shorts" ? "short" : "video",
        ...(row.duration_seconds && { duration_seconds: row.duration_seconds }),
        ...(row.chapters.length && { chapters: row.chapters }),
      });
    }
    if (lines.length >= limit) warnings.push(`/${tab} reached the scan limit (${limit}). Older uploads may be missing.`);
    if (isBotCheckOrLimit(result.stderr)) {
      warnings.push("YouTube requested a check or limited access. Listing stopped. Try later.");
      break;
    }
    if (result.code !== 0 || result.truncated || result.heldOpen) {
      warnings.push(`/${tab} is missing or incomplete. yt-dlp stopped or could not read this tab.`);
    } else completed++;
  }
  if (skipped) warnings.push(`Skipped ${skipped} entries without valid public metadata or upload dates.`);
  if (!completed && !videos.size) throw new InvalidInputError(warnings.join(" "));
  const matches = [...videos.values()].sort((a, b) => b.date.localeCompare(a.date));
  if (matches.length > limit) warnings.push(`Returning the newest ${limit} of ${matches.length} matching videos.`);
  return { videos: matches.slice(0, limit), warnings };
}
