// Pieces of a station shown both in the map panel and on the station page.

import { formatAccess, formatDate, formatFee, formatPlace, formatPower } from "@/lib/format";
import { evidenceRows, statusHeadline, type DisplayStatus, type EvidenceItem } from "@/lib/status";
import type { ConnectorType, Station } from "@/lib/types";
import { bestCharge, carName, chargeOn, type Vehicle } from "@/lib/vehicles";
import { CarIcon, CheckIcon } from "@/app/_map/icons";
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
    <div className={`rounded-2xl p-4 ${tint[h.state]}`}>
      <div className="flex gap-3">
        <StatusMark state={h.state} className="mt-[3px] size-3.5" />
        <div className="min-w-0 text-sm">
          <p className="text-[15px] font-semibold">{h.title}</p>
          {h.detail && <p className="mt-0.5 text-muted">{h.detail}</p>}
        </div>
      </div>
      {children}
    </div>
  );
}

// EvidenceList shows what the status is based on, newest first, up to
// limit lines. when formats the dates; the default is the date itself.
export function EvidenceList({
  items,
  limit,
  when = formatDate,
}: {
  items: EvidenceItem[];
  limit: number;
  when?: (iso: string) => string;
}) {
  return (
    <ul className="mt-2 space-y-2 text-sm">
      {evidenceRows(items)
        .slice(0, limit)
        .map((r, i) => (
          <li key={i} className="flex justify-between gap-4">
            <span className="min-w-0">{r.line}</span>
            <time dateTime={r.at} className="shrink-0 text-muted tabular-nums">
              {when(r.at)}
            </time>
          </li>
        ))}
    </ul>
  );
}

const kw = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)} kW`;

// CarFit says how fast the driver's car charges here: the fastest plug it
// fits, at the lower of the plug's power and the car's own limit. The plug
// list below it marks which plugs those are.
export function CarFit({ station, car }: { station: Station; car: Vehicle }) {
  const best = bestCharge(car, station.connectors);
  return (
    <p className="flex items-start gap-2 text-sm">
      <CarIcon className={`mt-px size-[18px] shrink-0 ${best ? "text-ok" : "text-muted"}`} />
      <span>
        {!best ? (
          <>No plug here fits your {carName(car)}.</>
        ) : best.unknown === "car" ? (
          <>
            Fits your {carName(car)}. {car.make} doesn’t publish how fast it charges.
          </>
        ) : best.kw === null ? (
          <>Fits your {carName(car)}. The plug’s power isn’t listed.</>
        ) : (
          <>
            Your {carName(car)} charges at up to <span className="font-semibold">{kw(best.kw)}</span> here.
          </>
        )}
      </span>
    </p>
  );
}

// ConnectorList is the station's plugs, in a box of their own, or bare
// rows when it already sits inside a card.
export function ConnectorList({
  station,
  types,
  car,
  bare = false,
}: {
  station: Station;
  types: ConnectorType[];
  car?: Vehicle | null;
  bare?: boolean;
}) {
  const name = (code: string) => types.find((t) => t.code === code)?.name ?? code;
  if (station.connectors.length === 0) {
    return <p className="mt-2 text-sm text-muted">No plug details listed.</p>;
  }
  return (
    <ul className={bare ? "mt-1 divide-y divide-fg/10" : "mt-2 divide-y divide-border rounded-xl border border-border"}>
      {station.connectors.map((c) => (
        <ConnectorRow key={c.id} c={c} name={name(c.type)} car={car ?? null} pad={bare ? "py-2.5 last:pb-0" : "px-3.5 py-2.5"} />
      ))}
    </ul>
  );
}

// A plug: its type and current, its power and count. With a car chosen, a
// tick marks the plugs it fits; the rest are dimmed.
function ConnectorRow({ c, name, car, pad }: { c: Station["connectors"][number]; name: string; car: Vehicle | null; pad: string }) {
  const fit = car ? chargeOn(car, c) : null;
  const current = c.current === "unknown" ? "" : c.current.toUpperCase();
  const limited = fit?.fits && fit.kw !== null && c.power_kw !== null && fit.kw < c.power_kw;
  return (
    <li className={`flex items-center gap-3 ${pad} ${fit && !fit.fits ? "text-muted" : ""}`}>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 text-sm font-medium">
          {name}
          {fit?.fits && <CheckIcon className="size-4 text-ok" />}
          {fit?.fits && <span className="sr-only">(fits your car)</span>}
        </p>
        <p className="text-xs text-muted">{[current, fit && !fit.fits && "Doesn’t fit your car"].filter(Boolean).join(" · ") || "Current not listed"}</p>
      </div>
      <div className="shrink-0 text-right">
        <p className="text-sm tabular-nums">
          {formatPower(c.power_kw)}
          {c.quantity > 1 && <span className="text-muted"> × {c.quantity}</span>}
        </p>
        {limited && <p className="text-xs text-muted">Your car: {kw(fit.kw!)}</p>}
      </div>
    </li>
  );
}


// StationFacts is who can use the station and what it costs. Where the data
// comes from is in the evidence list and the edit links, not repeated here.
export function StationFacts({ station: s }: { station: Station }) {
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
