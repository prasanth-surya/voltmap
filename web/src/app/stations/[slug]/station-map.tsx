"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import type { Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useRef } from "react";
import { loadMapLibre, MAP_STYLES } from "@/lib/maplibre";
import { SPEED_COLORS, type Speed } from "@/lib/speed";

// A small still map that shows where the station is.
export function StationMap({ lat, lon, speed, name }: { lat: number; lon: number; speed: Speed; name: string }) {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    let map: MapLibreMap | undefined;
    const theme = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";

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
          paint: {
            "circle-radius": 9,
            "circle-color": SPEED_COLORS[theme][speed],
            "circle-stroke-width": 3,
            "circle-stroke-color": theme === "dark" ? "#111722" : "#ffffff",
          },
        });
      });
    })();

    return () => {
      cancelled = true;
      map?.remove();
    };
  }, [lat, lon, speed]);

  return (
    <div className="relative aspect-[4/3] overflow-hidden rounded-xl border border-border bg-surface-2 md:aspect-square">
      <div ref={container} className="h-full w-full" role="img" aria-label={`Map showing where ${name} is`} />
    </div>
  );
}
