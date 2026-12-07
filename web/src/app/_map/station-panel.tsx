"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { fetchStation } from "@/lib/browser-api";
import { formatAccess, formatDate, formatPower, formatSource } from "@/lib/format";
import type { ConnectorType, Station } from "@/lib/types";
import { ArrowRightIcon, CloseIcon, DirectionsIcon } from "./icons";

type Props = {
  slug: string;
  connectorTypes: ConnectorType[];
  onClose: () => void;
};

type Load = { state: "loading" } | { state: "error" } | { state: "ready"; station: Station };

export function StationPanel({ slug, connectorTypes, onClose }: Props) {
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

  useEffect(() => {
    if (load.state === "ready") heading.current?.focus({ preventScroll: true });
  }, [load.state]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <aside
      aria-label="Charger details"
      className="pointer-events-auto fixed inset-x-0 bottom-0 z-20 flex max-h-[min(68dvh,36rem)] flex-col rounded-t-2xl border-t border-border bg-card shadow-[0_-8px_32px_-12px_rgb(15_23_42/0.3)] md:inset-x-auto md:top-4 md:right-4 md:bottom-4 md:max-h-none md:w-[23.5rem] md:rounded-2xl md:border"
    >
      <div className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-border md:hidden" aria-hidden="true" />
      <button
        type="button"
        onClick={onClose}
        aria-label="Close"
        className="absolute top-3 right-3 grid size-9 place-items-center rounded-full text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-fg"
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
              className="mt-2 text-sm font-medium text-accent underline-offset-4 hover:underline"
            >
              Try again
            </button>
          </div>
        )}
        {load.state === "ready" && (
          <StationDetails station={load.station} connectorTypes={connectorTypes} headingRef={heading} />
        )}
      </div>
    </aside>
  );
}

function StationDetails({
  station: s,
  connectorTypes,
  headingRef,
}: {
  station: Station;
  connectorTypes: ConnectorType[];
  headingRef: React.RefObject<HTMLHeadingElement | null>;
}) {
  const typeName = (code: string) => connectorTypes.find((t) => t.code === code)?.name ?? code;
  const place = [s.address, [s.city, s.state].filter(Boolean).join(", "), s.pincode]
    .filter(Boolean)
    .join(" · ");
  const directions = `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lon}`;

  return (
    <>
      <h2
        ref={headingRef}
        tabIndex={-1}
        className="pr-10 text-lg leading-snug font-semibold tracking-tight text-balance outline-none"
      >
        {s.name}
      </h2>
      {s.operator && <p className="mt-0.5 text-sm text-muted">{s.operator.name}</p>}
      {place && <p className="mt-3 text-sm leading-relaxed">{place}</p>}

      <div className="mt-4 flex items-center gap-2.5 rounded-xl bg-surface-2 px-3.5 py-3">
        <span className="size-3 shrink-0 rounded-full border-2 border-muted" aria-hidden="true" />
        <p className="text-sm">
          <span className="font-medium">Status not known yet.</span>{" "}
          <span className="text-muted">No driver reports so far.</span>
        </p>
      </div>

      <div className="mt-4 flex gap-2">
        <a
          href={directions}
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-accent px-4 text-sm font-medium text-accent-fg transition-opacity duration-150 hover:opacity-90"
        >
          <DirectionsIcon className="size-[18px]" />
          Directions
        </a>
        <Link
          href={`/stations/${s.slug}`}
          className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-border px-4 text-sm font-medium transition-colors duration-150 hover:bg-surface-2"
        >
          Details
          <ArrowRightIcon className="size-4" />
        </Link>
      </div>

      <h3 className="mt-6 text-sm font-semibold">Connectors</h3>
      {s.connectors.length === 0 ? (
        <p className="mt-2 text-sm text-muted">No connector details listed.</p>
      ) : (
        <ul className="mt-2 divide-y divide-border rounded-xl border border-border">
          {s.connectors.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="text-sm font-medium">{typeName(c.type)}</p>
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
      )}

      <dl className="mt-6 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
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
    </>
  );
}

function PanelSkeleton() {
  const bar = "rounded-md bg-surface-2 motion-safe:animate-pulse";
  return (
    <div aria-busy="true" aria-label="Loading charger" className="pr-10">
      <div className={`h-6 w-3/4 ${bar}`} />
      <div className={`mt-2 h-4 w-1/3 ${bar}`} />
      <div className={`mt-4 h-4 w-full ${bar}`} />
      <div className={`mt-4 h-12 w-full ${bar}`} />
      <div className={`mt-4 h-10 w-full ${bar}`} />
      <div className={`mt-6 h-28 w-full ${bar}`} />
    </div>
  );
}
