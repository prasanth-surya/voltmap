"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { defaultFilters, hasFilters, POWER_STEPS, type Filters } from "@/lib/filters";
import { formatCount, formatDistance } from "@/lib/format";
import type { Operator } from "@/lib/types";
import { carName, type Vehicle } from "@/lib/vehicles";
import { ArrowRightIcon, CarIcon, CheckIcon, ChevronDownIcon, CloseIcon, ListIcon, SlidersIcon } from "./icons";

export type LoadState = "loading" | "ready" | "error";

// Every plug a station can list, for drivers who choose plugs rather than
// a car.
const PLUGS = [
  { code: "ccs2", label: "CCS2" },
  { code: "type2", label: "Type 2" },
  { code: "bharat_ac001", label: "Bharat AC" },
  { code: "bharat_dc001", label: "Bharat DC" },
  { code: "chademo", label: "CHAdeMO" },
  { code: "gbt_dc", label: "GB/T" },
  { code: "socket_15a", label: "15 A socket" },
];
const plugLabel = (code: string) => PLUGS.find((p) => p.code === code)?.label ?? code;

// The car's logo comes with the logo set, loaded only once a car is chosen.
const BrandMark = dynamic(() => import("@/components/brand-mark").then((m) => m.BrandMark), {
  ssr: false,
  loading: () => <CarIcon className="size-6 text-muted" />,
});

type Props = {
  filters: Filters;
  onChange: (f: Filters) => void;
  operators: Operator[];
  total: number;
  inView: number;
  working: number; // confirmed working, in India and in view
  workingInView: number;
  nearest: { slug: string; metres: number } | null; // set when nothing is in view
  onShowNearest: () => void;
  state: LoadState;
  onRetry: () => void;
  onList: () => void;
  car: Vehicle | null; // the driver's car, which decides the plugs
  onCar: () => void; // open the car picker
};

const control = "h-10 md:h-8 text-[15px] md:text-[13px]";
const chip = `inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 font-medium transition-colors duration-150 md:px-3 ${control}`;
const chipOff = "border-transparent bg-surface-2 text-fg hover:bg-surface-3";
const chipOn = "border-fg bg-fg text-bg";

