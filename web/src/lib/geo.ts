import type { Point } from "./types";

const R = 6371000; // Earth's mean radius in metres
const rad = (d: number) => (d * Math.PI) / 180;

// distanceM is the great-circle distance between two points, in metres.
export function distanceM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const a =
    Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// nearestPoint finds the map point closest to a place. Every station is
// already loaded, so this needs no request.
export function nearestPoint(points: Point[], lat: number, lon: number): { slug: string; metres: number } | null {
  let best: { slug: string; metres: number } | null = null;
  for (const [slug, plon, plat] of points) {
    const metres = distanceM(lat, lon, plat, plon);
    if (!best || metres < best.metres) best = { slug, metres };
  }
  return best;
}
