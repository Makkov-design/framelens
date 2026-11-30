// Regressions from an independent re-test of 2.3.0 on clips with known answers (the same clips had shown these on
// 2.1.0). Each failed before its fix.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mergeOnsets } from "../src/audio/analyze.js";
import { Engine, localFileResolver, MAX_AUDIO_SECONDS, MAX_STYLE_SECONDS } from "../src/engine.js";
import { silentLogger } from "../src/logger.js";
import type { MotionSpec } from "../src/style/spec.js";
import type { TrackedMove } from "../src/track/run.js";
import { Workspace } from "../src/workspace/workspace.js";
import { mediaTools, tempDir } from "./media/fixtures.js";

const tools = mediaTools();
const ffmpeg = (args: string[]) => execFileSync("ffmpeg", ["-hide_banner", "-v", "error", "-y", ...args], { windowsHide: true, timeout: 120_000 });

describe("workspace files", () => {
  let dir: string;
  beforeAll(() => {
    dir = tempDir();
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("a result file cut short counts as missing, and the next write replaces it whole", () => {
    const ws = new Workspace(dir, "file-cutshort");
    ws.ensure();
    writeFileSync(ws.path("probe.json"), '{"duration": 6, "wid');
    expect(ws.readJson("probe.json")).toBeUndefined();
    ws.writeJson("probe.json", { duration: 6 });
    expect(ws.readJson("probe.json")).toEqual({ duration: 6 });
    // Written beside the file and moved into place: nothing half-written is left behind.
    expect(readdirSync(ws.dir).filter((name) => name.endsWith(".part"))).toEqual([]);
  });
});

describe("onsets", () => {
  it("two flux peaks of one hit are one onset, the stronger", () => {
    const merged = mergeOnsets([
      { t: 0.511, strength: 0.76 },
      { t: 0.509, strength: 0.25 },
      { t: 1.021, strength: 0.2 },
      { t: 1.02, strength: 0.84 },
      { t: 1.507, strength: 0.9 },
    ]);
    expect(merged).toEqual([
      { t: 0.511, strength: 0.76 },
      { t: 1.02, strength: 0.84 },
      { t: 1.507, strength: 0.9 },
    ]);
  });
});

describe.skipIf(!tools)("re-test of 2.3.0 on clips with known answers", () => {
  let dir: string;
  let engine: Engine;
  let clicks: string;
  let twoMoves: string;

  beforeAll(() => {
    dir = tempDir();
    engine = new Engine({ tools: tools!, resolve: localFileResolver, root: join(dir, ".framelens"), logger: silentLogger });
    // Three flat shots (cuts at 2 s and 4 s), a white square sliding in the first, a click every half second.
    clicks = join(dir, "clicks.mp4");
    ffmpeg([
      "-f", "lavfi", "-i", "color=c=0xC0392B:s=640x360:r=30:d=2", "-f", "lavfi", "-i", "color=c=0x1F4E9E:s=640x360:r=30:d=2",
      "-f", "lavfi", "-i", "color=c=0x1E8449:s=640x360:r=30:d=2", "-f", "lavfi", "-i", "color=c=white:s=80x80:r=30:d=6",
      "-f", "lavfi", "-i", "sine=frequency=880:duration=6",
      "-filter_complex",
      "[0][1][2]concat=n=3:v=1:a=0[bg];[bg][3]overlay=x='50+400*clip((t-0.5)/0.8\\,0\\,1)':y=140[v];[4]volume='if(lt(mod(t\\,0.5)\\,0.05)\\,1\\,0)':eval=frame[a]",
      "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "14", "-c:a", "aac", clicks,
    ]);
    // Two shots, one move in each.
    twoMoves = join(dir, "two-moves.mp4");
    ffmpeg([
      "-f", "lavfi", "-i", "color=c=0x202838:s=640x360:r=30:d=3", "-f", "lavfi", "-i", "color=c=0x783020:s=640x360:r=30:d=3",
      "-f", "lavfi", "-i", "color=c=white:s=70x70:r=30:d=6",
      "-filter_complex", "[0][1]concat=n=2:v=1:a=0[bg];[bg][2]overlay=x='if(lt(t\\,3)\\,50+350*clip((t-0.5)/0.8\\,0\\,1)\\,450-300*clip((t-3.5)/1\\,0\\,1))':y=145[v]",
      "-map", "[v]", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "14", "-an", twoMoves,
    ]);
  }, 120_000);
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const specOf = (ws: Workspace) => ws.readJson<MotionSpec>("motion-spec.json")!;

  it("a second style pass, and compare, keep the beats and the audio block that audio added", async () => {
    const first = await engine.style(clicks, { version: "test" });
    const ws = first.source.ws;
    const { analysis } = await engine.audio(clicks);
    expect(analysis.beats.length).toBeGreaterThanOrEqual(10);
    // One onset per click, not two a couple of milliseconds apart.
    expect(analysis.onsets.length).toBeLessThanOrEqual(13);
    for (let i = 1; i < analysis.onsets.length; i++) expect(analysis.onsets[i]!.t - analysis.onsets[i - 1]!.t).toBeGreaterThan(0.2);
    const before = specOf(ws);
    expect(before.anchors.beats.length).toBe(analysis.beats.length);
    // What an agent fills in by hand is kept too.
    before.typography = [{ role: "title", family_guess: "Inter", evidence: "inferred" }];
    ws.writeJson("motion-spec.json", before);

    await engine.style(clicks, { version: "test" });
    const again = specOf(ws);
    expect(again.anchors.beats).toEqual(before.anchors.beats);
    expect(again.audio.tempo_bpm).toBe(before.audio.tempo_bpm);
    expect(again.audio.hits?.length).toBe(before.audio.hits?.length);
    expect(again.typography).toEqual(before.typography);

    // A pass over another range finds other cuts (none before 1.8 s): the beats and the tempo stay, but the share of
    // cuts on a beat was derived from the earlier cuts and goes, with its label.
    expect(before.audio.cut_on_beat_ratio).toBe(1);
    await engine.style(clicks, { start: 0, end: 1.8, version: "test" });
    const part = specOf(ws);
    expect(part.anchors.cuts).toEqual([]);
    expect(part.anchors.beats).toEqual(before.anchors.beats);
    expect(part.audio.tempo_bpm).toBe(before.audio.tempo_bpm);
    expect(part.audio.cut_on_beat_ratio).toBeUndefined();
    expect(part.audio.evidence?.cut_on_beat_ratio).toBeUndefined();
    expect(part.audio.evidence?.tempo_bpm).toBe("derived");

    const compared = await engine.compare(clicks, clicks, "test");
    expect(specOf(ws).anchors.beats).toEqual(before.anchors.beats);
    // The same file on both sides: every pair on the sheet shows the same moment.
    const cells = compared.sheet?.cells ?? [];
    expect(cells.length).toBeGreaterThan(0);
    for (let i = 0; i + 1 < cells.length; i += 2) expect(cells[i + 1]!.t, `pair ${i / 2}`).toBe(cells[i]!.t);
  }, 180_000);

  it("two track calls at once keep both tracks, each with its own id", async () => {
    await engine.style(twoMoves, { version: "test" });
    const [a, b] = await Promise.all([engine.track(twoMoves, { move: 1 }), engine.track(twoMoves, { move: 2 })]);
    expect(new Set([a.track.id, b.track.id]).size).toBe(2);
    const ws = a.source.ws;
    const stored = ws.readJson<TrackedMove[]>("tracks.json")!;
    expect(stored.map((t) => t.move).sort()).toEqual([1, 2]);
    expect(existsSync(ws.path(`track-${a.track.id}.svg`))).toBe(true);
    expect(existsSync(ws.path(`track-${b.track.id}.svg`))).toBe(true);
    expect(specOf(ws).tracks?.length).toBe(2);
    // The linear move is 24 frames, the second 30: neither stretched.
    const byMove = new Map(stored.map((t) => [t.move, t]));
    expect(Math.abs(byMove.get(1)!.frames - 24)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(byMove.get(2)!.frames - 30)).toBeLessThanOrEqual(1.5);
  }, 180_000);

  it("words with a percent sign or a backslash under a frame do not break the contact sheet", async () => {
    const { source } = await engine.transcript(clicks);
    source.ws.writeJson("transcript.json", {
      language: "en",
      source: "captions",
      words: [],
      segments: [
        { start: 0.5, end: 3, text: "Today everything is 50% off \\ sale %{pts}" },
        { start: 3, end: 5.5, text: "plain words" },
      ],
    });
    const result = await engine.frames(clicks, { at: [1, 4] });
    expect(result.sheets).toHaveLength(1);
    expect(existsSync(result.sheets[0]!.file)).toBe(true);
    expect(result.sheets[0]!.cells[0]!.label).toContain("50% off");
  }, 60_000);

  it("the style and audio caps hold when an end is given", async () => {
    const long = join(dir, "long.mp4");
    ffmpeg([
      "-f", "lavfi", "-i", `testsrc=s=64x36:r=2:d=${MAX_STYLE_SECONDS + 20}`, "-f", "lavfi", "-i", `sine=frequency=440:sample_rate=8000:duration=${MAX_AUDIO_SECONDS + 20}`,
      "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "16k", long,
    ]);
    const styled = await engine.style(long, { start: 0, end: MAX_STYLE_SECONDS + 15, version: "test" });
    expect(styled.spec.range.end - styled.spec.range.start).toBeLessThanOrEqual(MAX_STYLE_SECONDS);
    expect(styled.notes.join(" ")).toContain(`at most ${MAX_STYLE_SECONDS} s at a time`);
    const heard = await engine.audio(long, { start: 5, end: MAX_AUDIO_SECONDS + 15 });
    expect(heard.analysis.range).toEqual({ start: 5, end: 5 + MAX_AUDIO_SECONDS });
  }, 240_000);
});
