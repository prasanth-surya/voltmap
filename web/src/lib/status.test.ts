import { describe, expect, it } from "vitest";
import { evidenceLine, evidenceRows, formatAgo, onDate, pointCode, pointStatus, stateOf, statusHeadline, type EvidenceItem } from "./status";

const now = new Date("2026-12-07T12:00:00Z");
const ago = (iso: string) => formatAgo(iso, now);

describe("pointStatus and pointCode", () => {
  it("read and write the API's one-letter codes", () => {
    const codes = ["w", "c", "o", "n", "b", "l"];
    const states = ["working", "lapsed", "stale", "never", "broken", "last_broken"];
    expect(codes.map(pointStatus)).toEqual(states);
    expect(states.map((s) => pointCode(s as never))).toEqual(codes);
    expect(pointStatus("?")).toBe("never");
  });
});

describe("stateOf", () => {
  it("uses the API's state", () => {
    expect(stateOf({ ...base, summary: "unknown", state: "stale" })).toBe("stale");
  });
  it("falls back on the summary for an older response", () => {
    expect(stateOf({ ...base, summary: "likely_working" })).toBe("working");
    expect(stateOf({ ...base, summary: "unknown", last_known: "broken" })).toBe("last_broken");
    expect(stateOf({ ...base, summary: "unknown" })).toBe("never");
  });
});

describe("formatAgo", () => {
  it.each([
    ["2026-12-07T11:59:30Z", "just now"],
    ["2026-12-07T12:05:00Z", "just now"],
    ["2026-12-07T11:59:00Z", "1 minute ago"],
    ["2026-12-07T11:35:00Z", "25 minutes ago"],
    ["2026-12-07T11:00:00Z", "1 hour ago"],
    ["2026-12-07T08:00:00Z", "4 hours ago"],
    ["2026-12-06T08:00:00Z", "yesterday"],
    ["2026-11-25T12:00:00Z", "12 days ago"],
    ["2026-09-01T12:00:00Z", "3 months ago"],
    ["2025-10-26T00:00:00Z", "13 months ago"],
    ["2025-03-06T00:00:00Z", "21 months ago"],
    ["2024-06-01T00:00:00Z", "2 years ago"],
  ])("%s is %s", (iso, want) => {
    expect(formatAgo(iso, now)).toBe(want);
  });
});

const base = { confidence: 0, last_known: null, last_signal_at: null, last_source: null };
const ev = (e: Partial<EvidenceItem>): EvidenceItem => ({ source: "ocm", kind: "verified", status: "working", observed_at: "2026-11-25T12:00:00Z", ...e });

describe("statusHeadline", () => {
  it("credits the confirmation, not a newer listing", () => {
    const h = statusHeadline(
      { ...base, summary: "likely_working", state: "working" },
      [ev({ source: "osm", kind: "listing", observed_at: "2026-12-01T00:00:00Z" }), ev({})],
      ago,
    );
    expect(h).toEqual({ state: "working", title: "Working", detail: "Confirmed by a mapper 12 days ago." });
  });
  it("reads with a plain date on the station page", () => {
    const h = statusHeadline({ ...base, summary: "likely_working", state: "working" }, [ev({})], onDate);
    expect(h.detail).toBe("Confirmed by a mapper on 25 Nov 2026.");
  });
  it("says a driver confirmed it", () => {
    const h = statusHeadline(
      { ...base, summary: "likely_working", state: "working", confidence: 0.7 },
      [ev({ source: "driver", kind: "report", observed_at: "2026-12-07T09:00:00Z" })],
      ago,
    );
    expect(h.detail).toBe("A driver charged here 3 hours ago.");
  });
  it("names a confirmation that has lapsed", () => {
    const h = statusHeadline({ ...base, summary: "unknown", state: "lapsed" }, [ev({ observed_at: "2026-05-01T00:00:00Z" })], ago);
    expect(h).toEqual({ state: "lapsed", title: "Not confirmed recently", detail: "Last confirmed by a mapper 7 months ago." });
  });
  it("says when the last confirmation is over a year old", () => {
    const h = statusHeadline({ ...base, summary: "unknown", state: "stale" }, [ev({ observed_at: "2024-06-01T00:00:00Z" })], ago);
    expect(h).toEqual({ state: "stale", title: "Not confirmed in over a year", detail: "Last confirmed by a mapper 2 years ago." });
  });
  it("falls back on the date alone when the confirmation is not in the evidence sent", () => {
    const h = statusHeadline({ ...base, summary: "unknown", state: "stale", last_confirmed_at: "2024-06-01T00:00:00Z" }, [], ago);
    expect(h.detail).toBe("Last confirmed 2 years ago.");
  });
  it("asks for a second driver after one report", () => {
    const h = statusHeadline(
      { ...base, summary: "unknown", state: "lapsed", confidence: 0.36 },
      [ev({ source: "driver", kind: "report", observed_at: "2026-12-07T11:40:00Z" })],
      ago,
    );
    expect(h).toEqual({ state: "lapsed", title: "Reported working", detail: "A driver charged here 20 minutes ago. One more report will confirm it." });
  });
  it("lets a driver's report lapse like any confirmation", () => {
    const h = statusHeadline(
      { ...base, summary: "unknown", state: "lapsed", confidence: 0 },
      [ev({ source: "driver", kind: "report", observed_at: "2026-11-10T12:00:00Z" })],
      ago,
    );
    expect(h).toEqual({ state: "lapsed", title: "Not confirmed recently", detail: "Last confirmed by a driver 27 days ago." });
  });
  it("does not treat the government list as a confirmation", () => {
    const h = statusHeadline({ ...base, summary: "unknown", state: "never" }, [ev({ source: "bee", kind: "listing", observed_at: "2025-10-26T00:00:00Z" })], ago);
    expect(h).toEqual({ state: "never", title: "Never confirmed", detail: "On the government BEE list dated 26 Oct 2025." });
  });
  it("says where a never-confirmed station is listed", () => {
    const osm = statusHeadline({ ...base, summary: "unknown", state: "never" }, [ev({ source: "osm", kind: "listing", observed_at: "2024-06-01T00:00:00Z" })], ago);
    expect(osm.detail).toBe("Mapped on OpenStreetMap 2 years ago.");
    const ocm = statusHeadline({ ...base, summary: "unknown", state: "never" }, [ev({ source: "ocm", kind: "listing", observed_at: "2024-06-01T00:00:00Z" })], ago);
    expect(ocm.detail).toBe("Listed by a mapper 2 years ago.");
    expect(statusHeadline({ ...base, summary: "unknown", state: "never" }, [], ago).detail).toBe("No source says whether it works.");
  });
  it("keeps an old failure visible", () => {
    const h = statusHeadline(
      { ...base, summary: "unknown", state: "last_broken", last_known: "broken" },
      [ev({ status: "broken", observed_at: "2026-09-01T12:00:00Z" })],
      ago,
    );
    expect(h).toEqual({ state: "last_broken", title: "Last reported not working", detail: "Reported not working by a mapper 3 months ago." });
  });
  it("says what went wrong for a driver", () => {
    const h = statusHeadline(
      { ...base, summary: "unknown", state: "last_broken", last_known: "broken", confidence: 0.36 },
      [ev({ source: "driver", kind: "report", status: "broken", note: "payment", observed_at: "2026-12-07T10:00:00Z" })],
      ago,
    );
    expect(h.detail).toBe("A driver couldn’t charge here 2 hours ago. The app or payment failed.");
  });
});

