import { describe, expect, it } from "vitest";
import { canUndo, parseMine } from "./report";

const now = Date.parse("2026-12-07T12:00:00Z");

describe("parseMine", () => {
  it("reads a report from today", () => {
    const raw = JSON.stringify({ outcome: "broken", problem: "payment", at: "2026-12-07T09:00:00Z" });
    expect(parseMine(raw, now)).toEqual({ outcome: "broken", problem: "payment", at: "2026-12-07T09:00:00Z" });
  });
  it("forgets a report after a day, so the question comes back", () => {
    expect(parseMine(JSON.stringify({ outcome: "working", at: "2026-12-06T11:00:00Z" }), now)).toBeNull();
  });
  it.each([null, "", "not json", "{}", JSON.stringify({ outcome: "maybe", at: "2026-12-07T09:00:00Z" })])(
    "ignores %j",
    (raw) => {
      expect(parseMine(raw, now)).toBeNull();
    },
  );
});

describe("canUndo", () => {
  it("allows undoing for an hour, as the API does", () => {
    expect(canUndo({ outcome: "working", at: "2026-12-07T11:10:00Z" }, now)).toBe(true);
    expect(canUndo({ outcome: "working", at: "2026-12-07T10:50:00Z" }, now)).toBe(false);
  });
});
