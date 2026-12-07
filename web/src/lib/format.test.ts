import { describe, expect, it } from "vitest";
import { formatCount, formatDistance, formatFee, formatPlace, formatPower } from "./format";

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
  it("writes address, town and pincode the way an address is written", () => {
    expect(formatPlace({ address: "KR Puram", city: "Bengaluru", state: "Karnataka", pincode: "560027" })).toBe(
      "KR Puram, Bengaluru 560027",
    );
  });
  it("skips parts the address already has", () => {
    expect(
      formatPlace({ address: "20, Outer Ring Road, Bengaluru, Karnataka, 560029", city: "Bengaluru", pincode: "560029" }),
    ).toBe("20, Outer Ring Road, Bengaluru, Karnataka, 560029");
  });
  it("copes with missing parts", () => {
    expect(formatPlace({ city: "Nashik" })).toBe("Nashik");
    expect(formatPlace({ pincode: "422004" })).toBe("422004");
    expect(formatPlace({})).toBe("");
  });
});

describe("formatFee", () => {
  it.each([
    ["23/kWh", "₹23 per kWh"],
    ["24.64/kWh", "₹24.64 per kWh"],
    ["Rs 18 per kWh", "₹18 per kWh"],
    ["INR 20/kwh", "₹20 per kWh"],
    ["₹18/kWh + GST", "₹18/kWh + GST"],
    ["Free", "Free"],
  ])("%s is %s", (input, want) => {
    expect(formatFee(input)).toBe(want);
  });
});

describe("formatDistance", () => {
  it.each([
    [40, "40 m"],
    [650, "650 m"],
    [1234, "1.2 km"],
    [9960, "10 km"],
    [14200, "14 km"],
  ])("%s m is %s", (m, want) => {
    expect(formatDistance(m)).toBe(want);
  });
});
