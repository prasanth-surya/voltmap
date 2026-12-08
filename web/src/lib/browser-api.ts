import { nearQuery, type Filters } from "./filters";
import { deviceId, type Outcome } from "./report";
import type { Problem } from "./status";
import type { ConnectorType, Operator, Point, Station, StationSummary } from "./types";
import type { VehicleList } from "./vehicles";

// The browser reaches the API under /api: Caddy in production, a Next
// rewrite in development.
const base = "/api/v1";

async function getJSON<T>(path: string, signal?: AbortSignal, cache?: RequestCache): Promise<T> {
  const res = await fetch(base + path, { signal, cache });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

// fetchPoints loads a pin for every station in India matching query, a
// pointsQuery. It takes the query as built: reading filters back out of it
// would lose working-only being off, which the query leaves unsaid.
export async function fetchPoints(query: string, signal?: AbortSignal): Promise<Point[]> {
  return (await getJSON<{ points: Point[] }>(`/stations/points?${query}`, signal)).points;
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

// fetchVehicles always checks with the server, so a browser that kept an
// older list (one cached for an hour before the API sent an ETag) gets the
// current one; an unchanged list comes back as a small 304.
export function fetchVehicles(): Promise<VehicleList> {
  return getJSON<VehicleList>("/vehicles", undefined, "no-cache");
}

export async function fetchOperators(): Promise<Operator[]> {
  return (await getJSON<{ operators: Operator[] }>("/operators")).operators;
}

// ReportError says why a report did not go through: too many from this
// device or network (retry after so many seconds), nothing left to undo,
// or anything else.
export class ReportError extends Error {
  constructor(
    readonly reason: "limited" | "gone" | "failed",
    readonly retryAfter = 0,
  ) {
    super(`report ${reason}`);
  }
}

async function report(slug: string, method: "POST" | "DELETE", path: string, body?: object): Promise<Station> {
  let res: Response;
  try {
    res = await fetch(`${base}/stations/${encodeURIComponent(slug)}/${path}`, {
      method,
      headers: { "Device-Id": deviceId(), ...(body && { "Content-Type": "application/json" }) },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new ReportError("failed");
  }
  if (res.status === 429) throw new ReportError("limited", Number(res.headers.get("Retry-After")) || 0);
  if (res.status === 404 && method === "DELETE") throw new ReportError("gone");
  if (!res.ok) throw new ReportError("failed");
  return res.json() as Promise<Station>;
}

// sendReport records whether the charger worked and returns the station as
// it now stands.
export function sendReport(slug: string, outcome: Outcome, problem?: Problem): Promise<Station> {
  return report(slug, "POST", "reports", problem ? { outcome, problem } : { outcome });
}

// withdrawReport takes back this device's report from the last hour.
export function withdrawReport(slug: string): Promise<Station> {
  return report(slug, "DELETE", "reports/latest");
}
