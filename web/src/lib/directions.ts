// Directions open in Google Maps. Given only a destination, Google guesses
// where the route starts, from the network on a computer, and the guess
// can be hundreds of kilometres off. A phone's Maps app uses GPS, so phones
// link straight there; a computer goes through /directions, which asks the
// browser where it is first.

export type LatLon = { lat: number; lon: number };

const round = (n: number) => Math.round(n * 1e5) / 1e5; // about a metre

export function googleDirections(to: LatLon, from?: LatLon): string {
  const p = new URLSearchParams({ api: "1" });
  if (from) p.set("origin", `${round(from.lat)},${round(from.lon)}`);
  p.set("destination", `${to.lat},${to.lon}`);
  p.set("travelmode", "driving");
  return `https://www.google.com/maps/dir/?${p}`;
}

export function directionsPath(to: LatLon): string {
  return `/directions?to=${to.lat},${to.lon}`;
}

// parseTo reads the "to" parameter of /directions.
export function parseTo(s: string | null): LatLon | null {
  const parts = (s ?? "").split(",");
  if (parts.length !== 2 || parts.some((p) => p.trim() === "")) return null;
  const [lat, lon] = parts.map(Number);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}
