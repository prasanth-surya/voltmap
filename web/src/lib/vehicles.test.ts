import { describe, expect, it } from "vitest";
import type { Connector } from "./types";
import { bestCharge, carName, chargeOn, groupModels, matchCars, plugSummary, socWindow, type Vehicle } from "./vehicles";

const car = {
  id: "example-hatch-30",
  make: "Example",
  model: "Hatch",
  variant: "30",
  ac_inlet: "type2",
  ac_max_kw: 7.2,
  dc_inlet: "ccs2",
  dc_max_kw: 50,
  portable_15a: true,
  plugs: ["ccs2", "type2", "socket_15a"],
} as Vehicle;

const plug = (type: string, power_kw: number | null): Connector => ({ id: type, type, power_kw, quantity: 1, current: "dc" });

describe("carName", () => {
  it("joins model and variant", () => {
    expect(carName(car)).toBe("Hatch 30");
    expect(carName({ ...car, variant: "" })).toBe("Hatch");
  });
});

describe("chargeOn", () => {
  it("caps a fast charger at what the car accepts", () => {
    expect(chargeOn(car, plug("ccs2", 120))).toEqual({ fits: true, kw: 50, unknown: null });
  });
  it("keeps a slower charger's own power", () => {
    expect(chargeOn(car, plug("ccs2", 30))).toEqual({ fits: true, kw: 30, unknown: null });
    expect(chargeOn(car, plug("type2", 22))).toEqual({ fits: true, kw: 7.2, unknown: null });
  });
  it("says nothing about speed when the charger's power is not listed", () => {
    expect(chargeOn(car, plug("ccs2", null))).toEqual({ fits: true, kw: null, unknown: "plug" });
  });
  it("does not pass off the charger's power as the car's when the maker publishes no limit", () => {
    expect(chargeOn({ ...car, dc_max_kw: null }, plug("ccs2", 60))).toEqual({ fits: true, kw: null, unknown: "car" });
  });
  it("uses the DC limit on any DC plug the car fits", () => {
    const fleet = { ...car, dc_inlet: "gbt_dc", dc_max_kw: 15, ac_inlet: "", ac_max_kw: 3.3, plugs: ["bharat_dc001"] } as Vehicle;
    expect(chargeOn(fleet, plug("bharat_dc001", 15))).toEqual({ fits: true, kw: 15, unknown: null });
  });
  it("rejects plugs the car can't take", () => {
    expect(chargeOn(car, plug("bharat_dc001", 15))).toEqual({ fits: false, kw: null, unknown: null });
    expect(chargeOn(car, plug("bharat_ac001", 3.3))).toEqual({ fits: false, kw: null, unknown: null });
  });
});

describe("bestCharge", () => {
  it("picks the fastest plug the car fits", () => {
    expect(bestCharge(car, [plug("type2", 7.4), plug("bharat_dc001", 15), plug("ccs2", 60)])).toEqual({ type: "ccs2", fits: true, kw: 50, unknown: null });
  });
  it("prefers a plug with a known speed", () => {
    expect(bestCharge(car, [plug("ccs2", null), plug("type2", 7.4)])).toEqual({ type: "type2", fits: true, kw: 7.2, unknown: null });
  });
  it("is null when nothing fits", () => {
    expect(bestCharge(car, [plug("bharat_ac001", 3.3)])).toBeNull();
  });
});

describe("plugSummary", () => {
  const name = (code: string) => ({ ccs2: "CCS2", type2: "Type 2", bharat_dc001: "Bharat DC-001" })[code] ?? code;
  it("lists the fast plug first, then AC", () => {
    expect(plugSummary(car, name)).toBe("CCS2 up to 50 kW · Type 2 up to 7.2 kW");
  });
  it("says when a car has no fast charging", () => {
    expect(plugSummary({ ...car, dc_inlet: null, dc_max_kw: null, ac_max_kw: 3.3 }, name)).toBe("Type 2 up to 3.3 kW · no fast charging");
  });
  it("leaves out a speed nobody published", () => {
    expect(plugSummary({ ...car, dc_max_kw: null }, name)).toBe("CCS2 · Type 2 up to 7.2 kW");
  });
});

describe("socWindow", () => {
  it("writes a charge window", () => {
    expect(socWindow("10-80")).toBe("10–80%");
    expect(socWindow("")).toBe("");
  });
});

describe("groupModels", () => {
  const v = (id: string, model: string, variant: string, extra: Partial<Vehicle> = {}) =>
    ({ ...car, id, make: "Tata", model, variant, on_sale: true, years: "2024-", battery_kwh: 30, fleet_only: false, ...extra }) as Vehicle;
  const cars = [
    v("nexon-45", "Nexon EV", "45", { battery_kwh: 45 }),
    v("nexon-2020", "Nexon EV", "", { on_sale: false, years: "2020-2023", battery_kwh: 30.2 }),
    v("nexon-mr", "Nexon EV", "MR", { battery_kwh: 30 }),
    v("tigor-fleet", "Tigor EV", "16.2 kWh", { on_sale: false, fleet_only: true, years: "2017-2021" }),
    v("punch-40", "Punch EV", "40"),
  ];
  it("puts a model's versions on one card, on sale first, smallest battery first", () => {
    const nexon = groupModels(cars).find((g) => g.model === "Nexon EV")!;
    expect(nexon.cars.map((c) => c.id)).toEqual(["nexon-mr", "nexon-45", "nexon-2020"]);
    expect(nexon.onSale).toBe(true);
  });
  it("lists models on sale before older and fleet ones", () => {
    expect(groupModels(cars).map((g) => g.model)).toEqual(["Nexon EV", "Punch EV", "Tigor EV"]);
  });
  it("gives a model no longer sold its years, and marks fleet models", () => {
    const tigor = groupModels(cars).find((g) => g.model === "Tigor EV")!;
    expect(tigor).toMatchObject({ onSale: false, years: "2017–2021", fleet: true });
  });
});

describe("matchCars", () => {
  const cars = [
    { ...car, id: "a", make: "Tata", model: "Nexon EV", variant: "45" },
    { ...car, id: "b", make: "Mahindra", model: "XEV 9e", variant: "79 kWh" },
  ] as Vehicle[];
  it("matches every word against make, model and variant", () => {
    expect(matchCars(cars, "tata 45").map((c) => c.id)).toEqual(["a"]);
    expect(matchCars(cars, "xev").map((c) => c.id)).toEqual(["b"]);
    expect(matchCars(cars, "  ")).toHaveLength(2);
  });
});
