import { BrandMark } from "@/components/brand-mark";
import { socWindow, carName, type Vehicle } from "@/lib/vehicles";

export const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

// "2021-2023" as 2021–2023; "2024-" as "2024 on".
export const years = (y: string) => (y.endsWith("-") ? `${y.slice(0, -1)} on` : y.replace("-", "–"));

// A source's publisher, without the detail in brackets: "Tata.ev
// (brochure, Oct 2026)" is listed as Tata.ev.
const publisherName = (p: string) => p.split(" (")[0].trim();

// The guideline behind a plug type taken from India's standard, linked from
// the note rather than listed as a source for the car.
const CCS2_GUIDELINE = "https://pmedrive.heavyindustries.gov.in/docs/policy_document/EV%20PCS%20operational%20guidelines_F.pdf";

// CarCard is the chosen car's charging details, with where each came from.
export function CarCard({ car: v, typeName, onRemove }: { car: Vehicle; typeName: (code: string) => string; onRemove: () => void }) {
  const fast =
    v.dc_inlet === null
      ? "No fast charging"
      : [
          `${typeName(v.dc_inlet)}${v.dc_max_kw !== null ? `, up to ${num(v.dc_max_kw)} kW` : ""}`,
          v.dc_time_min !== null && `${socWindow(v.dc_time_window)} in ${num(v.dc_time_min)} min`.trim(),
        ]
          .filter(Boolean)
          .join(" · ");
  const ac = [
    `${v.ac_inlet === "other" ? "AC" : typeName(v.ac_inlet)}${v.ac_max_kw !== null ? `, up to ${num(v.ac_max_kw)} kW` : ""}`,
    v.ac_time_hours !== null && `${socWindow(v.ac_time_window)} in ${num(v.ac_time_hours)} h`.trim(),
  ]
    .filter(Boolean)
    .join(" · ");
  // Each publisher once, linked to its first source.
  const publishers: [string, string][] = [];
  for (const s of v.sources) {
    const name = publisherName(s.publisher);
    if (s.url !== CCS2_GUIDELINE && !publishers.some(([n]) => n === name)) publishers.push([name, s.url]);
  }

  return (
    <div className="rounded-2xl bg-surface-2 px-4 py-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-xs text-muted">
            <BrandMark make={v.make} size="sm" />
            {v.make}
          </p>
          <p className="mt-1 text-lg leading-tight font-semibold tracking-tight">{carName(v)}</p>
          {v.trims && <p className="text-xs text-muted">{v.trims}</p>}
          <p className="mt-0.5 text-sm text-muted">
            {[
              v.battery_kwh !== null && `${num(v.battery_kwh)} kWh`,
              v.range_km !== null && `${num(v.range_km)} km${v.range_cycle ? ` (${v.range_cycle})` : ""}`,
              v.on_sale ? null : years(v.years),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <button
          type="button"
          onClick={onRemove}
          className="shrink-0 text-sm font-medium underline decoration-fg/30 underline-offset-4 hover:decoration-fg"
        >
          Remove
        </button>
      </div>
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        <dt className="text-muted">Fast</dt>
        <dd>{fast}</dd>
        <dt className="text-muted">AC</dt>
        <dd>{ac}</dd>
        <dt className="text-muted">15 A socket</dt>
        <dd>{v.portable_15a === null ? "Not stated" : v.portable_15a ? "Yes, with the portable charger" : "No"}</dd>
        <dt className="text-muted">Source</dt>
        <dd>
          {publishers.map(([publisher, url], i) => (
            <span key={url}>
              {i > 0 && ", "}
              <a href={url} target="_blank" rel="noreferrer" className="underline decoration-fg/30 underline-offset-4 hover:decoration-fg">
                {publisher}
              </a>
            </span>
          ))}
        </dd>
      </dl>
      {v.plug_inferred && (
        <p className="mt-2 text-xs text-muted">
          The maker doesn’t name the plug.{" "}
          <a href={CCS2_GUIDELINE} target="_blank" rel="noreferrer" className="underline decoration-muted/40 underline-offset-2 hover:text-fg">
            CCS2 is India’s fast-charging standard for cars
          </a>
          .
        </p>
      )}
      {v.confidence !== "high" && (
        <p className="mt-2 text-xs text-muted">
          {v.confidence === "low"
            ? "Sources disagree on some of these figures."
            : "Some of these figures come from the press, not the maker."}
        </p>
      )}
    </div>
  );
}
