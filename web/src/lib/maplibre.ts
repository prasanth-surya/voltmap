export const MAP_STYLES = {
  light: "https://tiles.openfreemap.org/styles/positron",
  dark: "https://tiles.openfreemap.org/styles/dark",
};

// loadMapLibre imports MapLibre in the browser only. MapLibre looks for
// its worker beside its own bundle, which a bundler moves; it is pointed
// at the copy the bundler emits instead.
export async function loadMapLibre() {
  const maplibregl = await import("maplibre-gl");
  maplibregl.setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).href);
  return maplibregl;
}
