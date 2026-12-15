import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listChannel, videoInfo } from "../../src/batch/channel.js";
import { CancelledError, withCall } from "../../src/runtime/call.js";
import { run, ToolError, ToolSetup } from "../../src/tools/index.js";

vi.mock("../../src/tools/run.js", () => ({ run: vi.fn() }));

const execute = vi.mocked(run);
const input = { channel: "@sample", from: "2024-02-29", to: "2024-03-01", limit: 30 };
const item = { id: "ABCDEFGHIJK", availability: "public", upload_date: "20240229", duration: 61, title: "Interview\n\u202e Part One" };
const short = { ...item, id: "12345678901", upload_date: "20240301", title: "Short" };
const result = (...rows: unknown[]) => ({
  stdout: rows.map((row) => JSON.stringify(row)).join("\n"), stderr: "", code: 0, truncated: false, durationMs: 1,
});

beforeEach(() => {
  execute.mockReset();
  vi.spyOn(ToolSetup.prototype, "locate").mockResolvedValue({ name: "yt-dlp", path: "fake", source: "path" });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("YouTube channel research", () => {
  it("uses both public tabs, inclusive upload dates, canonical links and video IDs as keys", async () => {
    execute.mockResolvedValueOnce(result(
      { ...item, chapters: [{ start_time: 0 }, { start_time: 23 }] }, short,
      { ...item, id: "11111111111", upload_date: "20240228" },
      { ...item, id: "22222222222", upload_date: "20240302" },
    )).mockResolvedValueOnce(result(short));
    expect(await listChannel({ ...input, channel: "https://m.youtube.com/@sample/shorts/?si=private" })).toEqual({
      videos: [
        { url: "https://www.youtube.com/watch?v=12345678901", format: "short", date: input.to, title: "Short", duration_seconds: 61 },
        { url: "https://www.youtube.com/watch?v=ABCDEFGHIJK", format: "video", date: input.from, title: "Interview Part One", duration_seconds: 61, chapters: [0, 23] },
      ],
      warnings: [],
    });
    expect(execute.mock.calls.map(([, args]) => args.at(-1))).toEqual([
      "https://www.youtube.com/@sample/videos", "https://www.youtube.com/@sample/shorts",
    ]);
    for (const [, args] of execute.mock.calls) {
      expect(args).toEqual(expect.arrayContaining(["--ignore-config", "--no-plugin-dirs", "--simulate", "--skip-download", "--abort-on-error", "--playlist-items", "1:30"]));
      expect(args.join(" ")).not.toMatch(/--flat-playlist|--cookies|private/);
    }
  });

  it("rejects foreign sites, user info, arbitrary paths, bad dates and bad limits before any setup", async () => {
    for (const channel of ["@x%2Fwatch", "https://youtube.com.evil/@x", "https://u@youtube.com/@x", "https://youtube.com/watch?v=ABCDEFGHIJK", "file:///etc/hosts"]) {
      await expect(listChannel({ ...input, channel })).rejects.toThrow(/channel URL/);
    }
    for (const change of [{ from: "2023-02-29" }, { to: "2024-02-28" }, { limit: 0 }, { limit: 501 }, { limit: 1.5 }]) {
      await expect(listChannel({ ...input, ...change })).rejects.toThrow();
    }
    expect(ToolSetup.prototype.locate).not.toHaveBeenCalled();
  });

  it("warns about the per-tab scan cap and the overall result cap", async () => {
    execute.mockResolvedValueOnce(result(item)).mockResolvedValueOnce(result(short));
    const { videos, warnings } = await listChannel({ ...input, limit: 1 });
    expect(videos.map((v) => v.format)).toEqual(["short"]);
    expect(warnings.join(" ")).toMatch(/videos reached.*shorts reached.*newest 1 of 2/);
  });

  it("keeps usable entries and reports invalid or unavailable entries and missing tabs", async () => {
    execute.mockResolvedValueOnce(result(
      { ...item, upload_date: undefined }, { ...item, upload_date: "20240230" },
      { ...item, availability: "private" }, { ...item, live_status: "is_upcoming" },
      { ...item, id: "https://evil.example/" }, { ...item, duration: null },
    )).mockResolvedValueOnce({ ...result(), code: 1, stderr: "private stderr text" });
    const { videos, warnings } = await listChannel(input);
    expect(videos).toHaveLength(1);
    expect(videos[0]).not.toHaveProperty("duration_seconds");
    expect(warnings.join(" ")).toMatch(/shorts.*incomplete.*Skipped 5/);
    expect(warnings.join(" ")).not.toContain("private stderr text");
  });

  it("keeps complete rows on timeout and still checks the other tab", async () => {
    execute.mockRejectedValueOnce(new ToolError("timeout", "timed out", {
      stdout: result(item).stdout + "\n{", stderr: "",
    })).mockResolvedValueOnce(result(short));
    const { videos, warnings } = await listChannel({ ...input, channel: "https://youtube.com/channel/UCabcdefghijklmnopqrstuv" });
    expect(videos.map((v) => v.format)).toEqual(["short", "video"]);
    expect(warnings.join(" ")).toMatch(/videos.*incomplete.*Skipped 1/);
  });

  it("stops on a block even with partial results", async () => {
    execute.mockResolvedValueOnce({ ...result(item), code: 1, stderr: "HTTP Error 429: Too many requests" });
    const { videos, warnings } = await listChannel(input);
    expect(videos).toHaveLength(1);
    expect(warnings.join(" ")).toContain("Listing stopped");
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("fails visibly on an empty bot-check response, without fallback", async () => {
    execute.mockResolvedValueOnce({ ...result(), code: 1, stderr: "Please sign in to confirm you're not a bot" });
    await expect(listChannel(input)).rejects.toThrow(/Listing stopped/);
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("propagates cancellation to the child process and skips subsequent tabs", async () => {
    const controller = new AbortController();
    execute.mockImplementationOnce(async (_path, _args, opts) => {
      expect(opts?.signal).toBe(controller.signal);
      controller.abort();
      throw new ToolError("aborted", "stopped");
    });
    await expect(withCall({ signal: controller.signal }, () => listChannel(input))).rejects.toBeInstanceOf(CancelledError);
    expect(execute).toHaveBeenCalledTimes(1);
  });
});

describe("video metadata", () => {
  it("probes only one canonical URL and keeps sorted whole chapter starts inside its duration", async () => {
    execute.mockResolvedValueOnce(result({
      ...item, duration: 100.3, chapters: [55.5, 0, 11, 55, -3, 104, "fake"].map((start_time) => ({ start_time })),
    }));
    expect(await videoInfo(`https://youtu.be/${item.id}?list=other`)).toEqual({ duration_seconds: 101, chapters: [0, 11, 55] });
    const args = execute.mock.calls[0]![1];
    expect(args).toContain("--no-playlist");
    expect(args.at(-1)).toBe("https://www.youtube.com/watch?v=ABCDEFGHIJK");
  });

  it("rejects mismatched IDs, missing duration and incomplete output", async () => {
    for (const data of [result(short), result({ ...item, duration: null }), { ...result(item), truncated: true }]) {
      execute.mockResolvedValueOnce(data);
      await expect(videoInfo(item.id)).rejects.toThrow(/duration_seconds/);
    }
  });
});
