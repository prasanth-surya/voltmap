// Pieces of a station shown both in the map panel and on the station page.

import { formatAccess, formatDate, formatFee, formatPlace, formatPower, formatSource } from "@/lib/format";
import { evidenceLine, statusHeadline, type DisplayStatus } from "@/lib/status";
import type { ConnectorType, Station } from "@/lib/types";
import { bestCharge, carName, chargeOn, type Vehicle } from "@/lib/vehicles";
import { CarIcon } from "@/app/_map/icons";
import { StatusMark } from "./status-mark";

const tint: Record<DisplayStatus, string> = {
  working: "bg-ok/10",
  lapsed: "bg-ok/5",
  stale: "bg-surface-2",
  never: "bg-surface-2",
  broken: "bg-bad/10",
  last_broken: "bg-bad/5",
};

// StatusBlock says whether the station works and how fresh that is. when
// formats dates; see statusHeadline. children go at its foot: the report
// control, which changes what the block says.
export function StatusBlock({
  station,
  when,
  children,
}: {
  station: Station;
  when: (iso: string) => string;
  children?: React.ReactNode;
}) {
  const h = statusHeadline(station.status, station.evidence, when);
  return (
    <div className={`rounded-xl px-3.5 py-3 ${tint[h.state]}`}>
      <div className="flex gap-3">
        <StatusMark state={h.state} className="mt-[3px] size-3.5" />
        <div className="min-w-0 text-sm">
          <p className="font-semibold">{h.title}</p>
          {h.detail && <p className="mt-0.5 text-muted">{h.detail}</p>}
        </div>
      </div>
      {children}
    </div>
  );
}

// EvidenceList shows what the status is based on, newest first.
export function EvidenceList({ station, limit = 4 }: { station: Station; limit?: number }) {
  return (
    <ul className="mt-2 space-y-1.5 text-sm">
      {station.evidence.slice(0, limit).map((e, i) => (
        <li key={i} className="flex justify-between gap-4">
          <span className="min-w-0">{evidenceLine(e)}</span>
          <time dateTime={e.observed_at} className="shrink-0 text-muted tabular-nums">
            {formatDate(e.observed_at)}
          </time>
        </li>
      ))}
    </ul>
  );
}

const kw = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)} kW`;

// CarFit says how fast the driver's car charges here: the fastest plug it
// fits, at the lower of the plug's power and the car's own limit.
export function CarFit({ station, car, types }: { station: Station; car: Vehicle; types: ConnectorType[] }) {
  const best = bestCharge(car, station.connectors);
  const name = (code: string) => types.find((t) => t.code === code)?.name ?? code;
  return (
    <p className="flex items-start gap-2 text-sm">
      <CarIcon className={`mt-px size-[18px] shrink-0 ${best ? "text-ok" : "text-muted"}`} />
      <span>
        {!best ? (
          <>No plug here fits your {carName(car)}.</>
        ) : best.unknown === "car" ? (
          <>
            Your {carName(car)} fits the {name(best.type)} plug here. {car.make} doesn’t publish how fast it charges.
          </>
        ) : best.kw === null ? (
          <>
            Your {carName(car)} fits the {name(best.type)} plug here. The plug’s power isn’t listed.
          </>
        ) : (
          <>
            Your {carName(car)} charges at up to <span className="font-semibold">{kw(best.kw)}</span> here, on {name(best.type)}.
          </>
        )}
      </span>
    </p>
  );
}

export function ConnectorList({ station, types, car }: { station: Station; types: ConnectorType[]; car?: Vehicle | null }) {
  const name = (code: string) => types.find((t) => t.code === code)?.name ?? code;
  if (station.connectors.length === 0) {
    return <p className="mt-2 text-sm text-muted">No plug details listed.</p>;
  }
  return (
    <ul className="mt-2 divide-y divide-border rounded-xl border border-border">
      {station.connectors.map((c) => (
        <ConnectorRow key={c.id} c={c} name={name(c.type)} car={car ?? null} />
      ))}
    </ul>
  );
}

function ConnectorRow({ c, name, car }: { c: Station["connectors"][number]; name: string; car: Vehicle | null }) {
  const fit = car ? chargeOn(car, c) : null;
  return (
    <li className={`flex items-center justify-between gap-3 px-3.5 py-2.5 ${fit && !fit.fits ? "text-muted" : ""}`}>
      <div className="min-w-0">
        <p className="text-sm font-medium">{name}</p>
        <p className="text-xs text-muted">{c.current === "unknown" ? "Current not listed" : c.current.toUpperCase()}</p>
      </div>
      <div className="shrink-0 text-right">
        <p className="text-sm tabular-nums">
          {formatPower(c.power_kw)}
          {c.quantity > 1 && <span className="text-muted"> × {c.quantity}</span>}
        </p>
        {fit && (
          <p className={`text-xs ${fit.fits ? "text-ok" : ""}`}>
            {!fit.fits
              ? "Doesn’t fit your car"
              : fit.kw !== null && c.power_kw !== null && fit.kw < c.power_kw
                ? `Your car: ${kw(fit.kw)}`
                : "Fits your car"}
          </p>
        )}
      </div>
    </li>
  );
}

// Source names as a label, not after "on".
const sourceLabels: Record<string, string> = { bee: "Government BEE list" };
const sourceLabel = (s: string) => sourceLabels[s] ?? formatSource(s);

export function StationFacts({ station: s }: { station: Station }) {
  // The source's date only adds something when it is not the evidence date
  // already shown above.
  const newest = s.evidence[0]?.observed_at.slice(0, 10);
  const updated = s.source_updated_at && s.source_updated_at.slice(0, 10) !== newest ? s.source_updated_at : null;
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
      <dt className="text-muted">Access</dt>
      <dd>{formatAccess(s.access)}</dd>
      {s.fee_text && (
        <>
          <dt className="text-muted">Cost</dt>
          <dd className="break-words">{formatFee(s.fee_text)}</dd>
        </>
      )}
      <dt className="text-muted">Source</dt>
      <dd>
        {s.sources.map(sourceLabel).join(", ")}
        {updated && <span className="text-muted">, updated {formatDate(updated)}</span>}
      </dd>
    </dl>
  );
}

const editNames: Record<string, string> = { ocm: "Open Charge Map", osm: "OpenStreetMap" };

// SourceLinks sends people to the open sources for anything wrong with
// the listing itself, where a fix reaches every app that uses them.
export function SourceLinks({ station }: { station: Station }) {
  if (station.links.length === 0) return null;
  return (
    <p className="text-sm text-muted">
      Wrong place, plugs or name? Fix it on{" "}
      {station.links.map((l, i) => (
        <span key={l.url}>
          {i > 0 && " or "}
          <a
            href={l.url}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-fg underline decoration-fg/30 underline-offset-4 hover:decoration-fg"
          >
            {editNames[l.source] ?? l.source}
          </a>
        </span>
      ))}
      .
    </p>
  );
}

export function placeLine(s: Station): string {
  return formatPlace(s);
}

// operatorLine is the operator, unless the station's name already says it.
export function operatorLine(s: Station): string | null {
  if (!s.operator) return null;
  return s.name.toLowerCase().includes(s.operator.name.toLowerCase()) ? null : s.operator.name;
}