describe("evidenceLine", () => {
  it.each([
    [{ source: "ocm", kind: "verified", status: "working" }, "Marked working by a mapper"],
    [{ source: "ocm", kind: "verified", status: "broken" }, "Marked not working by a mapper"],
    [{ source: "bee", kind: "listing", status: "working" }, "On the government BEE list"],
    [{ source: "osm", kind: "listing", status: "working" }, "Mapped on OpenStreetMap"],
    [{ source: "ocm", kind: "listing", status: "working" }, "Listed by a mapper"],
    [{ source: "ocm", kind: "checkin", status: "working", note: "Charged successfully" }, "A driver checked in: charged successfully"],
    [{ source: "osm", kind: "verified", status: "working", note: "Checked by a mapper" }, "Checked by a mapper on OpenStreetMap"],
    [{ source: "driver", kind: "report", status: "working" }, "A driver charged here"],
    [{ source: "driver", kind: "report", status: "broken", note: "offline" }, "A driver couldn’t charge: charger off or offline"],
    [{ source: "driver", kind: "report", status: "broken", note: "other" }, "A driver couldn’t charge"],
    [{ source: "driver", kind: "report", status: "broken" }, "A driver couldn’t charge"],
  ] as const)("%j", (e, want) => {
    expect(evidenceLine({ ...e, observed_at: "2026-11-25T12:00:00Z" })).toBe(want);
  });
});

describe("evidenceRows", () => {
  const report = (observed_at: string, status = "working") => ({ source: "driver", kind: "report", status, observed_at });
  const ocm = { source: "ocm", kind: "verified", status: "working", observed_at: "2026-02-25T10:00:00Z" };

  it("folds drivers saying the same thing in a row into one line, dated by the newest", () => {
    const rows = evidenceRows([report("2026-12-08T10:00:00Z"), report("2026-12-08T09:00:00Z"), report("2026-12-01T09:00:00Z"), ocm]);
    expect(rows.map((r) => [r.line, r.at])).toEqual([
      ["3 drivers charged here", "2026-12-08T10:00:00Z"],
      [evidenceLine(ocm), ocm.observed_at],
    ]);
  });
  it("keeps a single report as it is", () => {
    expect(evidenceRows([report("2026-12-08T10:00:00Z"), ocm]).map((r) => r.line)).toEqual(["A driver charged here", evidenceLine(ocm)]);
  });
  it("does not fold reports that say different things", () => {
    const rows = evidenceRows([report("2026-12-08T10:00:00Z"), report("2026-12-07T10:00:00Z", "broken")]);
    expect(rows).toHaveLength(2);
  });
});
