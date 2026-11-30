// Work limits and plain-word errors of the exact readers, from an independent re-test of 2.3.0: a 0.5 MB Lottie whose
// precomps multiply 500 text states 8,000 times kept the server busy for 16 s and ended in "Invalid string length".
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseFigma } from "../../src/exact/figma.js";
import { loadLottieFile, parseLottie } from "../../src/exact/lottie.js";
import { FIGMA_TOKEN_HELP } from "../../src/exact/figma.js";
import { runExact } from "../../src/exact/run.js";
import { InvalidInputError } from "../../src/errors.js";

const precomp = (refId: string, n: number) => Array.from({ length: n }, (_, i) => ({ ty: 0, ind: i + 1, nm: "p", refId, ip: 0, op: 60, st: 0, w: 10, h: 10, ks: {} }));

describe("lottie work limits", () => {
  it("text states multiplied through nested precomps stop at a limit, quickly, and say so", () => {
    const docs = Array.from({ length: 500 }, (_, i) => ({ t: i, s: { t: "x", f: "F", s: 10, fc: [1, 0, 0] } }));
    const text = (i: number) => ({ ty: 5, ind: i, nm: "t", ip: 0, op: 60, st: 0, ks: {}, t: { d: { k: docs } } });
    const bomb = { v: "5.9.0", fr: 60, ip: 0, op: 60, w: 100, h: 100, assets: [{ id: "A", layers: precomp("B", 20) }, { id: "B", layers: Array.from({ length: 20 }, (_, i) => text(i + 1)) }], layers: precomp("A", 20) };
    const t0 = Date.now();
    const a = parseLottie(bomb, { input: "bomb.json" });
    expect(Date.now() - t0).toBeLessThan(3000);
    expect(a.texts.length).toBeLessThanOrEqual(2000);
    expect(a.unknowns.join(" ")).toMatch(/more than 2000 text states/);
    // The result is small enough to write.
    expect(JSON.stringify(a).length).toBeLessThan(2_000_000);
  });

  it("shape items multiplied through precomps stop at a limit too", () => {
    const items = Array.from({ length: 5000 }, () => ({ ty: "fl", c: { a: 0, k: [1, 0, 0, 1] }, o: { a: 0, k: 100 } }));
    const shape = (i: number) => ({ ty: 4, ind: i, nm: "s", ip: 0, op: 60, st: 0, ks: {}, shapes: items });
    const bomb = { v: "5.9.0", fr: 60, ip: 0, op: 60, w: 100, h: 100, assets: [{ id: "A", layers: precomp("B", 20) }, { id: "B", layers: Array.from({ length: 20 }, (_, i) => shape(i + 1)) }], layers: precomp("A", 20) };
    const t0 = Date.now();
    const a = parseLottie(bomb, { input: "shapes.json" });
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(a.unknowns.join(" ")).toMatch(/more than 200000 shape items/);
  });

  it("a shape type that names an Object method is ignored, not looked up", () => {
    const one = { v: "5.9.0", fr: 30, ip: 0, op: 30, w: 100, h: 100, layers: [{ ty: 4, ind: 1, nm: "s", ip: 0, op: 30, st: 0, ks: {}, shapes: [{ ty: "constructor" }, { ty: "toString" }, { ty: "__proto__" }] }] };
    expect(() => parseLottie(one, { input: "odd.json" })).not.toThrow();
  });
});

describe("plain-word errors", () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "framelens-exact-"));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("a .json that is not JSON says so in words", () => {
    const file = join(dir, "broken.json");
    writeFileSync(file, "not json at all");
    expect(() => loadLottieFile(file)).toThrow(InvalidInputError);
    expect(() => loadLottieFile(file)).toThrow(/is not JSON, so it is not a Lottie animation/);
  });

  it("figma_json that is not JSON says what to pass", async () => {
    await expect(runExact({ figmaJson: "{nodes:", root: join(dir, ".framelens"), version: "test" } as Parameters<typeof runExact>[0])).rejects.toThrow(/`figma_json` is not JSON/);
  });

  it("the token help no longer sends people to get_motion_context as a way around the token", () => {
    expect(FIGMA_TOKEN_HELP).toMatch(/not a way around it/);
    expect(FIGMA_TOKEN_HELP).not.toMatch(/pass its JSON output as `figma_json`/);
  });
});

describe("figma limits", () => {
  const rect = (x: number) => ({ x, y: 0, width: 10, height: 10 });
  it("an easing type that names an Object method, and a spring with text in it, do not reach the curve", () => {
    const frame = (id: string, x: number, reactions: object[] = []) => ({
      id, name: id, type: "FRAME", absoluteBoundingBox: rect(0),
      children: [{ id: `${id}:c`, name: "box", type: "RECTANGLE", absoluteBoundingBox: rect(x) }],
      reactions,
    });
    const to = (easing: object) => [{ trigger: { type: "ON_CLICK" }, actions: [{ type: "NODE", destinationId: "2:1", navigation: "NAVIGATE", transition: { type: "SMART_ANIMATE", duration: 0.3, easing } }] }];
    const springs = [{ mass: "1); alert(1", stiffness: 100, damping: "x" }, { mass: 0, stiffness: 100, damping: 10 }];
    for (const easing of [{ type: "constructor" }, { type: "toString" }, ...springs.map((easingFunctionSpring) => ({ type: "CUSTOM_SPRING", easingFunctionSpring }))]) {
      const json = { nodes: { "1:1": { document: frame("1:1", 0, to(easing)) }, "2:1": { document: frame("2:1", 50) } } };
      const a = parseFigma(json, { input: "figma_json" });
      for (const move of a.moves) expect(String(move.curve ?? "")).not.toMatch(/alert|function|\[native code\]|spring\(0,/);
    }
  });
});

// A guard of the limit and its note (both older than this file), not a regression test of a fix.
describe("figma: the move limit", () => {
  it("two frames with more changed layers than the limit return quickly, with the note", () => {
    const box = (x: number) => ({ x, y: x, width: 10 + x, height: 10 + x });
    const frame = (id: string, shift: number, reactions: object[] = []) => ({
      id, name: id, type: "FRAME", absoluteBoundingBox: { x: 0, y: 0, width: 100, height: 100 },
      children: Array.from({ length: 6000 }, (_, i) => ({ id: `${id}:${i}`, name: `layer ${i}`, type: "RECTANGLE", absoluteBoundingBox: box(i + shift) })),
      reactions,
    });
    const go = [{ trigger: { type: "ON_CLICK" }, actions: [{ type: "NODE", destinationId: "2:1", navigation: "NAVIGATE", transition: { type: "SMART_ANIMATE", duration: 0.3, easing: { type: "EASE_OUT" } } }] }];
    const json = { nodes: { "1:1": { document: frame("1:1", 0, go) }, "2:1": { document: frame("2:1", 5) } } };
    const t0 = Date.now();
    const a = parseFigma(json, { input: "figma_json" });
    expect(Date.now() - t0).toBeLessThan(5000);
    // 6,000 layers × 4 changed properties is over the limit of 20,000 moves.
    expect(a.moves.length).toBeLessThanOrEqual(20_001);
    expect(a.unknowns.join(" ")).toMatch(/more than 20000 Smart Animate changes/);
  });
});
