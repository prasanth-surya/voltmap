"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchConnectorTypes, fetchOperators, fetchPoints, fetchVehicles } from "@/lib/browser-api";
import { emptyFilters, filtersToParams, parseFilters, pointsQuery, type Filters } from "@/lib/filters";
import { nearestPoint } from "@/lib/geo";
import type { ConnectorType, Operator, Point } from "@/lib/types";
import { rememberCar, rememberedCar, type Vehicle, type VehicleList } from "@/lib/vehicles";
import { CarPanel } from "./car-panel";
import { FilterBar, type LoadState } from "./filter-bar";
import { Legend } from "./legend";
import { MapCanvas, type View } from "./map-canvas";
import { NearbyList, type Origin } from "./nearby-list";
import { StationPanel } from "./station-panel";

// Filters and the open station live in the query string so a view can be
// shared; the map position lives in the hash, written by MapLibre.
function writeURL(params: URLSearchParams, push = false) {
  const qs = params.toString();
  const url = `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`;
  if (push) window.history.pushState(null, "", url);
  else window.history.replaceState(null, "", url);
}

export function MapApp() {
  const params = useSearchParams();
  const filters = useMemo(() => parseFilters(new URLSearchParams(params.toString())), [params]);
  const selected = params.get("station");

  const [attempt, setAttempt] = useState(0);
  // The last finished request. Its key tells whether it answers the
  // current filters; until a new one lands the old pins stay on the map.
  const [result, setResult] = useState<{ key: string; points: Point[]; failed: boolean }>({
    key: "",
    points: [],
    failed: false,
  });
  const [operators, setOperators] = useState<Operator[]>([]);
  const [connectorTypes, setConnectorTypes] = useState<ConnectorType[]>([]);
  const [view, setView] = useState<View | null>(null);
  const [located, setLocated] = useState<{ lat: number; lon: number } | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const [carOpen, setCarOpen] = useState(false);
  const [cars, setCars] = useState<{ list: VehicleList | null; failed: boolean }>({ list: null, failed: false });
  const [carAttempt, setCarAttempt] = useState(0);

  const query = pointsQuery(filters);
  const key = `${query}#${attempt}`;
  useEffect(() => {
    const ctrl = new AbortController();
    fetchPoints(parseFilters(new URLSearchParams(query)), ctrl.signal)
      .then((points) => setResult({ key, points, failed: false }))
      .catch(() => {
        if (!ctrl.signal.aborted) setResult((r) => ({ ...r, key, failed: true }));
      });
    return () => ctrl.abort();
  }, [query, key]);

  useEffect(() => {
    fetchOperators().then(setOperators, () => {});
    fetchConnectorTypes().then(setConnectorTypes, () => {});
  }, []);

  // The car list is about 60 KB, so it loads only for a driver who has a
  // car or is choosing one.
  const wantCars = carOpen || filters.car !== "";
  useEffect(() => {
    if (cars.list || !(wantCars || rememberedCar())) return;
    let live = true;
    fetchVehicles().then(
      (list) => live && setCars({ list, failed: false }),
      () => live && setCars({ list: null, failed: true }),
    );
    return () => {
      live = false;
    };
  }, [wantCars, carAttempt, cars.list]);
  const car = cars.list?.vehicles.find((v) => v.id === filters.car) ?? null;
  const typeName = useCallback((code: string) => connectorTypes.find((t) => t.code === code)?.name ?? code, [connectorTypes]);

  const state: LoadState = result.key !== key ? "loading" : result.failed ? "error" : "ready";
  const points = result.points;
  // Stations in view, and how many of all and of those are confirmed
  // working: the number that says how much of the map can be trusted.
  const { inView, working, workingInView } = useMemo(() => {
    const seen = view
      ? points.filter(([, lon, lat]) => lon >= view.west && lon <= view.east && lat >= view.south && lat <= view.north)
      : points;
    const isWorking = (p: Point) => p[3] === "w";
    return { inView: seen.length, working: points.filter(isWorking).length, workingInView: seen.filter(isWorking).length };
  }, [points, view]);
  // With nothing in view, the summary points to the closest match instead.
  const nearest = useMemo(
    () => (view && inView === 0 ? nearestPoint(points, view.lat, view.lon) : null),
    [points, view, inView],
  );

  // The car is remembered for the next visit until the driver removes it
  // or clears the filters.
  const changeFilters = useCallback((f: Filters) => {
    if (!f.car) rememberCar(null);
    writeURL(filtersToParams(f, new URLSearchParams(window.location.search)));
  }, []);
  const chooseCar = useCallback(
    (v: Vehicle) => {
      rememberCar(v.id);
      changeFilters({ ...filters, car: v.id, types: v.plugs });
      setCarOpen(false);
    },
    [filters, changeFilters],
  );
  const removeCar = useCallback(() => changeFilters({ ...filters, car: "", types: [] }), [filters, changeFilters]);

  // A returning driver gets their car back, unless the link they followed
  // already says which plugs or car to show.
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current || !cars.list) return;
    restored.current = true;
    const id = rememberedCar();
    const v = id ? cars.list.vehicles.find((c) => c.id === id) : undefined;
    if (v && !filters.car && filters.types.length === 0) changeFilters({ ...filters, car: v.id, types: v.plugs });
  }, [cars.list, filters, changeFilters]);
  const select = useCallback((slug: string) => {
    const p = new URLSearchParams(window.location.search);
    const opening = !p.has("station");
    p.set("station", slug);
    setListOpen(false);
    setCarOpen(false);
    writeURL(p, opening);
  }, []);
  const close = useCallback(() => {
    const p = new URLSearchParams(window.location.search);
    p.delete("station");
    writeURL(p);
  }, []);
  // A report changes one pin; the rest stay as loaded.
  const onStatus = useCallback((slug: string, code: string) => {
    setResult((r) => ({ ...r, points: r.points.map((p) => (p[0] === slug ? [p[0], p[1], p[2], code, p[4]] : p)) }));
  }, []);
  const onLocate = useCallback((lat: number, lon: number) => {
    setLocated({ lat, lon });
    setListOpen(true);
  }, []);

  const origin: Origin | null = located
    ? { ...located, located: true }
    : view
      ? { lat: view.lat, lon: view.lon, located: false }
      : null;

  return (
    <main className="fixed inset-0 overflow-hidden bg-bg" data-panel={selected || listOpen || carOpen ? "open" : undefined}>
      <MapCanvas
        points={points}
        selected={selected}
        onSelect={select}
        onLocate={onLocate}
        onView={setView}
        panelOpen={selected !== null || listOpen || carOpen}
      />

      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 p-3 md:p-4">
        <FilterBar
          filters={filters}
          onChange={changeFilters}
          operators={operators}
          total={points.length}
          inView={inView}
          working={working}
          workingInView={workingInView}
          nearest={nearest}
          onShowNearest={() => nearest && select(nearest.slug)}
          state={state}
          onRetry={() => setAttempt((n) => n + 1)}
          // One panel at a time: opening the list or the car panel closes
          // an open station, which would otherwise sit in front of it.
          onList={() => {
            if (selected) close();
            setCarOpen(false);
            setListOpen((o) => (selected ? true : !o));
          }}
          car={car}
          onCar={() => {
            if (selected) close();
            setListOpen(false);
            setCarOpen((o) => (selected ? true : !o));
          }}
        />
      </div>

      {points.length === 0 && state !== "ready" && (
        <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center p-6">
          <div className="pointer-events-auto rounded-2xl border border-border bg-card px-5 py-4 text-center shadow-[0_6px_24px_-8px_rgb(15_23_42/0.25)]">
            {state === "loading" ? (
              <p className="text-[15px]" aria-live="polite">
                Loading 16,000 stations…
              </p>
            ) : (
              <p className="text-[15px]" role="alert">
                Couldn’t load the stations.{" "}
                <button type="button" onClick={() => setAttempt((n) => n + 1)} className="font-medium underline underline-offset-4">
                  Try again
                </button>
              </p>
            )}
          </div>
        </div>
      )}

      <div className={`pointer-events-none absolute bottom-3 left-3 z-10 md:bottom-4 md:left-4 ${selected || listOpen || carOpen ? "hidden md:block" : ""}`}>
        <Legend />
      </div>

      {selected ? (
        <StationPanel
          key={selected}
          slug={selected}
          connectorTypes={connectorTypes}
          car={car}
          onClose={close}
          onStatus={onStatus}
        />
      ) : carOpen ? (
        <CarPanel
          list={cars.list}
          failed={cars.failed}
          onRetry={() => {
            setCars({ list: null, failed: false });
            setCarAttempt((n) => n + 1);
          }}
          current={car}
          typeName={typeName}
          onChoose={chooseCar}
          onRemove={removeCar}
          onClose={() => setCarOpen(false)}
        />
      ) : (
        listOpen &&
        origin && (
          <NearbyList
            origin={origin}
            filters={filters}
            onPick={select}
            onClearFilters={() => changeFilters(emptyFilters)}
            onClose={() => setListOpen(false)}
          />
        )
      )}
    </main>
  );
}
