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

const sourceNames: Record<string, string> = {
  ocm: "Open Charge Map",
  osm: "OpenStreetMap",
  bee: "BEE register",
  delhi: "Delhi EV",
  community: "Community dataset",
  manual: "Voltmap edits",
};

export function formatSource(s: string): string {
  return sourceNames[s] ?? s;
}
