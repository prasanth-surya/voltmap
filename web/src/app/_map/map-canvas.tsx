"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import type { FeatureCollection } from "geojson";
import type { GeoJSONSource, Map as MapLibreMap, MapGeoJSONFeature, PointLike } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { loadMapLibre, MAP_STYLES as STYLES } from "@/lib/maplibre";
import { pointStatus, STATUS_COLORS } from "@/lib/status";
import type { Point } from "@/lib/types";

const ATTRIBUTION =
  'Chargers: <a href="https://beeindia.gov.in" target="_blank" rel="noreferrer">BEE</a>, © <a href="https://openchargemap.org" target="_blank" rel="noreferrer">Open Charge Map</a> and <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors, ODbL';

// Below this zoom every station is a dot; from it, a pin with its full status.
const PIN_ZOOM = 9;

// Dots and pins are small, so a pointer within this many pixels of one is on
// it: a little for a mouse, more for a finger. The nearest station wins.
const REACH = { mouse: 9, touch: 16 };
const HOVER_LAYERS = ["station-dot-hover", "station-pin-hover"];

type Theme = "light" | "dark";

export type View = { west: number; south: number; east: number; north: number; lat: number; lon: number };

type Props = {
  points: Point[];
  selected: string | null; // station slug
  onSelect: (slug: string) => void;
  onLocate: (lat: number, lon: number) => void;
  onView: (view: View) => void;
  panelOpen: boolean;
};

// Room the open panel (desktop) or sheet (mobile) takes from the map.
function panelPadding(open: boolean) {
  if (!open) return { top: 0, bottom: 0, left: 0, right: 0 };
  return window.matchMedia("(min-width: 768px)").matches
    ? { top: 0, bottom: 0, left: 0, right: 400 }
    : { top: 0, bottom: Math.round(window.innerHeight * 0.5), left: 0, right: 0 };
}

function toGeoJSON(points: Point[]): FeatureCollection {
  return {
    type: "FeatureCollection",
    features: points.map(([slug, lon, lat, state, fast]) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [lon, lat] },
      properties: { slug, state: pointStatus(state), fast: fast === 1 },
    })),
  };
}

// An × drawn once and tinted per pin, so "not working" never relies on
// red alone.
function crossImage(): ImageData {
  const size = 40;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.strokeStyle = "#000";
  ctx.lineWidth = 7;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(11, 11);
  ctx.lineTo(29, 29);
  ctx.moveTo(29, 11);
  ctx.lineTo(11, 29);
  ctx.stroke();
  return ctx.getImageData(0, 0, size, size);
}

// The basemap in English, without lines for disputed borders.
function localise(map: MapLibreMap) {
  for (const layer of map.getStyle().layers ?? []) {
    if (layer.type === "symbol" && JSON.stringify(layer.layout?.["text-field"] ?? "").includes("name:nonlatin")) {
      map.setLayoutProperty(layer.id, "text-field", ["coalesce", ["get", "name:en"], ["get", "name:latin"], ["get", "name"]]);
    }
    if ("source-layer" in layer && layer["source-layer"] === "boundary") {
      const notDisputed = ["!=", ["get", "disputed"], 1];
      map.setFilter(layer.id, (layer.filter ? ["all", layer.filter, notDisputed] : notDisputed) as never);
    }
  }
}

