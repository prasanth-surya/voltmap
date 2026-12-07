import { describe, expect, it } from "vitest";
import { distanceM, nearestPoint } from "./geo";
import type { Point } from "./types";

describe("distanceM", () => {
  it("measures Bengaluru to Chennai as the crow flies", () => {
    expect(distanceM(12.9716, 77.5946, 13.0827, 80.2707) / 1000).toBeCloseTo(290, -1);
  });
});

describe("nearestPoint", () => {
  const points: Point[] = [
    ["chennai", 80.2707, 13.0827, "u", 0],
    ["mysuru", 76.6394, 12.2958, "w", 1],
    ["hosur", 77.8253, 12.7409, "u", 0],
  ];
  it("finds the closest station to a place", () => {
    const n = nearestPoint(points, 12.9716, 77.5946); // Bengaluru
    expect(n?.slug).toBe("hosur");
    expect(n!.metres / 1000).toBeCloseTo(36, -1);
  });
  it("has nothing to say about no points", () => {
    expect(nearestPoint([], 12.9716, 77.5946)).toBeNull();
  });
});
