"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { BrandMark, isWordmark } from "@/components/brand-mark";
import { formatDate } from "@/lib/format";
import { groupModels, matchCars, plugSummary, type ModelGroup, type Vehicle, type VehicleList } from "@/lib/vehicles";
import { CarCard, num, years } from "./car-card";
import { ArrowLeftIcon, ArrowRightIcon, CheckIcon, CloseIcon, SearchIcon } from "./icons";

// Section labels in the picker.
const label = "mb-2.5 text-xs font-semibold tracking-wide text-muted uppercase";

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

// CarPicker is where a driver picks their car: makes first, as logos, then
// that make's models as cards with each battery or charging version inside.
// Typing skips straight to matching models. It is a modal dialog: the
// browser keeps focus inside it and closes it on Escape.
export function CarPicker({ list, failed, onRetry, current, typeName, onChoose, onRemove, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [make, setMake] = useState<string | null>(null);

  useEffect(() => {
    const d = dialog.current!;
    // The dialog leaves the page as it closes, before the browser would
    // return focus, so put it back on what opened it by hand.
    const opener = document.activeElement as HTMLElement | null;
    d.showModal();
    // With a keyboard, start in the search box; on a phone the keyboard
    // would cover the brands, so focus the heading instead.
    if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) search.current?.focus();
    else heading.current?.focus();
    return () => {
      d.close();
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
    };
  }, []);

  const makes = useMemo(() => {
    const byMake = new Map<string, Set<string>>();
    for (const v of list?.vehicles ?? []) byMake.set(v.make, (byMake.get(v.make) ?? new Set()).add(v.model));
    return [...byMake.entries()].map(([name, models]) => ({ name, models: models.size })).sort((a, b) => a.name.localeCompare(b.name));
  }, [list]);

  const searching = query.trim() !== "";
  const groups = useMemo(() => {
    if (!list) return [];
    if (searching) return groupModels(matchCars(list.vehicles, query));
    if (make) return groupModels(list.vehicles.filter((v) => v.make === make));
    return [];
  }, [list, make, query, searching]);

  const view = searching ? "search" : make ? "make" : "makes";
  const title = view === "make" ? make! : view === "search" ? "Matching cars" : "Choose your car";

  function open(m: string) {
    setMake(m);
    heading.current?.focus({ preventScroll: true });
  }
  function back() {
    setMake(null);
    setQuery("");
    heading.current?.focus({ preventScroll: true });
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="car-picker-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      // A click on the dialog itself, outside its content, is on the backdrop.
      onClick={(e) => e.target === e.currentTarget && onClose()}
      // It sizes to what it shows, between a floor that keeps it from jumping
      // and a ceiling that leaves the map in sight.
      className="m-auto h-dvh max-h-none w-full max-w-none bg-card p-0 text-fg backdrop:bg-(--backdrop) backdrop:backdrop-blur-[3px] open:flex open:flex-col md:h-fit md:max-h-[min(46rem,88dvh)] md:min-h-[26rem] md:w-[min(54rem,calc(100%-3rem))] md:rounded-3xl md:border md:border-border md:shadow-[0_32px_80px_-20px_rgb(0_0_0/0.55)]"
    >
      <header className="shrink-0 border-b border-border px-4 pt-4 pb-3 md:px-6 md:pt-5">
        <div className="flex items-center gap-2">
          {view !== "makes" && (
            <button
              type="button"
              onClick={back}
              aria-label="All makes"
              className="-ml-2 grid size-10 shrink-0 place-items-center rounded-full text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-fg"
            >
              <ArrowLeftIcon />
            </button>
          )}
          <h2
            ref={heading}
            id="car-picker-title"
            tabIndex={-1}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-xl font-semibold tracking-tight outline-none"
          >
            {view === "make" && <BrandMark make={make!} size="md" />}
            {/* A wordmark already says the name; it stays for screen readers. */}
            <span className={`truncate ${view === "make" && isWordmark(make!) ? "sr-only" : ""}`}>{title}</span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-mr-2 grid size-10 shrink-0 place-items-center rounded-full text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-fg"
          >
            <CloseIcon />
          </button>
        </div>
        <label htmlFor="car-search" className="sr-only">
          Search cars
        </label>
        <div className="relative mt-3">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2 text-muted" />
          <input
            ref={search}
            id="car-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={list ? `Search ${list.vehicles.length} cars, e.g. Nexon 45` : "Search cars"}
            autoComplete="off"
            className="h-11 w-full rounded-xl border border-transparent bg-surface-2 pr-3.5 pl-10 text-[15px] transition-colors duration-150 placeholder:text-muted hover:bg-surface-3 focus:border-border focus:bg-card md:text-sm"
          />
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-6 md:py-5">
        {!list && !failed && <p className="text-sm text-muted">Loading cars…</p>}
        {failed && (
          <p className="text-sm" role="alert">
            Couldn’t load the car list.{" "}
            <button type="button" onClick={onRetry} className="font-medium underline underline-offset-4">
              Try again
            </button>
          </p>
        )}

        {list && view === "makes" && (
          <>
            {current && (
              <section aria-labelledby="your-car-label" className="mb-6">
                <h3 id="your-car-label" className={label}>
                  Your car
                </h3>
                <CarCard car={current} typeName={typeName} onRemove={onRemove} />
              </section>
            )}
            <h3 className={label}>{current ? "Choose another" : "Makes"}</h3>
            <ul aria-label="Makes" className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-6">
              {makes.map((m) => (
                <li key={m.name}>
                  <button
                    type="button"
                    onClick={() => open(m.name)}
                    className="flex h-full w-full flex-col items-center gap-2 rounded-2xl bg-surface-2 px-2 pt-4 pb-3 text-center transition-colors duration-150 hover:bg-surface-3"
                  >
                    <span className="flex h-10 items-center">
                      <BrandMark make={m.name} size="lg" />
                    </span>
                    <span className="text-[13px] leading-tight font-medium">{m.name}</span>
                    <span className="text-xs text-muted">
                      {m.models} {m.models === 1 ? "model" : "models"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}

        {list && view !== "makes" && groups.length === 0 && (
          <p className="text-sm text-muted">
            No car matches “{query.trim()}”. Close this and choose plugs instead, or try a shorter search.
          </p>
        )}

        {list && view !== "makes" && groups.length > 0 && (
          <ModelSections groups={groups} showMake={view === "search"} current={current} typeName={typeName} onChoose={onChoose} />
        )}

        {list && (
          <p className="mt-6 text-xs text-muted">Specs from makers’ sites and the motoring press, checked {formatDate(list.checked)}.</p>
        )}
      </div>
    </dialog>
  );
}

// ModelSections lays out model cards: on sale, then older and fleet models.
function ModelSections({
  groups,
  showMake,
  current,
  typeName,
  onChoose,
}: {
  groups: ModelGroup[];
  showMake: boolean;
  current: Vehicle | null;
  typeName: (code: string) => string;
  onChoose: (v: Vehicle) => void;
}) {
  const sections = [
    { label: "On sale", groups: groups.filter((g) => g.onSale) },
    { label: "Older and fleet models", groups: groups.filter((g) => !g.onSale) },
  ].filter((s) => s.groups.length > 0);
  return (
    <>
      {sections.map((s) => (
        <section key={s.label} aria-label={s.label} className="mb-6 last:mb-0">
          {sections.length > 1 && <h3 className={label}>{s.label}</h3>}
          <ul className="grid gap-3 md:grid-cols-2">
            {s.groups.map((g) => (
              <ModelCard key={g.key} group={g} showMake={showMake} current={current} typeName={typeName} onChoose={onChoose} />
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

// ModelCard is one model, with a button for each version that charges
// differently.
function ModelCard({
  group: g,
  showMake,
  current,
  typeName,
  onChoose,
}: {
  group: ModelGroup;
  showMake: boolean;
  current: Vehicle | null;
  typeName: (code: string) => string;
  onChoose: (v: Vehicle) => void;
}) {
  return (
    <li className="rounded-2xl bg-surface-2 p-4">
      {showMake && (
        <p className="mb-1 flex items-center gap-1.5 text-xs text-muted">
          <BrandMark make={g.make} size="sm" />
          {g.make}
        </p>
      )}
      <div className="flex items-baseline justify-between gap-3">
        <h4 className="text-lg leading-tight font-semibold tracking-tight">{g.model}</h4>
        {(g.years || g.fleet) && <span className="shrink-0 text-xs text-muted">{[g.fleet && "Fleet", g.years].filter(Boolean).join(" · ")}</span>}
      </div>
      <ul className="mt-3 space-y-2">
        {g.cars.map((v) => {
          const chosen = current?.id === v.id;
          const label = v.variant || (v.battery_kwh !== null ? `${num(v.battery_kwh)} kWh` : g.model);
          const meta = [
            v.battery_kwh !== null && !label.includes("kWh") && `${num(v.battery_kwh)} kWh`,
            v.range_km !== null && `${num(v.range_km)} km`,
            plugSummary(v, typeName),
          ].filter(Boolean);
          return (
            <li key={v.id}>
              <button
                type="button"
                onClick={() => onChoose(v)}
                aria-pressed={chosen}
                className={`flex w-full items-center gap-3 rounded-xl border bg-card px-3.5 py-2.5 text-left transition-colors duration-150 ${
                  chosen ? "border-fg ring-1 ring-fg" : "border-border hover:border-fg/40"
                }`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-medium">
                    {label}
                    {g.onSale && !v.on_sale && <span className="font-normal text-muted"> · {years(v.years)}</span>}
                  </span>
                  <span className="block text-[13px] text-muted">{meta.join(" · ")}</span>
                </span>
                {chosen ? (
                  <CheckIcon className="size-5 shrink-0 text-ok" />
                ) : (
                  <ArrowRightIcon className="size-4 shrink-0 text-muted" />
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </li>
  );
}
