import { AC_TYPES, DC_TYPES } from "./connectors";

export type Speed = "fast" | "dc" | "ac" | "unknown";

export const SPEEDS: { speed: Speed; label: string }[] = [
  { speed: "fast", label: "Fast DC, 50 kW+" },
  { speed: "dc", label: "DC" },
  { speed: "ac", label: "AC" },
  { speed: "unknown", label: "Power unknown" },
];

// speedClass sorts a station into the class a driver cares about first:
// how fast it can charge. Connector types decide AC or DC when power is
// missing; power decides when the type is unknown.
export function speedClass(s: { types: string[]; max_kw: number | null }): Speed {
  const kw = s.max_kw;
  if (kw !== null && kw >= 50) return "fast";
  if (s.types.some((t) => DC_TYPES.has(t))) return "dc";
  if (s.types.some((t) => AC_TYPES.has(t))) return "ac";
  if (kw === null) return "unknown";
  return kw > 22 ? "dc" : "ac";
}

// Map colours, one sequential ramp: the faster the station, the more it
// stands out against the basemap. MapLibre needs hex, so these are the
// oklch tokens converted.
export const SPEED_COLORS: Record<"light" | "dark", Record<Speed, string>> = {
  light: { fast: "#1c3cb2", dc: "#4777d2", ac: "#85b6e9", unknown: "#a4a4a4" },
  dark: { fast: "#99bcff", dc: "#6089e1", ac: "#385e95", unknown: "#636363" },
};
