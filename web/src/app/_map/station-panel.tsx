"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { DirectionsLink } from "@/components/directions-link";
import { ReportControl } from "@/components/report-control";
import { ShareButton } from "@/components/share-button";
import { CarFit, ConnectorList, EvidenceList, operatorLine, placeLine, SourceLinks, StatusBlock } from "@/components/station-parts";
import { fetchStation } from "@/lib/browser-api";
import { formatAccess, formatDate, formatFee } from "@/lib/format";
import { evidenceRows, formatAgo, pointCode, stateOf } from "@/lib/status";
import type { ConnectorType, Station } from "@/lib/types";
import type { Vehicle } from "@/lib/vehicles";
import { ArrowRightIcon, CloseIcon, DirectionsIcon } from "./icons";

type Props = {
  slug: string;
  connectorTypes: ConnectorType[];
  car: Vehicle | null; // the driver's car, if they chose one
  onClose: () => void;
  // A driver's report changed the station's status: [slug, point code].
  onStatus: (slug: string, code: string) => void;
};

type Load = { state: "loading" } | { state: "error" } | { state: "ready"; station: Station };

export const sheet =
  "pointer-events-auto fixed inset-x-0 bottom-0 z-20 flex max-h-[min(70dvh,38rem)] flex-col rounded-t-2xl border-t border-border bg-card shadow-[0_-8px_32px_-12px_rgb(15_23_42/0.3)] md:inset-x-auto md:top-4 md:right-4 md:bottom-4 md:max-h-none md:w-[23.5rem] md:rounded-2xl md:border";

export function StationPanel({ slug, connectorTypes, car, onClose, onStatus }: Props) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);

  // The panel is keyed by slug, so it starts loading for each station;
  // a retry resets it to loading before the next attempt.
  useEffect(() => {
    const ctrl = new AbortController();
    fetchStation(slug, ctrl.signal)
      .then((station) => setLoad({ state: "ready", station }))
      .catch(() => {
        if (!ctrl.signal.aborted) setLoad({ state: "error" });
      });
    return () => ctrl.abort();
  }, [slug, attempt]);

  // Focus moves into the panel and goes back where it came from on close.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    return () => {
      if (before && document.contains(before)) before.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    if (load.state === "ready") heading.current?.focus({ preventScroll: true });
  }, [load.state]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <aside aria-label="Charger details" className={sheet}>
      <div className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-border md:hidden" aria-hidden="true" />
      <button
        type="button"
        onClick={onClose}
        aria-label="Close charger details"
        className="absolute top-2.5 right-2.5 grid size-10 place-items-center rounded-full text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-fg"
      >
        <CloseIcon />
      </button>

      <div className="overflow-y-auto overscroll-contain px-5 pt-3 pb-5 md:pt-5">
        {load.state === "loading" && <PanelSkeleton />}
        {load.state === "error" && (
          <div className="pr-10" role="alert">
            <p className="font-medium">Couldn’t load this charger.</p>
            <button
              type="button"
              onClick={() => {
                setLoad({ state: "loading" });
                setAttempt((n) => n + 1);
              }}
              className="mt-2 text-sm font-medium underline decoration-fg/30 underline-offset-4 hover:decoration-fg"
            >
              Try again
            </button>
          </div>
        )}
        {load.state === "ready" && (
          <StationDetails
            station={load.station}
            connectorTypes={connectorTypes}
            car={car}
            headingRef={heading}
            onChange={(s) => {
              setLoad({ state: "ready", station: s });
              onStatus(s.slug, pointCode(stateOf(s.status)));
            }}
          />
        )}
      </div>
    </aside>
  );
}

// Cards and their labels, as in the car picker.
const card = "rounded-2xl bg-surface-2 p-4";
const label = "text-xs font-semibold tracking-wide text-muted uppercase";

// History dates: how long ago while that is still short, then the date.
const historyWhen = (iso: string) => (Date.now() - Date.parse(iso) < 60 * 24 * 3600 * 1000 ? formatAgo(iso) : formatDate(iso));

// StationDetails reads top to bottom as a driver decides: what and where it
// is, whether it works, how to get there, whether their car can use it, and
// what the status rests on.
function StationDetails({
  station: s,
  connectorTypes,
  car,
  headingRef,
  onChange,
}: {
  station: Station;
  connectorTypes: ConnectorType[];
  car: Vehicle | null;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  onChange: (s: Station) => void;
}) {
  const meta = [operatorLine(s), s.access !== "unknown" && formatAccess(s.access)].filter(Boolean).join(" · ");
  const place = placeLine(s);
  const button =
    "inline-flex h-11 items-center justify-center gap-2 rounded-xl px-4 text-[15px] font-medium transition-colors duration-150 md:h-10 md:text-sm";

  return (
    <>
      <header className="pr-10">
        <h2 ref={headingRef} tabIndex={-1} className="text-lg leading-snug font-semibold tracking-tight text-balance outline-none">
          {s.name}
        </h2>
        {meta && <p className="mt-0.5 text-sm">{meta}</p>}
        {place && (
          <p className="mt-1 line-clamp-2 text-sm text-muted" title={place}>
            {place}
          </p>
        )}
      </header>

      <div className="mt-4 flex gap-2">
        <DirectionsLink to={s} name={s.name} className={`${button} flex-1 bg-fg text-bg hover:bg-fg/85`}>
          <DirectionsIcon className="size-[18px]" />
          Directions
        </DirectionsLink>
        <ShareButton title={s.name} path={`/stations/${s.slug}`} className={`${button} bg-surface-2 hover:bg-surface-3`} />
      </div>

      <div className="mt-4 space-y-3">
        <StatusBlock station={s} when={(iso) => formatAgo(iso)}>
          <ReportControl station={s} onChange={onChange} />
        </StatusBlock>

        <section aria-labelledby="plugs-label" className={card}>
          <h3 id="plugs-label" className={label}>
            Plugs
          </h3>
          {car && (
            <div className="mt-3">
              <CarFit station={s} car={car} />
            </div>
          )}
          <ConnectorList station={s} types={connectorTypes} car={car} bare />
          {s.fee_text && (
            <p className="mt-3 border-t border-fg/10 pt-3 text-sm">
              <span className="text-muted">Cost</span> {formatFee(s.fee_text)}
            </p>
          )}
        </section>

        {evidenceRows(s.evidence).length > 1 && (
          <section aria-labelledby="history-label" className={card}>
            <h3 id="history-label" className={label}>
              History
            </h3>
            <EvidenceList items={s.evidence} limit={4} when={historyWhen} />
          </section>
        )}
      </div>

      <footer className="mt-5 space-y-2 px-1">
        <Link
          href={`/stations/${s.slug}`}
          className="inline-flex items-center gap-1.5 text-sm font-medium underline decoration-fg/30 underline-offset-4 hover:decoration-fg"
        >
          Station page
          <ArrowRightIcon className="size-4" />
        </Link>
        <SourceLinks station={s} />
      </footer>
    </>
  );
}

function PanelSkeleton() {
  const bar = "rounded-md bg-surface-2 motion-safe:animate-pulse";
  return (
    <div aria-busy="true" aria-label="Loading charger" className="pr-10">
      <div className={`h-6 w-3/4 ${bar}`} />
      <div className={`mt-2 h-4 w-1/3 ${bar}`} />
      <div className={`mt-4 h-14 w-full ${bar}`} />
      <div className={`mt-4 h-4 w-full ${bar}`} />
      <div className={`mt-4 h-11 w-full ${bar}`} />
      <div className={`mt-6 h-28 w-full ${bar}`} />
    </div>
  );
}
