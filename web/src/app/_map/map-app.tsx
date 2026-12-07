"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchConnectorTypes, fetchOperators, fetchStations } from "@/lib/browser-api";
import { filtersToParams, parseFilters, stationsQuery, type Filters } from "@/lib/filters";
import type { ConnectorType, Operator, StationSummary } from "@/lib/types";
import { FilterBar, type LoadState } from "./filter-bar";
import { Legend } from "./legend";
import { MapCanvas } from "./map-canvas";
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
  const [result, setResult] = useState<{ key: string; stations: StationSummary[]; failed: boolean }>({
    key: "",
    stations: [],
    failed: false,
  });
  const [operators, setOperators] = useState<Operator[]>([]);
  const [connectorTypes, setConnectorTypes] = useState<ConnectorType[]>([]);

  const query = stationsQuery(filters);
  const key = `${query}#${attempt}`;
  useEffect(() => {
    const ctrl = new AbortController();
    fetchStations(parseFilters(new URLSearchParams(query)), ctrl.signal)
      .then((stations) => setResult({ key, stations, failed: false }))
      .catch(() => {
        if (!ctrl.signal.aborted) setResult((r) => ({ ...r, key, failed: true }));
      });
    return () => ctrl.abort();
  }, [query, key]);

  const state: LoadState = result.key !== key ? "loading" : result.failed ? "error" : "ready";
  const stations = result.stations;

  useEffect(() => {
    fetchOperators().then(setOperators, () => {});
    fetchConnectorTypes().then(setConnectorTypes, () => {});
  }, []);

  const changeFilters = useCallback(
    (f: Filters) => writeURL(filtersToParams(f, new URLSearchParams(window.location.search))),
    [],
  );
  const select = useCallback((slug: string) => {
    const p = new URLSearchParams(window.location.search);
    const opening = !p.has("station");
    p.set("station", slug);
    writeURL(p, opening);
  }, []);
  const close = useCallback(() => {
    const p = new URLSearchParams(window.location.search);
    p.delete("station");
    writeURL(p);
  }, []);

  return (
    <main className="fixed inset-0 overflow-hidden bg-bg" data-panel={selected ? "open" : undefined}>
      <MapCanvas stations={stations} selected={selected} onSelect={select} panelOpen={selected !== null} />

      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 p-3 md:p-4">
        <FilterBar
          filters={filters}
          onChange={changeFilters}
          operators={operators}
          count={stations.length}
          state={state}
          onRetry={() => setAttempt((n) => n + 1)}
        />
      </div>

      <div
        className={`pointer-events-none absolute bottom-3 left-3 z-10 md:bottom-4 md:left-4 ${
          selected ? "hidden md:block" : ""
        }`}
      >
        <Legend />
      </div>

      {selected && (
        <StationPanel key={selected} slug={selected} connectorTypes={connectorTypes} onClose={close} />
      )}
    </main>
  );
}
