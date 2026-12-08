import { ALL_TYPE_CODES } from "./connectors";

export type Filters = {
  types: string[];
  minKw: number;
  operator: string;
  working: boolean; // only stations confirmed working; on by default
  // The driver's car, by vehicle id. Choosing one sets types to the plugs
  // it fits; the API only ever sees the types.
  car: string;
};

// The map opens on stations confirmed working. Turning that off is written
// to the address as status=all, so the default needs no parameter.
export const defaultFilters: Filters = { types: [], minKw: 0, operator: "", working: true, car: "" };

const WORKING = "likely_working";
const ALL = "all";

export const POWER_STEPS = [0, 7, 25, 50, 100] as const;

// India's bounding box, a little generous on the north.
const INDIA_BBOX = "68,6,98,38";

export function parseFilters(p: URLSearchParams): Filters {
  const types = (p.get("types") ?? "").split(",").filter((t) => ALL_TYPE_CODES.has(t));
  const kw = Number(p.get("min_kw"));
  const operator = p.get("operator") ?? "";
  const car = p.get("car") ?? "";
  return {
    types,
    minKw: (POWER_STEPS as readonly number[]).includes(kw) ? kw : 0,
    operator: /^[a-z0-9_]+$/.test(operator) ? operator : "",
    working: p.get("status") !== ALL,
    car: /^[a-z0-9-]{1,80}$/.test(car) ? car : "",
  };
}

// filtersToParams writes the filters into a copy of current, leaving
// unrelated parameters alone.
export function filtersToParams(f: Filters, current: URLSearchParams): URLSearchParams {
  const p = new URLSearchParams(current);
  for (const key of ["types", "min_kw", "operator", "status", "car"]) p.delete(key);
  if (f.types.length) p.set("types", f.types.join(","));
  if (f.minKw) p.set("min_kw", String(f.minKw));
  if (f.operator) p.set("operator", f.operator);
  if (!f.working) p.set("status", ALL);
  if (f.car) p.set("car", f.car);
  return p;
}

function setFilters(p: URLSearchParams, f: Filters) {
  if (f.types.length) p.set("types", f.types.join(","));
  if (f.minKw) p.set("min_kw", String(f.minKw));
  if (f.operator) p.set("operator", f.operator);
  if (f.working) p.set("status", WORKING);
}

export function stationsQuery(f: Filters, cursor?: string): string {
  const p = new URLSearchParams({ bbox: INDIA_BBOX, limit: "5000" });
  setFilters(p, f);
  if (cursor) p.set("cursor", cursor);
  return p.toString();
}

// pointsQuery asks for map pins for the whole country.
export function pointsQuery(f: Filters): string {
  const p = new URLSearchParams({ bbox: INDIA_BBOX });
  setFilters(p, f);
  return p.toString();
}

// nearQuery asks for the nearest matching stations within 100 km.
export function nearQuery(f: Filters, lat: number, lon: number): string {
  const p = new URLSearchParams({ lat: String(lat), lon: String(lon), radius_km: "100", limit: "20" });
  setFilters(p, f);
  return p.toString();
}

// hasFilters says whether the view differs from the default, so Clear has
// something to do.
export function hasFilters(f: Filters): boolean {
  return f.types.length > 0 || f.minKw > 0 || f.operator !== "" || !f.working || f.car !== "";
}
