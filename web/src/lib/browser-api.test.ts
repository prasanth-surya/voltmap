import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchPoints } from "./browser-api";
import { defaultFilters, pointsQuery } from "./filters";

describe("fetchPoints", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("asks for every station when working-only is off", async () => {
    const fetch = vi.fn<(url: string) => Promise<Response>>(async () => new Response(JSON.stringify({ points: [] })));
    vi.stubGlobal("fetch", fetch);
    await fetchPoints(pointsQuery({ ...defaultFilters, working: false }));
    const url = new URL(fetch.mock.calls[0][0], "http://x");
    expect(url.pathname).toMatch(/\/stations\/points$/);
    expect(url.searchParams.has("status")).toBe(false);
  });
});
