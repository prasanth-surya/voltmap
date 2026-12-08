import { describe, expect, it } from "vitest";
import { canUndo, isNewest, parseMine } from "./report";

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

describe("isNewest", () => {
  const mine = { outcome: "working" as const, at: "2026-12-07T11:40:00Z" };
  const report = (status: string, observed_at: string) => ({ source: "driver", kind: "report", status, observed_at });

  it("is true when the newest report of the same outcome is this one", () => {
    expect(isNewest(mine, [report("working", "2026-12-07T11:40:02Z"), report("working", "2026-11-01T09:00:00Z")])).toBe(true);
  });
  it("skips listings and other sources ahead of the report", () => {
    const listing = { source: "osm", kind: "listing", status: "working", observed_at: "2026-12-07T11:50:00Z" };
    expect(isNewest(mine, [listing, report("working", "2026-12-07T11:40:02Z")])).toBe(true);
  });
  it("is false when someone reported the same since", () => {
    expect(isNewest(mine, [report("working", "2026-12-07T11:58:00Z"), report("working", "2026-12-07T11:40:02Z")])).toBe(false);
  });
  it("is false when the newest report has the other outcome", () => {
    expect(isNewest({ ...mine, outcome: "broken" }, [report("working", "2026-12-07T11:40:02Z")])).toBe(false);
  });
});
