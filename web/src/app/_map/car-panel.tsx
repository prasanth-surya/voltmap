"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { formatDate } from "@/lib/format";
import { carName, plugSummary, socWindow, type Vehicle, type VehicleList } from "@/lib/vehicles";
import { CheckIcon, CloseIcon } from "./icons";
import { sheet } from "./station-panel";

type Props = {
  list: VehicleList | null; // null while loading
  failed: boolean;
  onRetry: () => void;
  current: Vehicle | null;
  typeName: (code: string) => string;
  onChoose: (v: Vehicle) => void;
  onRemove: () => void;
  onClose: () => void;
};

const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

// "2021-2023" as 2021–2023; "2024-" as "2024 on".
const years = (y: string) => (y.endsWith("-") ? `${y.slice(0, -1)} on` : y.replace("-", "–"));

// A source's publisher, without the detail in brackets: "Tata.ev
// (brochure, Oct 2026)" is listed as Tata.ev.
const publisherName = (p: string) => p.split(" (")[0].trim();

// The guideline behind a plug type taken from India's standard, linked from
// the note rather than listed as a source for the car.
const CCS2_GUIDELINE = "https://pmedrive.heavyindustries.gov.in/docs/policy_document/EV%20PCS%20operational%20guidelines_F.pdf";

// CarPanel is where a driver picks their car. The map then shows only the
// chargers it can use, and each station says how fast it charges there.
export function CarPanel({ list, failed, onRetry, current, typeName, onChoose, onRemove, onClose }: Props) {
  const [query, setQuery] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const search = useRef<HTMLInputElement>(null);

  // With a keyboard, start in the search box: typing a model is the quick
  // way in. On a phone the keyboard would cover the list, so focus goes to
  // the heading instead.
  useEffect(() => {
    if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) search.current?.focus({ preventScroll: true });
    else heading.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Makers in alphabetical order; in each, cars on sale before older ones.
  const groups = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const match = (v: Vehicle) => {
      const text = `${v.make} ${v.model} ${v.variant}`.toLowerCase();
      return words.every((w) => text.includes(w));
    };
    const byMake = new Map<string, Vehicle[]>();
    for (const v of list?.vehicles ?? []) {
      if (!match(v)) continue;
      byMake.set(v.make, [...(byMake.get(v.make) ?? []), v]);
    }
    return [...byMake.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([make, cars]) => ({
        make,
        cars: cars.sort((a, b) => Number(b.on_sale) - Number(a.on_sale) || carName(a).localeCompare(carName(b), "en", { numeric: true })),
      }));
  }, [list, query]);

  return (
    <aside aria-label="Your car" className={sheet}>
      <div className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-border md:hidden" aria-hidden="true" />
      <div className="flex items-start justify-between gap-3 px-5 pt-3 md:pt-5">
        <div>
          <h2 ref={heading} tabIndex={-1} className="text-lg font-semibold tracking-tight outline-none">
            Your car
          </h2>
          <p className="mt-0.5 text-sm text-muted">The map shows only chargers it can use, and how fast it charges at each.</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="-mt-1 -mr-2.5 grid size-10 shrink-0 place-items-center rounded-full text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-fg"
        >
          <CloseIcon />
        </button>
      </div>

      <div className="mt-3 overflow-y-auto overscroll-contain pb-4">
        {current && <CarCard car={current} typeName={typeName} onRemove={onRemove} />}

        <div className="sticky top-0 z-10 bg-card px-5 pt-3 pb-2">
          <label htmlFor="car-search" className="sr-only">
            Search cars
          </label>
          <input
            ref={search}
            id="car-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={list ? `Search ${list.vehicles.length} cars` : "Search cars"}
            autoComplete="off"
            className="h-11 w-full rounded-xl border border-border bg-card px-3.5 text-[15px] placeholder:text-muted md:h-10 md:text-sm"
          />
        </div>

        {!list && !failed && <p className="px-5 py-3 text-sm text-muted">Loading cars…</p>}
        {failed && (
          <p className="px-5 py-3 text-sm" role="alert">
            Couldn’t load the car list.{" "}
            <button type="button" onClick={onRetry} className="font-medium underline underline-offset-4">
              Try again
            </button>
          </p>
        )}
        {list && groups.length === 0 && (
          <p className="px-5 py-3 text-sm text-muted">No car matches “{query}”. Close this and choose plugs instead.</p>
        )}

        {groups.map(({ make, cars }) => (
          <section key={make} aria-label={make} className="px-2">
            <h3 className="px-3 pt-3 pb-1 text-xs font-semibold tracking-wide text-muted uppercase">{make}</h3>
            <ul>
              {cars.map((v) => {
                const chosen = current?.id === v.id;
                return (
                  <li key={v.id}>
                    <button
                      type="button"
                      onClick={() => onChoose(v)}
                      aria-pressed={chosen}
                      className="flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors duration-150 hover:bg-surface-2"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block text-[15px] font-medium md:text-sm">
                          {carName(v)}
                          {(!v.on_sale || v.fleet_only) && (
                            <span className="font-normal text-muted">
                              {" "}
                              · {[v.fleet_only && "Fleet", !v.on_sale && years(v.years)].filter(Boolean).join(", ")}
                            </span>
                          )}
                        </span>
                        <span className="block text-[13px] text-muted">
                          {[v.battery_kwh !== null && !v.variant.includes("kWh") && `${num(v.battery_kwh)} kWh`, plugSummary(v, typeName)]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </span>
                      {chosen && <CheckIcon className="mt-0.5 size-5 shrink-0 text-ok" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}

        {list && (
          <p className="px-5 pt-4 text-xs text-muted">
            Plugs and charging speeds come from each maker’s site, or the motoring press where the maker gives none. Checked{" "}
            {formatDate(list.checked)}.
          </p>
        )}
      </div>
    </aside>
  );
}

// CarCard is the chosen car's charging details, with where each came from.
function CarCard({ car: v, typeName, onRemove }: { car: Vehicle; typeName: (code: string) => string; onRemove: () => void }) {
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
    <div className="mx-5 rounded-xl bg-surface-2 px-4 py-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-muted">{v.make}</p>
          <p className="font-semibold">{carName(v)}</p>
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
