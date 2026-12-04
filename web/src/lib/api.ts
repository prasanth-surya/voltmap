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
