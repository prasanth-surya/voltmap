import { BrandMark } from "@/components/brand-mark";
import { socWindow, carName, type Vehicle } from "@/lib/vehicles";

export const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

// "2021-2023" as 2021–2023; "2024-" as "2024 on".
export const years = (y: string) => (y.endsWith("-") ? `${y.slice(0, -1)} on` : y.replace("-", "–"));

// The guideline behind a plug type taken from India's standard.
const CCS2_GUIDELINE = "https://pmedrive.heavyindustries.gov.in/docs/policy_document/EV%20PCS%20operational%20guidelines_F.pdf";

// CarCard is the chosen car: what it is, then how it charges, in three
// blocks a driver can read at a glance.
export function CarCard({ car: v, typeName, onRemove }: { car: Vehicle; typeName: (code: string) => string; onRemove: () => void }) {
  const kw = (n: number | null) => (n === null ? "" : ` · ${num(n)} kW`);
  const blocks = [
    {
      label: "Fast charging",
      value: v.dc_inlet === null ? "None" : `${typeName(v.dc_inlet)}${kw(v.dc_max_kw)}`,
      detail: v.dc_time_min !== null ? `${socWindow(v.dc_time_window)} in ${num(v.dc_time_min)} min`.trim() : "",
    },
    {
      label: "AC charging",
      value: `${v.ac_inlet === "other" || !v.ac_inlet ? "AC" : typeName(v.ac_inlet)}${kw(v.ac_max_kw)}`,
      detail: v.ac_time_hours !== null ? `${socWindow(v.ac_time_window)} in ${num(v.ac_time_hours)} h`.trim() : "",
    },
    {
      label: "Household socket",
      value: v.portable_15a === null ? "Not stated" : v.portable_15a ? "Yes" : "No",
      detail: v.portable_15a ? "15 A, with the portable charger" : "",
    },
  ];

  return (
    <div className="rounded-2xl bg-surface-2 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm text-muted">
            <BrandMark make={v.make} size="sm" />
            {v.make}
          </p>
          <p className="mt-1 text-xl leading-tight font-semibold tracking-tight">{carName(v)}</p>
          <p className="mt-1 text-sm text-muted">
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
          className="h-9 shrink-0 rounded-full border border-border bg-card px-3.5 text-sm font-medium transition-colors duration-150 hover:border-fg/40"
        >
          Remove
        </button>
      </div>
      <dl className="mt-4 grid gap-2 sm:grid-cols-3">
        {blocks.map((b) => (
          <div key={b.label} className="rounded-xl bg-card px-3.5 py-3">
            <dt className="text-xs text-muted">{b.label}</dt>
            <dd className="mt-0.5 text-[15px] font-semibold">{b.value}</dd>
            {b.detail && <dd className="text-xs text-muted">{b.detail}</dd>}
          </div>
        ))}
      </dl>
      {v.plug_inferred && (
        <p className="mt-3 text-xs text-muted">
          The maker doesn’t name the plug.{" "}
          <a href={CCS2_GUIDELINE} target="_blank" rel="noreferrer" className="underline decoration-muted/40 underline-offset-2 hover:text-fg">
            CCS2 is India’s fast-charging standard for cars
          </a>
          .
        </p>
      )}
    </div>
  );
}
