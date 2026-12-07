"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import type { FeatureCollection } from "geojson";
import type { GeoJSONSource, Map as MapLibreMap, MapLayerMouseEvent } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { loadMapLibre, MAP_STYLES as STYLES } from "@/lib/maplibre";
import { speedClass } from "@/lib/speed";
import { displayStatus, STATUS_COLORS } from "@/lib/status";
import type { StationSummary } from "@/lib/types";

const CLUSTER = {
  light: { fill: "#262e3d", text: "#ffffff", halo: "#ffffff" },
  dark: { fill: "#d1d8e5", text: "#111722", halo: "#111722" },
};

const ATTRIBUTION =
  'Chargers: <a href="https://beeindia.gov.in" target="_blank" rel="noreferrer">BEE</a>, © <a href="https://openchargemap.org" target="_blank" rel="noreferrer">Open Charge Map</a> contributors, ODbL';

type Theme = "light" | "dark";

// Room the open panel (desktop) or sheet (mobile) takes from the map.
function panelPadding(open: boolean) {
  if (!open) return { top: 0, bottom: 0, left: 0, right: 0 };
  return window.matchMedia("(min-width: 768px)").matches
    ? { top: 0, bottom: 0, left: 0, right: 400 }
    : { top: 0, bottom: Math.round(window.innerHeight * 0.5), left: 0, right: 0 };
}

type Props = {
  stations: StationSummary[];
  selected: string | null; // station slug
  onSelect: (slug: string) => void;
  panelOpen: boolean;
};

function toGeoJSON(stations: StationSummary[]): FeatureCollection {
  return {
    type: "FeatureCollection",
    features: stations.map((s) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [s.lon, s.lat] },
      properties: {
        slug: s.slug,
        name: s.name,
        fast: speedClass(s) === "fast",
        display: displayStatus(s.status, s.last_known),
      },
    })),
  };
}

function addLayers(map: MapLibreMap, theme: Theme, data: FeatureCollection, selected: string | null) {
  const c = STATUS_COLORS[theme];
  const k = CLUSTER[theme];
  map.addSource("stations", {
    type: "geojson",
    data,
    cluster: true,
    clusterMaxZoom: 10,
    clusterRadius: 42,
  });
  map.addLayer({
    id: "clusters",
    type: "circle",
    source: "stations",
    filter: ["has", "point_count"],
    paint: {
      "circle-color": k.fill,
      "circle-radius": ["step", ["get", "point_count"], 13, 25, 16, 100, 20, 400, 25],
      "circle-stroke-width": 2,
      "circle-stroke-color": k.halo,
      "circle-stroke-opacity": 0.85,
    },
  });
  map.addLayer({
    id: "cluster-count",
    type: "symbol",
    source: "stations",
    filter: ["has", "point_count"],
    layout: {
      "text-field": ["get", "point_count_abbreviated"],
      "text-font": ["Noto Sans Bold"],
      "text-size": 12,
      "text-allow-overlap": true,
    },
    paint: { "text-color": k.text },
  });
  // Colour says whether it works: filled when the evidence is recent, a
  // ring when it is old or missing. Size says speed: 50 kW and up is larger.
  map.addLayer({
    id: "station-points",
    type: "circle",
    source: "stations",
    filter: ["!", ["has", "point_count"]],
    layout: {
      "circle-sort-key": ["match", ["get", "display"], "working", 4, "broken", 3, "last_broken", 2, "listed", 1, 0],
    },
    paint: {
      "circle-color": ["match", ["get", "display"], "working", c.ok, "broken", c.bad, c.ring],
      "circle-stroke-color": [
        "match",
        ["get", "display"],
        ["working", "broken"], c.halo,
        "listed", c.ok,
        "last_broken", c.bad,
        c.grey,
      ],
      "circle-stroke-width": ["match", ["get", "display"], ["working", "broken"], 1.5, 2.25],
      "circle-radius": [
        "interpolate", ["linear"], ["zoom"],
        5, ["case", ["get", "fast"], 5.5, 4],
        10, ["case", ["get", "fast"], 7.5, 5.5],
        15, ["case", ["get", "fast"], 11, 8],
      ],
    },
  });
  map.addLayer({
    id: "station-selected",
    type: "circle",
    source: "stations",
    filter: ["==", ["get", "slug"], selected ?? ""],
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, 10, 10, 12, 15, 16],
      "circle-color": "transparent",
      "circle-stroke-width": 3,
      "circle-stroke-color": k.fill,
    },
  });
}

