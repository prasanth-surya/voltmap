import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowRightIcon, DirectionsIcon } from "@/app/_map/icons";
import { ConnectorList, directionsURL, EvidenceList, placeLine, StationFacts, StatusBlock } from "@/components/station-parts";
import { getConnectorTypes, getStation } from "@/lib/api";
import { formatDate, formatPower } from "@/lib/format";
import { displayStatus } from "@/lib/status";
import type { ConnectorType, Station } from "@/lib/types";
import { StationMap } from "./station-map";

export async function generateMetadata({ params }: PageProps<"/stations/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const [s, types] = await Promise.all([getStation(slug), getConnectorTypes()]);
  if (!s) return { title: "Charger not found · Voltmap" };
  const place = [s.city, s.state].filter(Boolean).join(", ");
  return {
    title: `${s.name}${place ? `, ${place}` : ""} · Voltmap`,
    description: describe(s, types),
  };
}

// describe writes a one-line summary for search results and link previews.
function describe(s: Station, types: ConnectorType[]): string {
  const best = s.connectors[0];
  const name = types.find((t) => t.code === best?.type)?.name ?? "EV";
  const plug = best ? `${name} ${best.power_kw ? formatPower(best.power_kw) : ""}`.trim() : "EV";
  const by = s.operator ? ` run by ${s.operator.name}` : "";
  return `${plug} charger${by} at ${s.name}${s.city ? `, ${s.city}` : ""}. Connectors, access and directions.`;
}

export default function StationPage({ params }: PageProps<"/stations/[slug]">) {
  return (
    <div className="min-h-dvh">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between px-5">
          <Link href="/" className="text-[15px] font-semibold tracking-tight">
            Voltmap
          </Link>
          <Link href="/" className="text-sm text-muted underline-offset-4 hover:text-fg hover:underline">
            All chargers
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-5 py-8 md:py-12">
        <Suspense fallback={<StationSkeleton />}>
          <StationContent params={params} />
        </Suspense>
      </main>
    </div>
  );
}

async function StationContent({ params }: Pick<PageProps<"/stations/[slug]">, "params">) {
  const { slug } = await params;
  const [s, types] = await Promise.all([getStation(slug), getConnectorTypes()]);
  if (!s) notFound();
  const place = placeLine(s);

  // On a phone the map and Directions come straight after the address; on
  // a wide screen they sit in a column beside the details.
  return (
    <div className="grid gap-8 [grid-template-areas:'head'_'side'_'body'] md:grid-cols-[minmax(0,1fr)_18rem] md:gap-x-12 md:[grid-template-areas:'head_side'_'body_side']">
      <div className="[grid-area:head]">
        <h1 className="text-2xl leading-tight font-semibold tracking-tight text-balance md:text-3xl">{s.name}</h1>
        {s.operator && <p className="mt-1 text-muted">{s.operator.name}</p>}
        {place && <p className="mt-4 leading-relaxed">{place}</p>}
        {!s.active && (
          <p className="mt-4 text-sm font-medium text-bad">Every source lists this charger as out of service.</p>
        )}
      </div>

      <aside className="flex flex-col gap-3 [grid-area:side] md:row-span-2">
        <StationMap lat={s.lat} lon={s.lon} status={displayStatus(s.status.summary, s.status.last_known)} name={s.name} />
        <a
          href={directionsURL(s)}
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-accent px-4 text-sm font-medium text-accent-fg transition-opacity duration-150 hover:opacity-90"
        >
          <DirectionsIcon className="size-[18px]" />
          Directions
        </a>
        <Link
          href={`/?station=${s.slug}#15/${s.lat}/${s.lon}`}
          className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-border px-4 text-sm font-medium transition-colors duration-150 hover:bg-surface-2"
        >
          Chargers nearby
          <ArrowRightIcon className="size-4" />
        </Link>
      </aside>

      <div className="[grid-area:body] md:-mt-2">
        <StatusBlock station={s} when={formatDate} />

        <h2 className="mt-8 text-sm font-semibold">Connectors</h2>
        <ConnectorList station={s} types={types} />

        {s.evidence.length > 0 && (
          <>
            <h2 className="mt-8 text-sm font-semibold">What this is based on</h2>
            <EvidenceList station={s} limit={10} />
          </>
        )}

        <div className="mt-8">
          <StationFacts station={s} />
        </div>
      </div>
    </div>
  );
}

function StationSkeleton() {
  const bar = "rounded-md bg-surface-2 motion-safe:animate-pulse";
  return (
    <div aria-busy="true" aria-label="Loading charger" className="grid gap-8 md:grid-cols-[minmax(0,1fr)_18rem] md:gap-12">
      <div>
        <div className={`h-8 w-2/3 ${bar}`} />
        <div className={`mt-2 h-5 w-1/4 ${bar}`} />
        <div className={`mt-5 h-5 w-full ${bar}`} />
        <div className={`mt-6 h-12 w-full ${bar}`} />
        <div className={`mt-8 h-32 w-full ${bar}`} />
      </div>
      <div className={`aspect-[4/3] md:aspect-square ${bar}`} />
    </div>
  );
}
