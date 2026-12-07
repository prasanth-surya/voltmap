// Connector type codes, matching api/data/connector_taxonomy.json.
export const DC_TYPES = new Set(["ccs2", "chademo", "bharat_dc001", "gbt_dc"]);
export const AC_TYPES = new Set(["type2", "bharat_ac001", "socket_15a", "type1"]);

// The types a driver filters by, most common first.
export const FILTER_TYPES = [
  { code: "ccs2", label: "CCS2" },
  { code: "type2", label: "Type 2" },
  { code: "bharat_ac001", label: "Bharat AC" },
  { code: "chademo", label: "CHAdeMO" },
  { code: "bharat_dc001", label: "Bharat DC" },
  { code: "gbt_dc", label: "GB/T" },
  { code: "socket_15a", label: "15 A socket" },
] as const;

export const ALL_TYPE_CODES = new Set([...DC_TYPES, ...AC_TYPES, "proprietary", "unknown"]);
