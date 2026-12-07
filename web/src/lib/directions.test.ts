import { describe, expect, it } from "vitest";
import { directionsPath, googleDirections, parseTo } from "./directions";

const station = { lat: 13.087848, lon: 77.660148 };

describe("googleDirections", () => {
  it("asks for a driving route to the station", () => {
    const u = new URL(googleDirections(station));
    expect(u.origin + u.pathname).toBe("https://www.google.com/maps/dir/");
    expect(u.searchParams.get("api")).toBe("1");
    expect(u.searchParams.get("destination")).toBe("13.087848,77.660148");
    expect(u.searchParams.get("travelmode")).toBe("driving");
    expect(u.searchParams.has("origin")).toBe(false);
  });
  it("starts from the driver's position when it is known", () => {
    const u = new URL(googleDirections(station, { lat: 12.971598765, lon: 77.594563123 }));
    expect(u.searchParams.get("origin")).toBe("12.9716,77.59456");
  });
});

describe("parseTo", () => {
  it("reads the destination back from the directions page's address", () => {
    expect(parseTo(new URL(directionsPath(station), "https://x").searchParams.get("to"))).toEqual(station);
  });
  it("carries the station's name for the page to show", () => {
    const u = new URL(directionsPath(station, "Jio-bp pulse, Hebbal & Co"), "https://x");
    expect(u.searchParams.get("name")).toBe("Jio-bp pulse, Hebbal & Co");
    expect(parseTo(u.searchParams.get("to"))).toEqual(station);
  });
  it.each([null, "", "13.08", "a,b", "91,77", "13,181", "13,77,1"])("rejects %j", (s) => {
    expect(parseTo(s)).toBeNull();
  });
});
