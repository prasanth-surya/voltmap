import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { getSources } from "@/lib/api";
import { formatCount, formatDate } from "@/lib/format";
import { ApiStatus, ApiStatusSkeleton } from "./api-status";

export const metadata: Metadata = { title: "Data freshness · Voltmap" };

const names: Record<string, { name: string; dated: string }> = {
  ocm: { name: "Open Charge Map", dated: "Newest change there" },
  osm: { name: "OpenStreetMap", dated: "Newest edit there" },
  bee: { name: "Government BEE list", dated: "List dated" },
};

export default function StatusPage() {
  return (
    <main className="mx-auto max-w-xl px-6 py-12 md:py-16">
      <Link href="/" className="text-sm text-muted underline-offset-4 hover:text-fg hover:underline">
        Map
      </Link>
      <h1 className="mt-4 text-2xl font-semibold tracking-tight">Data freshness</h1>
      <p className="mt-2 text-muted">Where the stations come from, and when each source was last read.</p>
      <Suspense fallback={<div className="mt-8 h-48 rounded-xl bg-surface-2 motion-safe:animate-pulse" />}>
        <Sources />
      </Suspense>
      <h2 className="mt-10 text-sm font-semibold">Service</h2>
      <section className="mt-2 overflow-hidden rounded-xl border border-border bg-card">
        <Suspense fallback={<ApiStatusSkeleton />}>
          <ApiStatus />
        </Suspense>
      </section>
    </main>
  );
}

async function Sources() {
  await connection(); // read per request, never prerendered
  const sources = await getSources();
  if (!sources) return <p className="mt-8 text-bad">The API is not answering, so freshness is unknown.</p>;
  return (
    <ul className="mt-8 divide-y divide-border rounded-xl border border-border bg-card">
      {sources.map((s) => {
        const n = names[s.source] ?? { name: s.source, dated: "Newest change" };
        return (
          <li key={s.source} className="px-5 py-4">
            <p className="font-medium">{n.name}</p>
            <dl className="mt-1 grid grid-cols-[10.5rem_1fr] gap-x-4 gap-y-0.5 text-sm">
              <dt className="text-muted">Last read</dt>
              <dd>{s.last_import ? formatDate(s.last_import) : "Never succeeded"}</dd>
              {s.newest_update && (
                <>
                  <dt className="text-muted">{n.dated}</dt>
                  <dd>{formatDate(s.newest_update)}</dd>
                </>
              )}
              <dt className="text-muted">Records</dt>
              <dd className="tabular-nums">{formatCount(s.records)}</dd>
            </dl>
          </li>
        );
      })}
    </ul>
  );
}
