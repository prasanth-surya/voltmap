"use client";

import { useEffect, useRef, useState } from "react";
import { StatusMark } from "@/components/status-mark";
import { fetchNear } from "@/lib/browser-api";
import { hasFilters, type Filters } from "@/lib/filters";
import { formatDistance, formatPower } from "@/lib/format";
import { stateLabel, stateOf } from "@/lib/status";
import type { StationSummary } from "@/lib/types";
import { CloseIcon } from "./icons";
import { sheet } from "./station-panel";

export type Origin = { lat: number; lon: number; located: boolean };

type Props = {
  origin: Origin;
  filters: Filters;
  onPick: (slug: string) => void;
  onClearFilters: () => void;
  onClose: () => void;
};

type Load = { key: string; stations: StationSummary[]; failed: boolean };

// NearbyList lists the nearest matching stations: to the driver once they
// have located themselves, otherwise to the middle of the map. It is also
// the way to every station for anyone who cannot use the map itself.
export function NearbyList({ origin, filters, onPick, onClearFilters, onClose }: Props) {
  const key = `${origin.lat.toFixed(4)},${origin.lon.toFixed(4)}|${JSON.stringify(filters)}`;
  const [load, setLoad] = useState<Load>({ key: "", stations: [], failed: false });
  const [attempt, setAttempt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    fetchNear(filters, origin.lat, origin.lon, ctrl.signal)
      .then((stations) => setLoad({ key, stations, failed: false }))
      .catch(() => {
        if (!ctrl.signal.aborted) setLoad({ key, stations: [], failed: true });
      });
    return () => ctrl.abort();
  }, [key, attempt, filters, origin.lat, origin.lon]);

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const loading = load.key !== key;

  return (
    <aside aria-label="Nearby stations" className={sheet}>
      <div className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-border md:hidden" aria-hidden="true" />
      <div className="flex items-start justify-between gap-3 px-5 pt-3 md:pt-5">
        <div>
          <h2 ref={heading} tabIndex={-1} className="text-lg font-semibold tracking-tight outline-none">
            {origin.located ? "Nearest to you" : "Nearest to the map centre"}
          </h2>
          {!origin.located && <p className="mt-0.5 text-sm text-muted">Use the locate button to sort by where you are.</p>}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close list"
          className="-mt-1 -mr-2.5 grid size-10 shrink-0 place-items-center rounded-full text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-fg"
        >
          <CloseIcon />
        </button>
      </div>

      <div className="mt-2 overflow-y-auto overscroll-contain px-2 pb-4" aria-busy={loading}>
        {loading && <ListSkeleton />}
        {!loading && load.failed && (
          <p className="px-3 py-3 text-sm" role="alert">
            Couldn’t load nearby stations.{" "}
            <button type="button" onClick={() => setAttempt((n) => n + 1)} className="font-medium underline underline-offset-4">
              Try again
            </button>
          </p>
        )}
        {!loading && !load.failed && load.stations.length === 0 && (
          <p className="px-3 py-3 text-sm text-muted">
            No matching station within 100 km.
            {hasFilters(filters) && (
              <>
                {" "}
                <button type="button" onClick={onClearFilters} className="font-medium text-fg underline underline-offset-4">
                  Clear filters
                </button>
              </>
            )}
          </p>
        )}
        {!loading && !load.failed && load.stations.length > 0 && (
          <ul>
            {load.stations.map((s) => {
              const state = stateOf({ summary: s.status, last_known: s.last_known, state: s.state, confidence: 0, last_signal_at: null, last_source: null });
              const label = stateLabel(state);
              return (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => onPick(s.slug)}
                    className="flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors duration-150 hover:bg-surface-2"
                  >
                    <StatusMark state={state} className="mt-1 size-3.5" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-medium md:text-sm">{s.name}</span>
                      <span className="block text-[13px] text-muted">
                        {label}
                        {s.max_kw !== null && <> · {formatPower(s.max_kw)}</>}
                      </span>
                    </span>
                    {s.distance_m !== undefined && (
                      <span className="shrink-0 pt-0.5 text-[13px] text-muted tabular-nums">{formatDistance(s.distance_m)}</span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}

function ListSkeleton() {
  return (
    <div className="space-y-2 px-3 py-1" aria-label="Loading nearby stations">
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className="h-11 rounded-lg bg-surface-2 motion-safe:animate-pulse" />
      ))}
    </div>
  );
}
