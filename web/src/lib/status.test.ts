import { describe, expect, it } from "vitest";
import { displayStatus, evidenceLine, formatAgo, onDate, pointCode, pointStatus, statusHeadline } from "./status";

const now = new Date("2026-12-07T12:00:00Z");
const ago = (iso: string) => formatAgo(iso, now);

describe("displayStatus", () => {
  it.each([
    ["likely_working", "working", "working"],
    ["likely_broken", "broken", "broken"],
    ["unknown", "broken", "last_broken"],
    ["unknown", "working", "unconfirmed"],
    ["unknown", null, "unconfirmed"],
  ] as const)("%s with last known %s is %s", (status, lastKnown, want) => {
    expect(displayStatus(status, lastKnown)).toBe(want);
  });
});

describe("pointStatus", () => {
  it("reads the API's one-letter codes", () => {
    expect(["w", "b", "l", "u", "?"].map(pointStatus)).toEqual(["working", "broken", "last_broken", "unconfirmed", "unconfirmed"]);
  });
});

describe("pointCode", () => {
  it("is the code the points endpoint would send", () => {
    expect([
      pointCode("likely_working", "working"),
      pointCode("likely_broken", "broken"),
      pointCode("unknown", "broken"),
      pointCode("unknown", "working"),
      pointCode("unknown", null),
    ]).toEqual(["w", "b", "l", "u", "u"]);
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
    ["2025-10-26T00:00:00Z", "1 year ago"],
    ["2024-06-01T00:00:00Z", "2 years ago"],
  ])("%s is %s", (iso, want) => {
    expect(formatAgo(iso, now)).toBe(want);
  });
});

const base = { confidence: 0, last_known: null, last_signal_at: null, last_source: null };

describe("statusHeadline", () => {
  it("says who confirmed a working station and when", () => {
    const h = statusHeadline(
      { ...base, summary: "likely_working", last_known: "working", last_signal_at: "2026-11-25T12:00:00Z", last_source: "ocm" },
      { source: "ocm", kind: "verified", status: "working", observed_at: "2026-11-25T12:00:00Z" },
      ago,
    );
    expect(h).toEqual({ state: "working", title: "Working", detail: "Confirmed on Open Charge Map 12 days ago." });
  });
  it("reads with a plain date on the station page", () => {
    const h = statusHeadline(
      { ...base, summary: "likely_working", last_known: "working", last_signal_at: "2026-11-25T12:00:00Z", last_source: "ocm" },
      { source: "ocm", kind: "verified", status: "working", observed_at: "2026-11-25T12:00:00Z" },
      onDate,
    );
    expect(h.detail).toBe("Confirmed on Open Charge Map on 25 Nov 2026.");
  });
  it("does not treat the government list as a confirmation", () => {
    const h = statusHeadline(
      { ...base, summary: "unknown", last_known: "working", last_signal_at: "2025-10-26T00:00:00Z", last_source: "bee" },
      { source: "bee", kind: "listing", status: "working", observed_at: "2025-10-26T00:00:00Z" },
      ago,
    );
    expect(h).toEqual({
      state: "unconfirmed",
      title: "Not confirmed",
      detail: "On the government BEE list dated 26 Oct 2025. Nobody has confirmed it since.",
    });
  });
  it("says when an old confirmation has lapsed", () => {
    const h = statusHeadline(
      { ...base, summary: "unknown", last_known: "working", last_signal_at: "2025-11-14T00:00:00Z", last_source: "ocm" },
      { source: "ocm", kind: "verified", status: "working", observed_at: "2025-11-14T00:00:00Z" },
      ago,
    );
    expect(h.detail).toBe("Last confirmed on Open Charge Map 1 year ago. Nothing since.");
  });
  it("keeps an old failure visible", () => {
    const h = statusHeadline(
      { ...base, summary: "unknown", last_known: "broken", last_signal_at: "2026-09-01T12:00:00Z", last_source: "ocm" },
      { source: "ocm", kind: "verified", status: "broken", observed_at: "2026-09-01T12:00:00Z" },
      ago,
    );
    expect(h).toEqual({
      state: "last_broken",
      title: "Last reported not working",
      detail: "Reported not working on Open Charge Map 3 months ago. No report since.",
    });
  });
  it("says a driver confirmed it", () => {
    const h = statusHeadline(
      { ...base, summary: "likely_working", last_known: "working", confidence: 0.7 },
      { source: "driver", kind: "report", status: "working", observed_at: "2026-12-07T09:00:00Z" },
      ago,
    );
    expect(h).toEqual({ state: "working", title: "Working", detail: "A driver charged here 3 hours ago." });
  });
  it("asks for a second driver after one report", () => {
    const h = statusHeadline(
      { ...base, summary: "unknown", last_known: "working", confidence: 0.36 },
      { source: "driver", kind: "report", status: "working", observed_at: "2026-12-07T11:40:00Z" },
      ago,
    );
    expect(h).toEqual({
      state: "unconfirmed",
      title: "Not confirmed",
      detail: "A driver charged here 20 minutes ago. One more report will confirm it.",
    });
  });
  it("lets a driver's report lapse like any confirmation", () => {
    const h = statusHeadline(
      { ...base, summary: "unknown", last_known: "working", confidence: 0 },
      { source: "driver", kind: "report", status: "working", observed_at: "2026-11-10T12:00:00Z" },
      ago,
    );
    expect(h.detail).toBe("Last confirmed by a driver 27 days ago. Nothing since.");
  });
  it("says what went wrong for a driver", () => {
    const h = statusHeadline(
      { ...base, summary: "unknown", last_known: "broken", confidence: 0.36 },
      { source: "driver", kind: "report", status: "broken", note: "payment", observed_at: "2026-12-07T10:00:00Z" },
      ago,
    );
    expect(h).toEqual({
      state: "last_broken",
      title: "Last reported not working",
      detail: "A driver couldn’t charge here 2 hours ago. The app or payment failed.",
    });
  });
  it("admits when nothing is known", () => {
    expect(statusHeadline({ ...base, summary: "unknown" }, undefined, ago)).toEqual({
      state: "unconfirmed",
      title: "Not confirmed",
      detail: "No source says whether it works.",
    });
  });
});

describe("evidenceLine", () => {
  it.each([
    [{ source: "ocm", kind: "verified", status: "working" }, "Marked working on Open Charge Map"],
    [{ source: "ocm", kind: "verified", status: "broken" }, "Marked not working on Open Charge Map"],
    [{ source: "bee", kind: "listing", status: "working" }, "On the government BEE list"],
    [{ source: "osm", kind: "listing", status: "working" }, "Mapped on OpenStreetMap"],
    [{ source: "ocm", kind: "checkin", status: "working", note: "Charged successfully" }, "Driver on Open Charge Map: charged successfully"],
    [{ source: "osm", kind: "verified", status: "working", note: "Checked by a mapper" }, "Checked by a mapper on OpenStreetMap"],
    [{ source: "driver", kind: "report", status: "working" }, "A driver charged here"],
    [{ source: "driver", kind: "report", status: "broken", note: "offline" }, "A driver couldn’t charge: charger off or offline"],
    [{ source: "driver", kind: "report", status: "broken", note: "other" }, "A driver couldn’t charge"],
    [{ source: "driver", kind: "report", status: "broken" }, "A driver couldn’t charge"],
  ] as const)("%j", (e, want) => {
    expect(evidenceLine({ ...e, observed_at: "2026-11-25T12:00:00Z" })).toBe(want);
  });
});