function addLayers(map: MapLibreMap, theme: Theme, data: FeatureCollection, selected: string | null) {
  const c = STATUS_COLORS[theme];
  if (!map.hasImage("cross")) map.addImage("cross", crossImage(), { sdf: true, pixelRatio: 2 });
  map.addSource("stations", { type: "geojson", data });

  const state = ["get", "state"];
  // Confirmed and failing stations draw on top; never-confirmed ones under.
  const order = ["match", state, "working", 5, "broken", 4, "last_broken", 3, "lapsed", 2, "stale", 1, 0];

  // Sizes, with room added for the ring that marks the station under the
  // pointer.
  const dotRadius = (pad: number) => [
    "interpolate", ["linear"], ["zoom"],
    4, ["+", pad, ["match", state, "working", 2.6, ["broken", "last_broken"], 2.2, "lapsed", 2, "stale", 1.6, 1.3]],
    8.99, ["+", pad, ["match", state, "working", 4.2, ["broken", "last_broken"], 3.4, "lapsed", 3.2, "stale", 2.6, 2.2]],
  ];
  const fast = ["get", "fast"];
  const size = (slow: number, quick: number) => ["*", ["case", fast, quick, slow], ["match", state, "never", 0.85, 1]];
  const pinRadius = (pad: number) => [
    "interpolate", ["linear"], ["zoom"],
    PIN_ZOOM, ["+", pad, size(4.6, 7.8)],
    12, ["+", pad, size(5.8, 9.9)],
    15, ["+", pad, size(7, 12)],
  ];

  // At country zoom, a dot whose colour says what is known and whose
  // strength says how fresh: never-confirmed listings fade into a haze.
  map.addLayer({
    id: "station-dots",
    type: "circle",
    source: "stations",
    maxzoom: PIN_ZOOM,
    layout: { "circle-sort-key": order as never },
    paint: {
      "circle-color": ["match", state, ["working", "lapsed"], c.ok, ["broken", "last_broken"], c.bad, c.grey] as never,
      "circle-opacity": ["match", state, ["lapsed", "stale"], 0.55, "never", 0.3, 1] as never,
      "circle-radius": dotRadius(0) as never,
      "circle-stroke-width": ["match", state, ["working", "broken", "last_broken"], 0.75, 0] as never,
      "circle-stroke-color": c.halo,
    },
  });

  // Closer in, pins. Filled: confirmed now. Ring: green if it worked within
  // the year, grey if longer ago, faint if nobody ever confirmed it.
  map.addLayer({
    id: "station-pins",
    type: "circle",
    source: "stations",
    minzoom: PIN_ZOOM,
    layout: { "circle-sort-key": order as never },
    paint: {
      "circle-color": ["match", state, "working", c.ok, "broken", c.bad, c.ring] as never,
      "circle-stroke-color": ["match", state, ["working", "broken"], c.halo, "lapsed", c.ok, "last_broken", c.bad, c.grey] as never,
      "circle-stroke-width": ["match", state, ["working", "broken", "never"], 1.5, 2] as never,
      "circle-stroke-opacity": ["match", state, "never", 0.55, 1] as never,
      "circle-radius": pinRadius(0) as never,
    },
  });

  map.addLayer({
    id: "station-crosses",
    type: "symbol",
    source: "stations",
    minzoom: PIN_ZOOM,
    filter: ["in", state, ["literal", ["broken", "last_broken"]]] as never,
    layout: {
      "icon-image": "cross",
      "icon-size": ["interpolate", ["linear"], ["zoom"], PIN_ZOOM, ["case", fast, 0.7, 0.42], 15, ["case", fast, 1.05, 0.62]] as never,
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
    },
    paint: { "icon-color": ["match", state, "broken", c.halo, c.bad] as never },
  });

  // A thin ring around the station under the pointer: what a click opens.
  const ink = theme === "dark" ? "#e6e8eb" : "#1b1f27";
  for (const [id, radius, zoom] of [
    ["station-dot-hover", dotRadius(3.5), { maxzoom: PIN_ZOOM }],
    ["station-pin-hover", pinRadius(3), { minzoom: PIN_ZOOM }],
  ] as const) {
    map.addLayer({
      id,
      type: "circle",
      source: "stations",
      ...zoom,
      filter: ["==", ["get", "slug"], ""],
      paint: {
        "circle-radius": radius as never,
        "circle-color": "transparent",
        "circle-stroke-width": 2,
        "circle-stroke-color": ink,
        "circle-stroke-opacity": 0.6,
      },
    });
  }

  map.addLayer({
    id: "station-selected",
    type: "circle",
    source: "stations",
    filter: ["==", ["get", "slug"], selected ?? ""],
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, 9, 10, 12, 15, 17],
      "circle-color": "transparent",
      "circle-stroke-width": 3,
      "circle-stroke-color": ink,
    },
  });
}