// FilterBar is the card over the map: what is shown and for which car. The
// car comes first, as it decides the plugs; working-only and power sit in
// one row; plugs and operator, used less, fold under Filters.
export function FilterBar({
  filters,
  onChange,
  operators,
  total,
  inView,
  working,
  workingInView,
  nearest,
  onShowNearest,
  state,
  onRetry,
  onList,
  car,
  onCar,
}: Props) {
  const [more, setMore] = useState(false);
  const folded = (filters.operator ? 1 : 0) + (car ? 0 : filters.types.length);

  const toggleType = (code: string) =>
    onChange({
      ...filters,
      types: filters.types.includes(code) ? filters.types.filter((t) => t !== code) : [...filters.types, code],
    });

  return (
    <section
      aria-label="Find a charger"
      className="pointer-events-auto w-full rounded-2xl border border-border bg-card pb-3 shadow-[0_6px_24px_-8px_rgb(15_23_42/0.25)] md:w-[28rem]"
    >
      <header className="flex items-start justify-between gap-3 px-4 pt-3">
        <div className="min-w-0">
          <h1 className="text-base leading-tight font-semibold tracking-tight">Voltmap</h1>
          <Summary
            filters={filters}
            total={total}
            inView={inView}
            working={working}
            workingInView={workingInView}
            nearest={nearest}
            state={state}
            onRetry={onRetry}
            onClear={() => onChange(defaultFilters)}
            onShowNearest={onShowNearest}
          />
        </div>
        <button
          type="button"
          onClick={onList}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-surface-2 px-3 font-medium transition-colors duration-150 hover:bg-surface-3 ${control}`}
        >
          <ListIcon className="size-[18px] md:size-4" />
          List
        </button>
      </header>

      <div className="mt-3 px-4">
        {car ? (
          <div className="flex items-center gap-1 rounded-xl bg-surface-2 p-1">
            <button
              type="button"
              onClick={onCar}
              aria-label={`Your car: ${car.make} ${carName(car)}. Change`}
              className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-1.5 py-1 text-left transition-colors duration-150 hover:bg-surface-3"
            >
              <span className="flex h-9 w-14 shrink-0 items-center justify-center text-fg">
                <BrandMark make={car.make} size="md" />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[15px] leading-tight font-semibold md:text-sm">{carName(car)}</span>
                <span className="block truncate text-[13px] text-muted md:text-xs">
                  {car.make} · fits {car.plugs.map(plugLabel).join(", ")}
                </span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => onChange({ ...filters, car: "", types: [] })}
              aria-label="Remove your car"
              className="grid size-10 shrink-0 place-items-center rounded-lg text-muted transition-colors duration-150 hover:bg-surface-3 hover:text-fg md:size-9"
            >
              <CloseIcon className="size-[18px]" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onCar}
            className="flex w-full items-center gap-3 rounded-xl bg-surface-2 px-2.5 py-2 text-left transition-colors duration-150 hover:bg-surface-3"
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-raised text-fg shadow-sm">
              <CarIcon className="size-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] leading-tight font-semibold md:text-sm">Choose your car</span>
              <span className="block text-[13px] text-muted md:text-xs">See only the chargers it can use</span>
            </span>
            <ArrowRightIcon className="size-4 shrink-0 text-muted" />
          </button>
        )}
      </div>

      {/* One row on a wide screen. On a phone, Working and Filters share a
          row and the power steps take the full width below. */}
      <div className="mt-2.5 flex flex-wrap items-center gap-2 px-4">
        <button
          type="button"
          aria-pressed={filters.working}
          onClick={() => onChange({ ...filters, working: !filters.working })}
          className={`${chip} ${filters.working ? chipOn : chipOff}`}
        >
          <CheckIcon className="size-4" />
          Working
        </button>
        <div
          role="group"
          aria-label="Minimum power"
          className={`flex rounded-full bg-track p-0.5 shadow-(--field-inset) max-md:order-last max-md:w-full ${control}`}
        >
          {POWER_STEPS.map((kw) => {
            const on = filters.minKw === kw;
            return (
              <button
                key={kw}
                type="button"
                aria-pressed={on}
                onClick={() => onChange({ ...filters, minKw: kw })}
                className={`rounded-full px-2.5 whitespace-nowrap tabular-nums transition-colors duration-150 max-md:flex-1 md:px-2 ${
                  on ? "bg-raised font-medium text-fg shadow-sm" : "text-muted hover:text-fg"
                }`}
              >
                {kw === 0 ? "Any kW" : `${kw}+`}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          aria-expanded={more}
          aria-controls="more-filters"
          onClick={() => setMore((m) => !m)}
          className={`${chip} ${more ? "border-transparent bg-surface-3 text-fg" : chipOff}`}
        >
          <SlidersIcon className="size-4" />
          Filters
          {folded > 0 && (
            <span className="grid min-w-5 place-items-center rounded-full bg-fg px-1 text-[11px] leading-5 font-semibold text-bg tabular-nums">
              {folded}
            </span>
          )}
        </button>
      </div>

      {more && (
        <div id="more-filters" className="mx-4 mt-3 space-y-3 border-t border-border pt-3">
          {car ? (
            <p className="text-[13px] text-muted md:text-xs">Plugs come from your car. Remove it to choose plugs yourself.</p>
          ) : (
            <div role="group" aria-labelledby="plug-label">
              <p id="plug-label" className="mb-1.5 text-[13px] font-medium text-muted md:text-xs">
                Plug
              </p>
              <div className="flex flex-wrap gap-1.5">
                {PLUGS.map((t) => {
                  const on = filters.types.includes(t.code);
                  return (
                    <button key={t.code} type="button" aria-pressed={on} onClick={() => toggleType(t.code)} className={`${chip} ${on ? chipOn : chipOff}`}>
                      {t.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <div>
            <label htmlFor="operator" className="mb-1.5 block text-[13px] font-medium text-muted md:text-xs">
              Operator
            </label>
            <div className="relative">
              <select
                id="operator"
                value={filters.operator}
                onChange={(e) => onChange({ ...filters, operator: e.target.value })}
                className={`field w-full appearance-none rounded-lg pr-9 pl-3 text-fg ${control}`}
              >
                <option value="">All operators</option>
                {operators
                  .filter((o) => o.stations > 0)
                  .map((o) => (
                    <option key={o.slug} value={o.slug}>
                      {o.name} ({formatCount(o.stations)})
                    </option>
                  ))}
              </select>
              <ChevronDownIcon className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted" />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function Summary({
  filters,
  total,
  inView,
  working,
  workingInView,
  nearest,
  state,
  onRetry,
  onClear,
  onShowNearest,
}: {
  filters: Filters;
  total: number;
  inView: number;
  working: number;
  workingInView: number;
  nearest: { metres: number } | null;
  state: LoadState;
  onRetry: () => void;
  onClear: () => void;
  onShowNearest: () => void;
}) {
  const line = "mt-0.5 text-[13px] text-muted";
  const action = "font-medium text-fg underline decoration-fg/30 underline-offset-4 hover:decoration-fg";
  if (state === "error") {
    return (
      <p className={`${line} text-bad`} role="alert">
        Couldn’t load stations.{" "}
        <button type="button" onClick={onRetry} className={action}>
          Try again
        </button>
      </p>
    );
  }
  if (state === "loading") {
    return (
      <p className={line} aria-live="polite">
        Loading stations…
      </p>
    );
  }
  if (total === 0 && hasFilters(filters)) {
    return (
      <p className={line} aria-live="polite">
        No station matches.{" "}
        <button type="button" onClick={onClear} className={action}>
          Clear filters
        </button>
      </p>
    );
  }
  const clear = hasFilters(filters) && (
    <>
      {" · "}
      <button type="button" onClick={onClear} className={action}>
        Clear
      </button>
    </>
  );
  if (inView === 0 && nearest) {
    return (
      <p className={`${line} tabular-nums`} aria-live="polite">
        None here · nearest {formatDistance(nearest.metres)}
        {" · "}
        <button type="button" onClick={onShowNearest} className={action}>
          Show
        </button>
        {clear}
      </p>
    );
  }
  return (
    <p className={`${line} tabular-nums`} aria-live="polite">
      {filters.working
        ? inView === total
          ? `${formatCount(total)} confirmed working`
          : `${formatCount(inView)} here · ${formatCount(total)} in India`
        : inView === total
          ? `${formatCount(total)} stations · ${formatCount(working)} confirmed working`
          : `${formatCount(inView)} here · ${formatCount(workingInView)} confirmed working`}
      {clear}
    </p>
  );
}
