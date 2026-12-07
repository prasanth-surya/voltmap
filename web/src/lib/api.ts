import { cacheLife, cacheTag } from "next/cache";
import type { ConnectorType, SourceInfo, Station } from "./types";

export type ApiHealth =
  | { api: "up"; database: "connected" | "unreachable"; latencyMs: number }
  | { api: "down" };

// Server-side only. API_URL is read per call so the value set on the
// running container wins over whatever was present at build time.
export async function getApiHealth(): Promise<ApiHealth> {
  const base = process.env.API_URL ?? "http://localhost:8080";
  const started = performance.now();
  try {
    const res = await fetch(`${base}/readyz`, {
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    return {
      api: "up",
      database: res.ok ? "connected" : "unreachable",
      latencyMs: Math.round(performance.now() - started),
    };
  } catch {
    return { api: "down" };
  }
}

function apiBase() {
  return process.env.API_URL ?? "http://localhost:8080";
}

export const stationTag = (idOrSlug: string) => `station:${idOrSlug}`;

// getStation is cached for a few minutes: station data changes when an
// import runs or a driver reports, and a report expires the tag. It returns
// null for an unknown station.
export async function getStation(idOrSlug: string): Promise<Station | null> {
  "use cache";
  cacheLife("minutes");
  cacheTag(stationTag(idOrSlug));
  const res = await fetch(`${apiBase()}/v1/stations/${encodeURIComponent(idOrSlug)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`station ${idOrSlug}: HTTP ${res.status}`);
  return res.json();
}

export async function getConnectorTypes(): Promise<ConnectorType[]> {
  "use cache";
  cacheLife("hours");
  const res = await fetch(`${apiBase()}/v1/connector-types`);
  if (!res.ok) throw new Error(`connector types: HTTP ${res.status}`);
  return (await res.json()).connector_types;
}

// getSources reports how fresh each source's data is, read per request.
export async function getSources(): Promise<SourceInfo[] | null> {
  try {
    const res = await fetch(`${apiBase()}/v1/sources`, { cache: "no-store", signal: AbortSignal.timeout(3000) });
    if (!res.ok) return null;
    return (await res.json()).sources;
  } catch {
    return null;
  }
}
