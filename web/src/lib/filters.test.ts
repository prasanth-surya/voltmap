import { describe, expect, it } from "vitest";
import { emptyFilters, filtersToParams, nearQuery, parseFilters, stationsQuery } from "./filters";

describe("parseFilters", () => {
  it("reads types, power and operator", () => {
    const f = parseFilters(new URLSearchParams("types=ccs2,type2&min_kw=50&operator=statiq&status=likely_working"));
    expect(f).toEqual({ types: ["ccs2", "type2"], minKw: 50, operator: "statiq", working: true });
  });
  it("ignores values the API would reject", () => {
    const f = parseFilters(new URLSearchParams("types=ccs2,warp&min_kw=33&operator=Bad Slug&status=fine"));
    expect(f).toEqual({ types: ["ccs2"], minKw: 0, operator: "", working: false });
  });
  it("defaults to no filters", () => {
    expect(parseFilters(new URLSearchParams())).toEqual(emptyFilters);
  });
});

describe("filtersToParams", () => {
  it("writes only what is set, and keeps other parameters", () => {
    const p = filtersToParams(
      { types: ["ccs2"], minKw: 0, operator: "", working: true },
      new URLSearchParams("station=abc&min_kw=7"),
    );
    expect(p.toString()).toBe("station=abc&types=ccs2&status=likely_working");
  });
});

describe("stationsQuery", () => {
  it("asks for every active station in India with the filters", () => {
    const q = new URLSearchParams(stationsQuery({ types: ["ccs2"], minKw: 50, operator: "zeon", working: true }, "abc"));
    expect(q.get("bbox")).toBe("68,6,98,38");
    expect(q.get("types")).toBe("ccs2");
    expect(q.get("min_kw")).toBe("50");
    expect(q.get("operator")).toBe("zeon");
    expect(q.get("status")).toBe("likely_working");
    expect(q.get("cursor")).toBe("abc");
    expect(q.get("limit")).toBe("5000");
  });
});

describe("nearQuery", () => {
  it("asks for the nearest matching stations around a point", () => {
    const q = new URLSearchParams(nearQuery({ types: ["ccs2"], minKw: 50, operator: "", working: true }, 12.97, 77.59));
    expect(q.get("lat")).toBe("12.97");
    expect(q.get("lon")).toBe("77.59");
    expect(q.get("radius_km")).toBe("100");
    expect(q.get("limit")).toBe("20");
    expect(q.get("types")).toBe("ccs2");
    expect(q.get("min_kw")).toBe("50");
    expect(q.get("status")).toBe("likely_working");
    expect(q.has("bbox")).toBe(false);
  });
});
