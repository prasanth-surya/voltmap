import { describe, expect, it } from "vitest";
import { defaultFilters, filtersToParams, hasFilters, nearQuery, parseFilters, stationsQuery } from "./filters";

describe("parseFilters", () => {
  it("reads types, power and operator", () => {
    const f = parseFilters(new URLSearchParams("types=ccs2,type2&min_kw=50&operator=statiq&status=likely_working"));
    expect(f).toEqual({ types: ["ccs2", "type2"], minKw: 50, operator: "statiq", working: true, car: "" });
  });
  it("ignores values the API would reject", () => {
    const f = parseFilters(new URLSearchParams("types=ccs2,warp&min_kw=33&operator=Bad Slug&status=fine"));
    expect(f).toEqual({ types: ["ccs2"], minKw: 0, operator: "", working: true, car: "" });
  });
  it("shows working stations by default", () => {
    expect(parseFilters(new URLSearchParams())).toEqual(defaultFilters);
    expect(defaultFilters.working).toBe(true);
  });
  it("shows every station when asked", () => {
    expect(parseFilters(new URLSearchParams("status=all")).working).toBe(false);
  });
});

describe("the car filter", () => {
  it("keeps the chosen car in the address, with the plugs it fits", () => {
    const f = parseFilters(new URLSearchParams("car=tata-nexon-ev-45&types=ccs2,type2"));
    expect(f.car).toBe("tata-nexon-ev-45");
    expect(filtersToParams(f, new URLSearchParams()).toString()).toBe("types=ccs2%2Ctype2&car=tata-nexon-ev-45");
  });
  it("ignores a malformed car id", () => {
    expect(parseFilters(new URLSearchParams("car=Not a car!")).car).toBe("");
  });
  it("does not send the car to the API, only its plugs", () => {
    const q = new URLSearchParams(nearQuery({ ...defaultFilters, car: "x-1", types: ["ccs2"] }, 12.9, 77.6));
    expect(q.has("car")).toBe(false);
    expect(q.get("types")).toBe("ccs2");
  });
});

describe("hasFilters", () => {
  it("is false for the default view, true for anything else", () => {
    expect(hasFilters(defaultFilters)).toBe(false);
    expect(hasFilters({ ...defaultFilters, working: false })).toBe(true);
    expect(hasFilters({ ...defaultFilters, minKw: 50 })).toBe(true);
  });
});

describe("filtersToParams", () => {
  it("writes only what is set, and keeps other parameters", () => {
    const p = filtersToParams(
      { types: ["ccs2"], minKw: 0, operator: "", working: false, car: "" },
      new URLSearchParams("station=abc&min_kw=7&status=likely_working"),
    );
    expect(p.toString()).toBe("station=abc&types=ccs2&status=all");
  });
  it("leaves the default out of the address", () => {
    expect(filtersToParams(defaultFilters, new URLSearchParams("status=all")).toString()).toBe("");
  });
});

describe("stationsQuery", () => {
  it("asks for every active station in India with the filters", () => {
    const q = new URLSearchParams(stationsQuery({ types: ["ccs2"], minKw: 50, operator: "zeon", working: true, car: "" }, "abc"));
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
    const q = new URLSearchParams(nearQuery({ types: ["ccs2"], minKw: 50, operator: "", working: true, car: "" }, 12.97, 77.59));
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
