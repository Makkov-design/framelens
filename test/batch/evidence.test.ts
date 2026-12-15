import { describe, expect, it, vi } from "vitest";
import type { AnalyzeResult } from "../../src/analyzer.js";
import { evidenceRequest, evidenceSchema, parseEvidence } from "../../src/batch/evidence.js";
import { CachedAnalyzer } from "../../src/cache.js";
import { AnalyzerError, InvalidInputError } from "../../src/errors.js";
import { parseVideoRef } from "../../src/youtube.js";

const video = parseVideoRef("dQw4w9WgXcQ");
const clip = { startSeconds: 100, endSeconds: 130 };
const spoken = { offset_seconds: 12, source: "speech", text: "Sales to date", value: "112", unit: "copies", period: "to date" };

function result(findings: unknown[], answer = "The figures differ."): AnalyzeResult {
  return { text: JSON.stringify({ answer, findings }), model: "test", truncated: false, usage: {} };
}

describe("batch evidence", () => {
  it("uses a separate prompt for an independent recheck and restricts it to the supplied passage", () => {
    const request = evidenceRequest(video, clip, "What sales figures are given?", true, "low", "Russian");
    expect(request).toMatchObject({
      video, clip, detail: "low",
      responseJsonSchema: {
        properties: { findings: { items: { properties: {
          offset_seconds: { minimum: 0, maximum: 29 },
          source: { enum: ["speech", "on_screen"] },
        } } } },
      },
    });
    expect(request.prompt).toContain("Recheck the passage independently");
    expect(request.prompt).toContain("What sales figures are given?");
    expect(request.prompt).toContain("in Russian");
    expect(() => evidenceRequest(video, undefined, "Figures?", true, "low")).toThrow(InvalidInputError);
  });

  it("keeps conflicting numbers separate and converts offsets into full-video seconds once", () => {
    const slide = { offset_seconds: 0, source: "on_screen", text: "Headline", value: "110", quote: "110 copies" };
    const parsed = parseEvidence(result([spoken, slide]), clip, true);
    expect(parsed).toEqual({
      answer: "The figures differ.",
      evidence: "inferred",
      findings: [
        { seconds: 100, source: "on_screen", text: "Headline", value: "110", quote: "110 copies", evidence: "inferred" },
        { seconds: 112, source: "speech", text: "Sales to date", value: "112", unit: "copies", period: "to date", evidence: "inferred" },
      ],
    });
    expect(evidenceSchema.parse(parsed)).toEqual(parsed);
    expect(evidenceSchema.safeParse({ ...parsed, evidence: "measured" }).success).toBe(false);
    expect(evidenceSchema.safeParse({ ...parsed, findings: [{ ...parsed.findings[0], url: "untrusted" }] }).success).toBe(false);
  });

  it("permits an unresolved check and labels interpretation only in an ordinary analysis", () => {
    expect(parseEvidence(result([], "Not stated."), clip, true)).toMatchObject({ answer: "Not stated.", findings: [] });
    const inferred = result([{ source: "inference", text: "Probably\nrelated.", offset_seconds: 12 }]);
    expect(parseEvidence(inferred, undefined).findings[0]).toMatchObject({ text: "Probably related.", seconds: 12 });
    expect(() => parseEvidence(inferred, clip, true)).toThrow(/inference/);
  });

  it.each([
    { ...result([]), truncated: true },
    { ...result([]), text: "broken JSON" },
    result([], " \u202e "),
    result([{ ...spoken, offset_seconds: -1 }]),
    result([{ ...spoken, offset_seconds: 30 }]),
    result([{ ...spoken, offset_seconds: 12.5 }]),
    result([{ ...spoken, offset_seconds: Number.MAX_SAFE_INTEGER }]),
    result([{ ...spoken, source: "headline" }]),
    result([{ ...spoken, value: 112 }]),
    result(Array(31).fill(spoken)),
  ])("rejects unusable answers (%#)", (response) => {
    expect(() => parseEvidence(response, clip)).toThrow(AnalyzerError);
  });

  it("rejects inference before caching a recheck, and never reuses the main answer as verification", async () => {
    const analyze = vi.fn(async () => result([{ ...spoken, source: "inference" }]));
    const cached = new CachedAnalyzer({ model: "test", analyze, listModels: async () => [] }, { ttlMs: 60_000 });
    await cached.analyze(evidenceRequest(video, clip, "How many?", false, "default"));
    const recheck = evidenceRequest(video, clip, "How many?", true, "default");
    await expect(cached.analyze(recheck)).rejects.toThrow(/inference/);
    analyze.mockResolvedValueOnce(result([spoken]));
    await expect(cached.analyze(recheck)).resolves.toEqual(result([spoken]));
    expect(analyze).toHaveBeenCalledTimes(3);
  });
});
