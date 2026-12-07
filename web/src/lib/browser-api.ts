import { stationsQuery, type Filters } from "./filters";
import type { ConnectorType, Operator, Station, StationSummary } from "./types";

// The browser reaches the API under /api: Caddy in production, a Next
// rewrite in development.
const base = "/api/v1";

async function getJSON<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(base + path, { signal });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

// fetchStations loads every active station in India that matches the
// filters, following cursors until the last page.
export async function fetchStations(f: Filters, signal?: AbortSignal): Promise<StationSummary[]> {
  const all: StationSummary[] = [];
  let cursor: string | undefined;
  do {
    const page = await getJSON<{ stations: StationSummary[]; next_cursor: string | null }>(
      `/stations?${stationsQuery(f, cursor)}`,
      signal,
    );
    all.push(...page.stations);
    cursor = page.next_cursor ?? undefined;
  } while (cursor);
  return all;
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
