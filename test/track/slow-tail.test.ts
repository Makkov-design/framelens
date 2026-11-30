// An ease-out whose last quarter moves less than a pixel per frame. An independent test clip (a 160 px square going
// 180 → 980 px with a cubic ease-out over 30 frames, H.264 4:2:0, so the overlay sits on even pixels) was read as
// 36.7 frames with a control point at y = 1.2 and the grade "exact", on 2.1.0 and again on 2.3.0: stairs in the tail
// let a longer curve with an overshooting control point fit the samples as closely as the true one.
import { describe, expect, it } from "vitest";
import { bezierAt, curveAt, type Bezier } from "../../src/track/curve.js";
import { fitProperty } from "../../src/track/fit.js";

const FPS = 30;

/** The tracker's own samples of that clip, frames 6–59 (0.2–1.967 s): the move runs from frame 15 to frame 45. */
const MEASURED = [
  ...Array(10).fill(180),
  256, 328, 396, 457.95, 516, 569.95, 617.95, 664, 704, 741.95, 776, 805.95, 833.95, 857.95, 880, 897.96, 913.95, 928, 940, 949.96,
  957.95, 964, 968, 972, 976, 977.95, 977.95, 977.95, 977.95,
  ...Array(15).fill(980),
];
const cubicOut = (u: number) => 1 - (1 - u) ** 3;

function ideal(curve: (u: number) => number, grid: number, start = 15, frames = 30, total = 60) {
  const times: number[] = [];
  const values: number[] = [];
  for (let i = 0; i < total; i++) {
    const u = (i - start) / frames;
    const x = 180 + 800 * curve(u <= 0 ? 0 : u >= 1 ? 1 : u);
    times.push(i / FPS);
    values.push(grid ? Math.round(x / grid) * grid : x);
  }
  return { times, values };
}

describe("a slow tail does not stretch the move", () => {
  it("the measured clip: about 30 frames from frame 15, and no control point above 1 without an overshoot", () => {
    const times = MEASURED.map((_v, i) => (i + 6) / FPS);
    const fit = fitProperty(times, MEASURED, FPS)!;
    expect(fit.overshoot).toBe(0);
    expect(fit.curve.kind).toBe("bezier");
    const [, y1, , y2] = (fit.curve as { bezier: Bezier }).bezier;
    expect(y1, JSON.stringify(fit.curve)).toBeLessThanOrEqual(1);
    expect(y2).toBeLessThanOrEqual(1);
    expect(Math.abs(fit.start * FPS - 15)).toBeLessThanOrEqual(1);
    expect(Math.abs(fit.frames - 30), `frames ${fit.frames}`).toBeLessThanOrEqual(3);
    let worst = 0;
    for (let i = 0; i <= 60; i++) worst = Math.max(worst, Math.abs(curveAt(fit.curve, (15 + i / 2 - fit.start * FPS) / fit.frames) - cubicOut(i / 60)));
    expect(worst).toBeLessThan(0.02);
  });

  for (const grid of [0, 1, 2]) {
    it(`a cubic ease-out on a ${grid || "sub"}-pixel grid keeps its control points inside 0–1 and its length within 3 frames`, () => {
      const { times, values } = ideal(cubicOut, grid);
      const fit = fitProperty(times, values, FPS)!;
      if (fit.curve.kind === "bezier") {
        expect(fit.curve.bezier[1]).toBeLessThanOrEqual(1);
        expect(fit.curve.bezier[3]).toBeLessThanOrEqual(1);
      }
      expect(Math.abs(fit.frames - 30), `frames ${fit.frames}`).toBeLessThanOrEqual(3);
    });
  }

  it("a move that does overshoot still gets its control point above 1", () => {
    const back: Bezier = [0.34, 1.56, 0.64, 1];
    const { times, values } = ideal((u) => bezierAt(back, u), 0);
    const fit = fitProperty(times, values, FPS)!;
    expect(fit.overshoot).toBeGreaterThan(0.05);
    if (fit.curve.kind === "bezier") expect(fit.curve.bezier[1]).toBeGreaterThan(1.2);
  });
});