export function MapCanvas({ points, selected, onSelect, onLocate, onView, panelOpen }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const [ready, setReady] = useState(false);
  const focused = useRef<string | null>(null); // the station last centred

  // Latest values for handlers registered once.
  const latest = useRef({ points, selected, onSelect, onLocate, onView });
  useEffect(() => {
    latest.current = { points, selected, onSelect, onLocate, onView };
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
      });
      map = m;
      mapRef.current = m;

      // Pinch zooms on a phone; buttons are for a mouse.
      if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
        m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
      }
      const locate = new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true } });
      locate.on("geolocate", (e) => latest.current.onLocate(e.coords.latitude, e.coords.longitude));
      m.addControl(locate, "bottom-right");

      // The compact attribution opens on load; on a phone it would sit over
      // the key, so start it closed there. The (i) button still opens it.
      m.once("load", () => {
        if (!window.matchMedia("(min-width: 768px)").matches) {
          container.current?.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
        }
      });

      // style.load fires for the first style and after every theme switch,
      // which drops custom layers.
      m.on("style.load", () => {
        localise(m);
        addLayers(m, theme, toGeoJSON(latest.current.points), latest.current.selected);
        setReady(true);
      });

      const report = () => {
        const b = m.getBounds();
        const c = m.getCenter();
        latest.current.onView({ west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth(), lat: c.lat, lon: c.lng });
      };
      m.on("load", report);
      m.on("moveend", report);

      // The station nearest the pointer, if one is within reach.
      const pick = (at: { x: number; y: number }, reach: number) => {
        const box: [PointLike, PointLike] = [
          [at.x - reach, at.y - reach],
          [at.x + reach, at.y + reach],
        ];
        let best: MapGeoJSONFeature | undefined;
        let bestDistance = Infinity;
        for (const f of m.queryRenderedFeatures(box, { layers: ["station-dots", "station-pins"].filter((id) => m.getLayer(id)) })) {
          if (f.geometry.type !== "Point") continue;
          const p = m.project(f.geometry.coordinates as [number, number]);
          const d = Math.hypot(p.x - at.x, p.y - at.y);
          // Ties go to the first hit, the one drawn on top.
          if (d < bestDistance) {
            best = f;
            bestDistance = d;
          }
        }
        return best;
      };

      let hovered: string | null = null;
      const hover = (f: MapGeoJSONFeature | undefined) => {
        const slug = (f?.properties.slug as string | undefined) ?? null;
        if (slug === hovered) return;
        hovered = slug;
        m.getCanvas().style.cursor = slug ? "pointer" : "";
        for (const id of HOVER_LAYERS) if (m.getLayer(id)) m.setFilter(id, ["==", ["get", "slug"], slug ?? ""]);
      };
      m.on("style.load", () => (hovered = null));

      // Hover is for a mouse; one pick per frame however fast it moves.
      const mouse = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
      let pointer: { x: number; y: number } | null = null;
      let frame = 0;
      const repick = () => {
        if (frame || !pointer) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          if (pointer && !cancelled) hover(pick(pointer, REACH.mouse));
        });
      };
      if (mouse) {
        m.on("mousemove", (e) => {
          // While dragging, MapLibre's grabbing hand stays.
          if (e.originalEvent.buttons) return;
          pointer = e.point;
          repick();
        });
        m.on("mouseout", () => {
          pointer = null;
          hover(undefined);
        });
        m.on("dragstart", () => hover(undefined));
        // A wheel zoom moves stations under a still pointer.
        m.on("moveend", repick);
      }

      m.on("click", (e) => {
        const touch = (e.originalEvent as PointerEvent).pointerType === "touch" || !mouse;
        const f = pick(e.point, touch ? REACH.touch : REACH.mouse);
        if (!f || f.geometry.type !== "Point") return;
        const center = f.geometry.coordinates as [number, number];
        if (f.layer.id === "station-dots") {
          m.easeTo({ center, zoom: 11 });
          return;
        }
        const slug = f.properties.slug as string;
        focused.current = slug;
        m.easeTo({ center, zoom: Math.max(m.getZoom(), 13), padding: panelPadding(true), duration: 400 });
        latest.current.onSelect(slug);
      });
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
    mapRef.current?.getSource<GeoJSONSource>("stations")?.setData(toGeoJSON(points));
  }, [points, ready]);

  useEffect(() => {
    if (!ready) return;
    mapRef.current?.setFilter("station-selected", ["==", ["get", "slug"], selected ?? ""]);
  }, [selected, ready]);

  // A station opened from a link or the list: centre it once its pin has
  // loaded.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !selected || focused.current === selected) return;
    const p = points.find((pt) => pt[0] === selected);
    if (!p) return;
    focused.current = selected;
    map.easeTo({ center: [p[1], p[2]], zoom: Math.max(map.getZoom(), 13), padding: panelPadding(true), duration: 500 });
  }, [selected, points, ready]);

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
