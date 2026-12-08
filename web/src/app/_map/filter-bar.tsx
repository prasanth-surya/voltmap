"use client";

import { useState } from "react";
import { emptyFilters, hasFilters, POWER_STEPS, type Filters } from "@/lib/filters";
import { formatCount, formatDistance } from "@/lib/format";
import type { Operator } from "@/lib/types";
import { carName, type Vehicle } from "@/lib/vehicles";
import { CarIcon, CheckIcon, ListIcon } from "./icons";

export type LoadState = "loading" | "ready" | "error";

// Plugs most stations have stay in view; the rest fold away on a phone.
const COMMON_TYPES = [
  { code: "ccs2", label: "CCS2" },
  { code: "type2", label: "Type 2" },
  { code: "bharat_ac001", label: "Bharat AC" },
  { code: "bharat_dc001", label: "Bharat DC" },
];
const RARE_TYPES = [
  { code: "chademo", label: "CHAdeMO" },
  { code: "gbt_dc", label: "GB/T" },
  { code: "socket_15a", label: "15 A socket" },
];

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
  onCar: () => void; // open the car panel
};

const chip =
  "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[15px] font-medium transition-colors duration-150 md:h-8 md:px-3 md:text-[13px]";
const chipOff = "border-border bg-card text-fg hover:border-fg/30";
const chipOn = "border-fg bg-fg text-bg";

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
  // On a phone, rare plugs, power and operator fold away so the map keeps
  // its room.
  const [more, setMore] = useState(false);
  const folded =
    (filters.minKw ? 1 : 0) +
    (filters.operator ? 1 : 0) +
    (car ? 0 : filters.types.filter((t) => RARE_TYPES.some((r) => r.code === t)).length);

  const toggleType = (code: string) =>
    onChange({
      ...filters,
      types: filters.types.includes(code) ? filters.types.filter((t) => t !== code) : [...filters.types, code],
    });

  const typeChip = (t: { code: string; label: string }) => {
    const on = filters.types.includes(t.code);
    return (
      <button key={t.code} type="button" aria-pressed={on} onClick={() => toggleType(t.code)} className={`${chip} ${on ? chipOn : chipOff}`}>
        {t.label}
      </button>
    );
  };

  return (
    <section
      aria-label="Find a charger"
      className="pointer-events-auto w-full rounded-2xl border border-border bg-card shadow-[0_6px_24px_-8px_rgb(15_23_42/0.25)] md:w-[27rem]"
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
            onClear={() => onChange(emptyFilters)}
            onShowNearest={onShowNearest}
          />
        </div>
        <button
          type="button"
          onClick={onList}
          className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-border px-3 text-[15px] font-medium transition-colors duration-150 hover:bg-surface-2 md:h-8 md:text-[13px]"
        >
          <ListIcon className="size-[18px] md:size-4" />
          List
        </button>
      </header>

      <div className="relative mt-3">
        <div className="flex gap-1.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] max-md:[mask-image:linear-gradient(to_right,black_calc(100%-2rem),transparent)] md:flex-wrap md:overflow-visible">
          <button type="button" onClick={onCar} className={`${chip} ${car ? chipOn : chipOff}`}>
            <CarIcon className="size-[18px] md:size-4" />
            {car ? carName(car) : "Your car"}
          </button>
          <button
            type="button"
            aria-pressed={filters.working}
            onClick={() => onChange({ ...filters, working: !filters.working })}
            className={`${chip} ${filters.working ? chipOn : chipOff}`}
          >
            <CheckIcon className="size-4" />
            Working
          </button>
          {/* A car decides the plugs, so the plug chips step aside. */}
          {!car && (
            <>
              <span className="mx-0.5 w-px shrink-0 self-stretch bg-border" aria-hidden="true" />
              <div role="group" aria-label="Plug" className="contents">
                {COMMON_TYPES.map(typeChip)}
                <span className="contents max-md:hidden">{RARE_TYPES.map(typeChip)}</span>
              </div>
            </>
          )}
          <button
            type="button"
            aria-expanded={more}
            aria-controls="more-filters"
            onClick={() => setMore((m) => !m)}
            className={`${chip} md:hidden ${more || folded ? "border-fg/40 bg-surface-2 text-fg" : chipOff}`}
          >
            More filters{folded > 0 && <span className="text-muted">· {folded}</span>}
          </button>
          <span className="w-4 shrink-0 md:hidden" aria-hidden="true" />
        </div>
      </div>

      <div id="more-filters" className={`flex-wrap items-center gap-2 px-4 pt-2 md:flex ${more ? "flex" : "hidden"}`}>
        {!car && (
          <div role="group" aria-label="More plugs" className="flex w-full flex-wrap gap-1.5 md:hidden">
            {RARE_TYPES.map(typeChip)}
          </div>
        )}
        <div role="group" aria-label="Minimum power" className="flex h-10 flex-1 rounded-lg bg-surface-2 p-0.5 md:h-8 md:flex-none">
          {POWER_STEPS.map((kw) => {
            const on = filters.minKw === kw;
            return (
              <button
                key={kw}
                type="button"
                aria-pressed={on}
                onClick={() => onChange({ ...filters, minKw: kw })}
                className={`flex-1 rounded-md px-2.5 text-[15px] whitespace-nowrap tabular-nums transition-colors duration-150 md:text-[13px] ${
                  on ? "bg-card font-medium text-fg shadow-sm" : "text-muted hover:text-fg"
                }`}
              >
                {kw === 0 ? "Any kW" : `${kw}+`}
              </button>
            );
          })}
        </div>
        <label className="sr-only" htmlFor="operator">
          Operator
        </label>
        <select
          id="operator"
          value={filters.operator}
          onChange={(e) => onChange({ ...filters, operator: e.target.value })}
          className="h-10 min-w-36 flex-1 rounded-lg border border-border bg-card px-2 text-[15px] text-fg md:h-8 md:text-[13px]"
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
      </div>
      <div className="h-3.5" aria-hidden="true" />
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
          ? `${formatCount(total)} stations`
          : `${formatCount(inView)} here · ${formatCount(total)} in India`
        : inView === total
          ? `${formatCount(total)} stations · ${formatCount(working)} confirmed working`
          : `${formatCount(inView)} here · ${formatCount(workingInView)} confirmed working`}
      {clear}
    </p>
  );
}
