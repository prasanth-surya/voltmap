import { AC_TYPES, DC_TYPES } from "./connectors";

export type Speed = "fast" | "dc" | "ac" | "unknown";

// speedClass sorts a station by how fast it can charge. Connector types
// decide AC or DC when power is missing; power decides when the type is
// unknown.
export function speedClass(s: { types: string[]; max_kw: number | null }): Speed {
  const kw = s.max_kw;
  if (kw !== null && kw >= 50) return "fast";
  if (s.types.some((t) => DC_TYPES.has(t))) return "dc";
  if (s.types.some((t) => AC_TYPES.has(t))) return "ac";
  if (kw === null) return "unknown";
  return kw > 22 ? "dc" : "ac";
}
