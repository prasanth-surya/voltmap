// Pieces of a station shown both in the map panel and on the station page.

import { formatAccess, formatDate, formatPlace, formatPower, formatSource } from "@/lib/format";
import { evidenceLine, statusHeadline, type DisplayStatus } from "@/lib/status";
import type { ConnectorType, Station } from "@/lib/types";

const marker: Record<DisplayStatus, string> = {
  working: "bg-ok",
  broken: "bg-bad",
  listed: "border-2 border-ok",
  last_broken: "border-2 border-bad",
  none: "border-2 border-muted",
};

const tint: Record<DisplayStatus, string> = {
  working: "bg-ok/10",
  broken: "bg-bad/10",
  listed: "bg-surface-2",
  last_broken: "bg-surface-2",
  none: "bg-surface-2",
};

// StatusBlock says whether the station works and how fresh that is. when
// formats dates; see statusHeadline.
export function StatusBlock({ station, when }: { station: Station; when: (iso: string) => string }) {
  const h = statusHeadline(station.status, when);
  return (
    <div className={`flex gap-3 rounded-xl px-3.5 py-3 ${tint[h.state]}`} role="status">
      <span className={`mt-1 size-3 shrink-0 rounded-full ${marker[h.state]}`} aria-hidden="true" />
      <div className="min-w-0 text-sm">
        <p className="font-semibold">{h.title}</p>
        <p className="mt-0.5 text-muted">{h.detail}</p>
      </div>
    </div>
  );
}

// EvidenceList shows what the status is based on, newest first.
export function EvidenceList({ station, limit = 4 }: { station: Station; limit?: number }) {
  const items = station.evidence.slice(0, limit);
  if (items.length === 0) return null;
  return (
    <ul className="mt-2 space-y-1.5 text-sm">
      {items.map((e, i) => (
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

export function ConnectorList({ station, types }: { station: Station; types: ConnectorType[] }) {
  const name = (code: string) => types.find((t) => t.code === code)?.name ?? code;
  if (station.connectors.length === 0) {
    return <p className="mt-2 text-sm text-muted">No connector details listed.</p>;
  }
  return (
    <ul className="mt-2 divide-y divide-border rounded-xl border border-border">
      {station.connectors.map((c) => (
        <li key={c.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
          <div className="min-w-0">
            <p className="text-sm font-medium">{name(c.type)}</p>
            <p className="text-xs text-muted">
              {c.current === "unknown" ? "Current not listed" : c.current.toUpperCase()}
            </p>
          </div>
          <p className="shrink-0 text-right text-sm tabular-nums">
            {formatPower(c.power_kw)}
            {c.quantity > 1 && <span className="text-muted"> × {c.quantity}</span>}
          </p>
        </li>
      ))}
    </ul>
  );
}

export function StationFacts({ station: s }: { station: Station }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
      <dt className="text-muted">Access</dt>
      <dd>{formatAccess(s.access)}</dd>
      {s.fee_text && (
        <>
          <dt className="text-muted">Cost</dt>
          <dd className="break-words">{s.fee_text}</dd>
        </>
      )}
      <dt className="text-muted">Source</dt>
      <dd>
        {s.sources.map(formatSource).join(", ")}
        {s.source_updated_at && (
          <span className="text-muted">, last updated {formatDate(s.source_updated_at)}</span>
        )}
      </dd>
    </dl>
  );
}

export function placeLine(s: Station): string {
  return formatPlace(s);
}

export function directionsURL(s: { lat: number; lon: number }): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lon}`;
}
