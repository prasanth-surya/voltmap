import { describe, expect, it } from "vitest";
import { formatCount, formatPower } from "./format";

describe("formatPower", () => {
  it("drops a trailing .0 and keeps one decimal otherwise", () => {
    expect(formatPower(60)).toBe("60 kW");
    expect(formatPower(7.4)).toBe("7.4 kW");
  });
  it("says when the power is not known", () => {
    expect(formatPower(null)).toBe("Power unknown");
  });
});

describe("formatCount", () => {
  it("groups digits the Indian way", () => {
    expect(formatCount(1976)).toBe("1,976");
    expect(formatCount(123456)).toBe("1,23,456");
  });
});
