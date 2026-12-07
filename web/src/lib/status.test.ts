import { describe, expect, it } from "vitest";
import { displayStatus, evidenceLine, formatAgo, statusHeadline } from "./status";

const now = new Date("2026-12-07T12:00:00Z");

describe("displayStatus", () => {
  it.each([
    ["likely_working", null, "working"],
    ["likely_broken", "broken", "broken"],
    ["unknown", "working", "listed"],
    ["unknown", "broken", "last_broken"],
    ["unknown", null, "none"],
  ] as const)("%s with last known %s is %s", (status, lastKnown, want) => {
    expect(displayStatus(status, lastKnown)).toBe(want);
  });
});

describe("formatAgo", () => {
  it.each([
    ["2026-12-07T08:00:00Z", "today"],
    ["2026-12-06T08:00:00Z", "yesterday"],
    ["2026-11-25T12:00:00Z", "12 days ago"],
    ["2026-09-01T12:00:00Z", "3 months ago"],
    ["2025-10-26T00:00:00Z", "1 year ago"],
    ["2024-06-01T00:00:00Z", "2 years ago"],
  ])("%s is %s", (iso, want) => {
    expect(formatAgo(iso, now)).toBe(want);
  });
});

describe("statusHeadline", () => {
  it("says who confirmed a working station and when", () => {
    const h = statusHeadline(
      { summary: "likely_working", confidence: 0.9, last_known: "working", last_signal_at: "2026-11-25T12:00:00Z", last_source: "ocm" },
      (iso) => formatAgo(iso, now),
    );
    expect(h).toEqual({ state: "working", title: "Working", detail: "Confirmed 12 days ago on Open Charge Map." });
  });
  it("is plain about old listings", () => {
    const h = statusHeadline(
      { summary: "unknown", confidence: 0, last_known: "working", last_signal_at: "2025-10-26T00:00:00Z", last_source: "bee" },
      (iso) => formatAgo(iso, now),
    );
    expect(h.title).toBe("Listed as working");
    expect(h.detail).toBe("Last confirmed 1 year ago on the BEE list. Nothing newer.");
  });
  it("admits when nothing is known", () => {
    const h = statusHeadline(
      { summary: "unknown", confidence: 0, last_known: null, last_signal_at: null, last_source: null },
      (iso) => formatAgo(iso, now),
    );
    expect(h).toEqual({ state: "none", title: "No information", detail: "No source says whether it works." });
  });
});

describe("evidenceLine", () => {
  it.each([
    [{ source: "ocm", kind: "verified", status: "working" }, "Open Charge Map confirmed it working"],
    [{ source: "ocm", kind: "verified", status: "broken" }, "Open Charge Map marked it not working"],
    [{ source: "bee", kind: "listing", status: "working" }, "Listed on the BEE list"],
    [{ source: "ocm", kind: "checkin", status: "working", note: "Charged successfully" }, "Driver on Open Charge Map: Charged successfully"],
    [{ source: "osm", kind: "verified", status: "working", note: "Checked by a mapper" }, "OpenStreetMap: Checked by a mapper"],
  ] as const)("%j", (e, want) => {
    expect(evidenceLine({ ...e, observed_at: "2026-11-25T12:00:00Z" })).toBe(want);
  });
});
