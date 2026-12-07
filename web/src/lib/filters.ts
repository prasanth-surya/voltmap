import { ALL_TYPE_CODES } from "./connectors";

export type Filters = {
  types: string[];
  minKw: number;
  operator: string;
  working: boolean; // only stations confirmed working
};

export const emptyFilters: Filters = { types: [], minKw: 0, operator: "", working: false };

const WORKING = "likely_working";

export const POWER_STEPS = [0, 7, 25, 50, 100] as const;

// India's bounding box, a little generous on the north.
const INDIA_BBOX = "68,6,98,38";

export function parseFilters(p: URLSearchParams): Filters {
  const types = (p.get("types") ?? "").split(",").filter((t) => ALL_TYPE_CODES.has(t));
  const kw = Number(p.get("min_kw"));
  const operator = p.get("operator") ?? "";
  return {
    types,
    minKw: (POWER_STEPS as readonly number[]).includes(kw) ? kw : 0,
    operator: /^[a-z0-9_]+$/.test(operator) ? operator : "",
    working: p.get("status") === WORKING,
  };
}

// filtersToParams writes the filters into a copy of current, leaving
// unrelated parameters alone.
export function filtersToParams(f: Filters, current: URLSearchParams): URLSearchParams {
  const p = new URLSearchParams(current);
  for (const key of ["types", "min_kw", "operator", "status"]) p.delete(key);
  if (f.types.length) p.set("types", f.types.join(","));
  if (f.minKw) p.set("min_kw", String(f.minKw));
  if (f.operator) p.set("operator", f.operator);
  if (f.working) p.set("status", WORKING);
  return p;
}

export function stationsQuery(f: Filters, cursor?: string): string {
  const p = new URLSearchParams({ bbox: INDIA_BBOX, limit: "5000" });
  if (f.types.length) p.set("types", f.types.join(","));
  if (f.minKw) p.set("min_kw", String(f.minKw));
  if (f.operator) p.set("operator", f.operator);
  if (f.working) p.set("status", WORKING);
  if (cursor) p.set("cursor", cursor);
  return p.toString();
}

export function hasFilters(f: Filters): boolean {
  return f.types.length > 0 || f.minKw > 0 || f.operator !== "" || f.working;
}
