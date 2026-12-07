"use client";

import { useState } from "react";
import { FILTER_TYPES } from "@/lib/connectors";
import { emptyFilters, hasFilters, POWER_STEPS, type Filters } from "@/lib/filters";
import { formatCount } from "@/lib/format";
import type { Operator } from "@/lib/types";

export type LoadState = "loading" | "ready" | "error";

type Props = {
  filters: Filters;
  onChange: (f: Filters) => void;
  operators: Operator[];
  count: number;
  state: LoadState;
  onRetry: () => void;
};

export function FilterBar({ filters, onChange, operators, count, state, onRetry }: Props) {
  // On a phone, power and operator fold away so the map keeps its room.
  const [more, setMore] = useState(false);
  const moreActive = (filters.minKw ? 1 : 0) + (filters.operator ? 1 : 0);
  const toggleType = (code: string) =>
    onChange({
      ...filters,
      types: filters.types.includes(code)
        ? filters.types.filter((t) => t !== code)
        : [...filters.types, code],
    });

  return (
    <section
      aria-label="Filter chargers"
      className="pointer-events-auto w-full rounded-2xl border border-border bg-card shadow-[0_6px_24px_-8px_rgb(15_23_42/0.25)] md:w-[27rem]"
    >
      <header className="flex items-baseline justify-between gap-3 px-4 pt-3.5">
        <h1 className="text-[15px] font-semibold tracking-tight">Voltmap</h1>
        <Summary filters={filters} count={count} state={state} onRetry={onRetry} onClear={() => onChange(emptyFilters)} />
      </header>

      <div
        className="mt-3 flex gap-1.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:flex-wrap md:overflow-visible"
        role="group"
        aria-label="Connector"
      >
        <button
          type="button"
          aria-expanded={more}
          aria-controls="more-filters"
          onClick={() => setMore((m) => !m)}
          className={`h-8 shrink-0 rounded-full border px-3 text-[13px] font-medium transition-colors duration-150 md:hidden ${
            more || moreActive ? "border-fg/40 bg-surface-2 text-fg" : "border-border bg-card text-fg"
          }`}
        >
          More{moreActive > 0 && <span className="text-muted"> · {moreActive}</span>}
        </button>
        <button
          type="button"
          aria-pressed={filters.working}
          onClick={() => onChange({ ...filters, working: !filters.working })}
          className={`h-8 shrink-0 rounded-full border px-3 text-[13px] font-medium transition-colors duration-150 ${
            filters.working ? "border-ok bg-ok text-white dark:text-bg" : "border-border bg-card text-fg hover:border-fg/30"
          }`}
        >
          Working
        </button>
        {FILTER_TYPES.map((t) => {
          const on = filters.types.includes(t.code);
          return (
            <button
              key={t.code}
              type="button"
              aria-pressed={on}
              onClick={() => toggleType(t.code)}
              className={`h-8 shrink-0 rounded-full border px-3 text-[13px] font-medium transition-colors duration-150 ${
                on
                  ? "border-accent bg-accent text-accent-fg"
                  : "border-border bg-card text-fg hover:border-fg/30"
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      <div
        id="more-filters"
        className={`flex-wrap items-center gap-2 px-4 pt-2 md:flex ${more ? "flex" : "hidden"}`}
      >
        <div
          role="radiogroup"
          aria-label="Minimum power"
          className="flex h-8 flex-1 rounded-lg bg-surface-2 p-0.5 md:flex-none"
        >
          {POWER_STEPS.map((kw) => {
            const on = filters.minKw === kw;
            return (
              <button
                key={kw}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => onChange({ ...filters, minKw: kw })}
                className={`flex-1 rounded-md px-2.5 text-[13px] whitespace-nowrap tabular-nums transition-colors duration-150 ${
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
          className="h-8 min-w-36 flex-1 rounded-lg border border-border bg-card px-2 text-[13px] text-fg"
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
  count,
  state,
  onRetry,
  onClear,
}: {
  filters: Filters;
  count: number;
  state: LoadState;
  onRetry: () => void;
  onClear: () => void;
}) {
  const action = "text-[13px] font-medium text-accent underline-offset-4 hover:underline";
  if (state === "error") {
    return (
      <p className="text-[13px] text-bad" role="alert">
        Couldn’t load chargers.{" "}
        <button type="button" onClick={onRetry} className={action}>
          Try again
        </button>
      </p>
    );
  }
  if (state === "loading") {
    return (
      <p className="text-[13px] text-muted" aria-live="polite">
        Loading chargers…
      </p>
    );
  }
  if (count === 0 && hasFilters(filters)) {
    return (
      <p className="text-[13px] text-muted" aria-live="polite">
        None match.{" "}
        <button type="button" onClick={onClear} className={action}>
          Clear filters
        </button>
      </p>
    );
  }
  return (
    <p className="text-[13px] tabular-nums text-muted" aria-live="polite">
      {formatCount(count)} chargers
      {hasFilters(filters) && (
        <>
          {" · "}
          <button type="button" onClick={onClear} className={action}>
            Clear
          </button>
        </>
      )}
    </p>
  );
}
