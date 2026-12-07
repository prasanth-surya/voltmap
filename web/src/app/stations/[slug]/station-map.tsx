"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import type { Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useRef } from "react";
import { loadMapLibre, MAP_STYLES } from "@/lib/maplibre";
import { STATUS_COLORS, type DisplayStatus } from "@/lib/status";

// A small still map that shows where the station is.
export function StationMap({ lat, lon, status, name }: { lat: number; lon: number; status: DisplayStatus; name: string }) {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    let map: MapLibreMap | undefined;
    const theme = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    const c = STATUS_COLORS[theme];

    (async () => {
      const maplibregl = await loadMapLibre();
      if (cancelled || !container.current) return;
      const m = new maplibregl.Map({
        container: container.current,
        style: MAP_STYLES[theme],
        center: [lon, lat],
        zoom: 15,
        interactive: false,
        attributionControl: { compact: true },
      });
      map = m;
      // The basemap credit would cover half of a map this small; it stays
      // one tap away behind the (i) button.
      m.once("load", () => {
        container.current?.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
      });
      m.on("style.load", () => {
        m.addSource("station", {
          type: "geojson",
          data: { type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties: {} },
        });
        m.addLayer({
          id: "station",
          type: "circle",
          source: "station",
          // The same look as the station's pin on the main map.
          paint: {
            "circle-radius": 9,
            "circle-color": status === "working" ? c.ok : status === "broken" ? c.bad : c.ring,
            "circle-stroke-width": 3,
            "circle-stroke-color":
              status === "working" || status === "broken"
                ? c.halo
                : status === "last_broken"
                  ? c.bad
                  : status === "lapsed"
                    ? c.ok
                    : c.grey,
            "circle-stroke-opacity": status === "never" ? 0.55 : 1,
          },
        });
      });
    })();

    return () => {
      cancelled = true;
      map?.remove();
    };
  }, [lat, lon, status]);

  return (
    <div className="relative aspect-[4/3] overflow-hidden rounded-xl border border-border bg-surface-2 md:aspect-square">
      <div ref={container} className="h-full w-full" role="img" aria-label={`Map showing where ${name} is`} />
    </div>
  );
}
