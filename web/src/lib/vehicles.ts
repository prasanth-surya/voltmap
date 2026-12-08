import type { Connector } from "./types";

// An electric car sold in India, as GET /v1/vehicles sends it. Every
// number comes from a source the record cites; null means none was found.
export type Vehicle = {
  id: string;
  make: string;
  model: string;
  variant: string;
  trims: string; // the trims and editions the record covers
  on_sale: boolean;
  years: string;
  body: string;
  fleet_only: boolean;
  battery_kwh: number | null;
  range_km: number | null;
  range_cycle: string;
  ac_inlet: string;
  ac_max_kw: number | null;
  ac_options_kw: number[] | null;
  ac_time_hours: number | null;
  ac_time_window: string;
  dc_inlet: string | null;
  dc_max_kw: number | null;
  dc_time_min: number | null;
  dc_time_window: string;
  portable_15a: boolean | null;
  plug_inferred: boolean; // no source names the plug; CCS2 from India's standard
  sources: { url: string; publisher: string; fields: string[] }[];
  notes: string;
  confidence: "high" | "medium" | "low";
  plugs: string[]; // station connector types the car can use
};

export type VehicleList = { checked: string; vehicles: Vehicle[] };

export const carName = (v: Vehicle) => [v.model, v.variant].filter(Boolean).join(" ");

const DC_PLUGS = new Set(["ccs2", "bharat_dc001", "chademo", "gbt_dc"]);

// chargeOn says whether a car can use a connector and how fast it would
// charge there: the lower of the connector's power and the car's own limit
// for that kind of current. kw is null when either is unknown, and unknown
// says which; neither number alone would be the car's speed.
export type Charge = { fits: boolean; kw: number | null; unknown: "plug" | "car" | null };

export function chargeOn(v: Vehicle, c: Connector): Charge {
  if (!v.plugs.includes(c.type)) return { fits: false, kw: null, unknown: null };
  if (c.power_kw === null) return { fits: true, kw: null, unknown: "plug" };
  const limit = DC_PLUGS.has(c.type) ? v.dc_max_kw : v.ac_max_kw;
  if (limit === null) return { fits: true, kw: null, unknown: "car" };
  return { fits: true, kw: Math.min(c.power_kw, limit), unknown: null };
}

// bestCharge is the fastest connector at a station for the car, or null if
// none fits. A known speed beats an unknown one.
export function bestCharge(v: Vehicle, connectors: Connector[]): (Charge & { type: string }) | null {
  let best: (Charge & { type: string }) | null = null;
  for (const c of connectors) {
    const charge = chargeOn(v, c);
    if (!charge.fits) continue;
    if (!best || (charge.kw ?? -1) > (best.kw ?? -1)) best = { type: c.type, ...charge };
  }
  return best;
}

// A model's versions together, as one card in the car picker.
export type ModelGroup = {
  key: string;
  make: string;
  model: string;
  cars: Vehicle[]; // on sale first, then by battery, smallest first
  onSale: boolean; // any version is on sale
  years: string; // "2017–2021" for a model no longer sold, otherwise ""
  fleet: boolean; // every version is sold to fleets only
};

const span = (cars: Vehicle[]) => {
  const starts = cars.map((c) => Number(c.years.slice(0, 4))).filter(Boolean);
  const ends = cars.map((c) => Number(c.years.split("-")[1])).filter(Boolean);
  if (!starts.length) return "";
  const from = Math.min(...starts);
  const to = ends.length === cars.length ? Math.max(...ends) : 0;
  return to && to !== from ? `${from}–${to}` : String(from);
};

export function groupModels(cars: Vehicle[]): ModelGroup[] {
  const groups = new Map<string, Vehicle[]>();
  for (const c of cars) groups.set(`${c.make}|${c.model}`, [...(groups.get(`${c.make}|${c.model}`) ?? []), c]);
  return [...groups.entries()]
    .map(([key, list]) => {
      const sorted = [...list].sort(
        (a, b) => Number(b.on_sale) - Number(a.on_sale) || (a.battery_kwh ?? 0) - (b.battery_kwh ?? 0),
      );
      const onSale = sorted.some((c) => c.on_sale);
      return {
        key,
        make: sorted[0].make,
        model: sorted[0].model,
        cars: sorted,
        onSale,
        years: onSale ? "" : span(sorted),
        fleet: sorted.every((c) => c.fleet_only),
      };
    })
    .sort((a, b) => Number(b.onSale) - Number(a.onSale) || a.model.localeCompare(b.model, "en", { numeric: true }));
}

// matchCars keeps the cars whose make, model and variant contain every word
// of the query.
export function matchCars(cars: Vehicle[], query: string): Vehicle[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return cars.filter((c) => {
    const text = `${c.make} ${c.model} ${c.variant} ${c.trims ?? ""}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

// The browser remembers the driver's car between visits. Nothing leaves
// the browser; storage that is blocked just means choosing again.
const KEY = "voltmap:car";

export function rememberedCar(): string | null {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function rememberCar(id: string | null) {
  try {
    if (id) window.localStorage.setItem(KEY, id);
    else window.localStorage.removeItem(KEY);
  } catch {}
}

const kw = (n: number | null) => (n === null ? "" : ` up to ${Number.isInteger(n) ? n : n.toFixed(1)} kW`);

// plugSummary is one line about how a car charges: its fast plug, then AC.
export function plugSummary(v: Vehicle, typeName: (code: string) => string): string {
  const ac = v.ac_inlet && v.ac_inlet !== "other" ? `${typeName(v.ac_inlet)}${kw(v.ac_max_kw)}` : "";
  if (!v.dc_inlet) return [ac, "no fast charging"].filter(Boolean).join(" · ");
  return [`${typeName(v.dc_inlet)}${kw(v.dc_max_kw)}`, ac].filter(Boolean).join(" · ");
}

// socWindow writes "10-80" as "10–80%".
export const socWindow = (w: string) => (w ? `${w.replace("-", "–")}%` : "");
