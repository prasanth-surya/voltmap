const counts = new Intl.NumberFormat("en-IN");

export function formatCount(n: number): string {
  return counts.format(n);
}

export function formatPower(kw: number | null): string {
  if (kw === null) return "Power unknown";
  return `${Number.isInteger(kw) ? kw : kw.toFixed(1)} kW`;
}

const access: Record<string, string> = {
  public: "Open to the public",
  restricted: "Customers or staff only",
  private: "Private",
  unknown: "Access not known",
};

export function formatAccess(a: string): string {
  return access[a] ?? access.unknown;
}

const dates = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" });

export function formatDate(iso: string): string {
  return dates.format(new Date(iso));
}

// Written to follow "on": "on OpenStreetMap", "on the BEE list". Open
// Charge Map is not named next to stations; see by in status.ts.
const sourceNames: Record<string, string> = {
  osm: "OpenStreetMap",
  bee: "the BEE list",
  delhi: "Delhi EV",
  community: "Community dataset",
  manual: "Voltmap edits",
};

export function formatSource(s: string): string {
  return sourceNames[s] ?? s;
}

// formatPlace writes "address, town pincode" the way an Indian address
// is written, leaving out any part the address already contains (BEE
// addresses carry all of them).
export function formatPlace(p: { address?: string; city?: string; state?: string; pincode?: string }): string {
  const address = p.address ?? "";
  const has = (part?: string) => !!part && address.toLowerCase().includes(part.toLowerCase());
  const town = [p.city && !has(p.city) ? p.city : "", p.pincode && !has(p.pincode) ? p.pincode : ""]
    .filter(Boolean)
    .join(" ");
  return [address, town].filter(Boolean).join(", ");
}

const perKWh = /^\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(?:\/|per)\s*kwh\s*$/i;

// formatFee tidies the common "23/kWh" into "₹23 per kWh" and leaves
// anything else as the source wrote it.
export function formatFee(text: string): string {
  const m = perKWh.exec(text);
  return m ? `₹${m[1]} per kWh` : text;
}

export function formatDistance(m: number): string {
  if (m < 1000) return `${Math.round(m / 10) * 10} m`;
  const km = m / 1000;
  return km < 9.95 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`;
}
