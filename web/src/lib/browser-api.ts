import { nearQuery, pointsQuery, type Filters } from "./filters";
import type { ConnectorType, Operator, Point, Station, StationSummary } from "./types";

// The browser reaches the API under /api: Caddy in production, a Next
// rewrite in development.
const base = "/api/v1";

async function getJSON<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(base + path, { signal });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

// fetchPoints loads a pin for every matching station in India.
export async function fetchPoints(f: Filters, signal?: AbortSignal): Promise<Point[]> {
  return (await getJSON<{ points: Point[] }>(`/stations/points?${pointsQuery(f)}`, signal)).points;
}

// fetchNear lists the nearest matching stations to a point.
export async function fetchNear(f: Filters, lat: number, lon: number, signal?: AbortSignal): Promise<StationSummary[]> {
  return (await getJSON<{ stations: StationSummary[] }>(`/stations/near?${nearQuery(f, lat, lon)}`, signal)).stations;
}

export function fetchStation(idOrSlug: string, signal?: AbortSignal): Promise<Station> {
  return getJSON<Station>(`/stations/${encodeURIComponent(idOrSlug)}`, signal);
}

export async function fetchConnectorTypes(): Promise<ConnectorType[]> {
  return (await getJSON<{ connector_types: ConnectorType[] }>("/connector-types")).connector_types;
}

export async function fetchOperators(): Promise<Operator[]> {
  return (await getJSON<{ operators: Operator[] }>("/operators")).operators;
}
