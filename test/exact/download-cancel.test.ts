// A cancelled tool call stops its link download: before, only the time limit could, so the download ran on for up to
// 30 s after the cancel and still wrote the file.
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { downloadFile, type FetchLike } from "../../src/exact/http.js";
import { CancelledError, withCall } from "../../src/runtime/call.js";

describe("exact link download and cancel", () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "framelens-cancel-"));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const publicLookup = async () => ["93.184.216.34"];

  /** A server that accepts the request and never answers: it ends only when the request's signal fires. */
  const stalled: FetchLike = (_url, init) =>
    new Promise((_resolve, reject) => {
      const signal = init!.signal!;
      signal.addEventListener("abort", () => reject(signal.reason ?? new Error("aborted")), { once: true });
    });

  it("the call's cancel signal ends the download with a CancelledError, and no file is written", async () => {
    const controller = new AbortController();
    const out = join(dir, "cancelled");
    const started = Date.now();
    const pending = withCall({ signal: controller.signal }, () => downloadFile("https://example.com/a.json", out, stalled, publicLookup, 30_000));
    setTimeout(() => controller.abort(), 50);
    await expect(pending).rejects.toBeInstanceOf(CancelledError);
    expect(Date.now() - started).toBeLessThan(5000);
    expect(existsSync(out) ? readdirSync(out) : []).toEqual([]);
  });

  it("without a cancel, the time limit still answers with its own message", async () => {
    const out = join(dir, "slow");
    await expect(downloadFile("https://example.com/a.json", out, stalled, publicLookup, 100)).rejects.toThrow(/did not finish in/);
  });
});
