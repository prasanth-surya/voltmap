import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowRightIcon, DirectionsIcon } from "@/app/_map/icons";
import { DirectionsLink } from "@/components/directions-link";
import { ShareButton } from "@/components/share-button";
import {
  ConnectorList,
  EvidenceList,
  operatorLine,
  placeLine,
  SourceLinks,
  StationFacts,
  StatusBlock,
} from "@/components/station-parts";
import { getConnectorTypes, getStation } from "@/lib/api";
import { formatPower } from "@/lib/format";
import { evidenceRows, onDate, stateOf, statusHeadline } from "@/lib/status";
import type { ConnectorType, Station } from "@/lib/types";
import { PageCar } from "./page-car";
import { PageReport } from "./page-report";
import { StationMap } from "./station-map";

export async function generateMetadata({ params }: PageProps<"/stations/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const [s, types] = await Promise.all([getStation(slug), getConnectorTypes()]);
  if (!s) return { title: "Charger not found · Voltmap" };
  const place = [s.city, s.state].filter(Boolean).join(", ");
  return {
    title: `${s.name}${place && !s.name.includes(s.city ?? "") ? `, ${place}` : ""} · Voltmap`,
    description: describe(s, types),
  };
}

// describe writes a short summary for search results and link previews:
// the fastest plug, who runs it, and whether it works.
function describe(s: Station, types: ConnectorType[]): string {
  const fastest = [...s.connectors].sort((a, b) => (b.power_kw ?? 0) - (a.power_kw ?? 0))[0];
  const plug = fastest
    ? `${types.find((t) => t.code === fastest.type)?.name ?? "EV"}${fastest.power_kw ? ` ${formatPower(fastest.power_kw)}` : ""}`
    : "EV";
  const by = operatorLine(s) ? `, run by ${s.operator!.name}` : "";
  const h = statusHeadline(s.status, s.evidence, onDate);
  return `${plug} charger at ${s.name}${s.city && !s.name.includes(s.city) ? `, ${s.city}` : ""}${by}. ${h.title}.${h.detail ? ` ${h.detail}` : ""}`;
}

export default function StationPage({ params }: PageProps<"/stations/[slug]">) {
  return (
    <div className="min-h-dvh">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between px-5">
          <Link href="/" className="text-base font-semibold tracking-tight">
            Voltmap
          </Link>
          <Link href="/" className="text-sm text-muted underline-offset-4 hover:text-fg hover:underline">
            Map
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
  const operator = operatorLine(s);
  const place = placeLine(s);
  const button = "inline-flex h-11 items-center justify-center gap-2 rounded-xl px-4 text-[15px] font-medium transition-colors duration-150";

  // On a phone the map and Directions come straight after the status; on a
  // wide screen they sit in a column beside the details.
  return (
    <div className="grid gap-8 [grid-template-areas:'head'_'side'_'body'] md:grid-cols-[minmax(0,1fr)_18rem] md:gap-x-12 md:[grid-template-areas:'head_side'_'body_side']">
      <div className="[grid-area:head]">
        <h1 className="text-2xl leading-tight font-semibold tracking-tight text-balance md:text-3xl">{s.name}</h1>
        {operator && <p className="mt-1 text-muted">{operator}</p>}
        <div className="mt-4">
          <StatusBlock station={s} when={onDate}>
            <PageReport station={s} />
          </StatusBlock>
        </div>
        {place && <p className="mt-4 leading-relaxed">{place}</p>}
        <PageCar station={s} />
        {!s.active && <p className="mt-3 text-sm font-medium text-bad">Every source lists this charger as out of service.</p>}
      </div>

      <aside className="flex flex-col gap-3 [grid-area:side] md:row-span-2">
        <StationMap lat={s.lat} lon={s.lon} status={stateOf(s.status)} name={s.name} />
        <DirectionsLink to={s} name={s.name} className={`${button} bg-fg text-bg hover:bg-fg/85`}>
          <DirectionsIcon className="size-[18px]" />
          Directions
        </DirectionsLink>
        <div className="grid grid-cols-2 gap-2">
          <ShareButton title={s.name} path={`/stations/${s.slug}`} className={`${button} border border-border hover:bg-surface-2`} />
          <Link href={`/?station=${s.slug}#15/${s.lat}/${s.lon}`} className={`${button} border border-border hover:bg-surface-2`}>
            On the map
            <ArrowRightIcon className="size-4" />
          </Link>
        </div>
      </aside>

      <div className="[grid-area:body]">
        <h2 className="text-sm font-semibold">Plugs</h2>
        <ConnectorList station={s} types={types} />

        {evidenceRows(s.evidence).length > 1 && (
          <>
            <h2 className="mt-8 text-sm font-semibold">What this is based on</h2>
            <EvidenceList items={s.evidence} limit={10} />
          </>
        )}

        <div className="mt-8">
          <StationFacts station={s} />
        </div>
        <div className="mt-6 border-t border-border pt-5">
          <SourceLinks station={s} />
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
        <div className={`mt-4 h-14 w-full ${bar}`} />
        <div className={`mt-4 h-5 w-full ${bar}`} />
        <div className={`mt-8 h-32 w-full ${bar}`} />
      </div>
      <div className={`aspect-[4/3] md:aspect-square ${bar}`} />
    </div>
  );
}
