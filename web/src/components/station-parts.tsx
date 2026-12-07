// Pieces of a station shown both in the map panel and on the station page.

import { formatAccess, formatDate, formatPower, formatSource } from "@/lib/format";
import type { ConnectorType, Station } from "@/lib/types";

export function StatusUnknown() {
  return (
    <div className="flex items-center gap-2.5 rounded-xl bg-surface-2 px-3.5 py-3">
      <span className="size-3 shrink-0 rounded-full border-2 border-muted" aria-hidden="true" />
      <p className="text-sm">
        <span className="font-medium">Status not known yet.</span>{" "}
        <span className="text-muted">No driver reports so far.</span>
      </p>
    </div>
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
  return [s.address, [s.city, s.state].filter(Boolean).join(", "), s.pincode].filter(Boolean).join(" · ");
}

export function directionsURL(s: { lat: number; lon: number }): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lon}`;
}
