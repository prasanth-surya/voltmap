import { describe, expect, it } from "vitest";
import { speedClass } from "./speed";

describe("speedClass", () => {
  it.each([
    [["ccs2"], 60, "fast"],
    [["ccs2", "type2"], 50, "fast"],
    [["ccs2"], 30, "dc"],
    [["ccs2"], null, "dc"],
    [["bharat_dc001"], 15, "dc"],
    [["type2"], 7.4, "ac"],
    [["bharat_ac001"], 3.3, "ac"],
    [["unknown"], 180, "fast"],
    [["unknown"], 30, "dc"],
    [["unknown"], 22, "ac"],
    [["unknown"], null, "unknown"],
    [[], null, "unknown"],
  ] as const)("%j at %s kW is %s", (types, maxKw, want) => {
    expect(speedClass({ types: [...types], max_kw: maxKw })).toBe(want);
  });
});
