import { describe, expect, it } from "vitest";
import { formatCount, formatPlace, formatPower } from "./format";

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

describe("formatPlace", () => {
  it("joins address, town and pincode", () => {
    expect(formatPlace({ address: "Viman Nagar", city: "Pune", state: "Maharashtra", pincode: "411014" })).toBe(
      "Viman Nagar · Pune, Maharashtra · 411014",
    );
  });
  it("skips parts the address already has", () => {
    expect(
      formatPlace({
        address: "20, Outer Ring Road, Btm Layout, Bengaluru, Karnataka, 560029",
        city: "Bengaluru",
        state: "Karnataka",
        pincode: "560029",
      }),
    ).toBe("20, Outer Ring Road, Btm Layout, Bengaluru, Karnataka, 560029");
  });
  it("copes with missing parts", () => {
    expect(formatPlace({ city: "Nashik" })).toBe("Nashik");
    expect(formatPlace({})).toBe("");
  });
});