export function MapCanvas({ stations, selected, onSelect, panelOpen }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const [ready, setReady] = useState(false);
  const focused = useRef<string | null>(null); // the station last centred

  // Latest values for handlers registered once.
  const latest = useRef({ stations, selected, onSelect });
  useEffect(() => {
    latest.current = { stations, selected, onSelect };
  });

  useEffect(() => {
    let cancelled = false;
    let map: MapLibreMap | undefined;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    let theme: Theme = media.matches ? "dark" : "light";

    (async () => {
      const maplibregl = await loadMapLibre();
      if (cancelled || !container.current) return;
      const m = new maplibregl.Map({
        container: container.current,
        style: STYLES[theme],
        center: [79.5, 22.5],
        zoom: 4.2,
        minZoom: 3.5,
        hash: true,
        attributionControl: { compact: true, customAttribution: ATTRIBUTION },
        cooperativeGestures: false,
      });
      map = m;
      mapRef.current = m;
      m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
      m.addControl(
        new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true } }),
        "bottom-right",
      );

      // style.load fires for the first style and after every theme switch,
      // which drops custom layers.
      // The compact attribution opens on load; on a phone it would sit over
      // the key, so start it closed there. The (i) button still opens it.
      m.once("load", () => {
        if (!window.matchMedia("(min-width: 768px)").matches) {
          container.current?.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
        }
      });

      m.on("style.load", () => {
        addLayers(m, theme, toGeoJSON(latest.current.stations), latest.current.selected);
        setReady(true);
      });

      m.on("click", "clusters", async (e: MapLayerMouseEvent) => {
        const f = e.features?.[0];
        const src = m.getSource<GeoJSONSource>("stations");
        if (!f || !src || f.geometry.type !== "Point") return;
        const zoom = await src.getClusterExpansionZoom(f.properties.cluster_id as number);
        m.easeTo({ center: f.geometry.coordinates as [number, number], zoom: Math.min(zoom, 14) });
      });
      m.on("click", "station-points", (e: MapLayerMouseEvent) => {
        const f = e.features?.[0];
        if (!f || f.geometry.type !== "Point") return;
        const slug = f.properties.slug as string;
        const center = f.geometry.coordinates as [number, number];
        focused.current = slug;
        m.easeTo({ center, zoom: Math.max(m.getZoom(), 11), padding: panelPadding(true), duration: 400 });
        latest.current.onSelect(slug);
      });
      for (const layer of ["clusters", "station-points"]) {
        m.on("mouseenter", layer, () => (m.getCanvas().style.cursor = "pointer"));
        m.on("mouseleave", layer, () => (m.getCanvas().style.cursor = ""));
      }
    })();

    const onTheme = () => {
      theme = media.matches ? "dark" : "light";
      setReady(false);
      mapRef.current?.setStyle(STYLES[theme]);
    };
    media.addEventListener("change", onTheme);

    return () => {
      cancelled = true;
      media.removeEventListener("change", onTheme);
      map?.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    mapRef.current?.getSource<GeoJSONSource>("stations")?.setData(toGeoJSON(stations));
  }, [stations, ready]);

  useEffect(() => {
    if (!ready) return;
    mapRef.current?.setFilter("station-selected", ["==", ["get", "slug"], selected ?? ""]);
  }, [selected, ready]);

  // A station opened from a link: centre it once its pin has loaded.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !selected || focused.current === selected) return;
    const s = stations.find((st) => st.slug === selected);
    if (!s) return;
    focused.current = selected;
    map.jumpTo({ center: [s.lon, s.lat], zoom: Math.max(map.getZoom(), 13), padding: panelPadding(true) });
  }, [selected, stations, ready]);

  // Give the map back its full area when the panel closes.
  useEffect(() => {
    if (!ready || panelOpen) return;
    focused.current = null;
    mapRef.current?.easeTo({ padding: panelPadding(false), duration: 200 });
  }, [panelOpen, ready]);

  return (
    // MapLibre makes its container position: relative, so the container
    // fills a positioned wrapper rather than positioning itself.
    <div className="absolute inset-0">
      <div ref={container} className="h-full w-full" role="region" aria-label="Map of EV chargers in India" />
    </div>
  );
}
