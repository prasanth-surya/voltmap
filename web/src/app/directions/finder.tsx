"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { googleDirections, parseTo } from "@/lib/directions";

// Finder asks the browser where it is, then replaces itself with Google
// Maps, so Back returns to the station and not here. If the browser can't
// or won't say, Google gets the destination alone.
export function Finder() {
  const param = useSearchParams().get("to");
  const to = parseTo(param);

  useEffect(() => {
    const dest = parseTo(param);
    if (!dest) return;
    if (!("geolocation" in navigator)) {
      window.location.replace(googleDirections(dest));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => window.location.replace(googleDirections(dest, { lat: p.coords.latitude, lon: p.coords.longitude })),
      () => window.location.replace(googleDirections(dest)),
      { maximumAge: 5 * 60 * 1000, timeout: 15000 },
    );
  }, [param]);

  if (!to) {
    return (
      <>
        <h1 className="text-2xl font-semibold tracking-tight">No charger to go to</h1>
        <p className="mt-2 text-muted">This directions link is missing where to go.</p>
        <Link
          href="/"
          className="mt-6 inline-flex h-11 w-fit items-center rounded-xl bg-fg px-4 text-[15px] font-medium text-bg hover:bg-fg/85"
        >
          Open the map
        </Link>
      </>
    );
  }

  return (
    <div aria-live="polite">
      <h1 className="text-2xl font-semibold tracking-tight">Finding your location</h1>
      <p className="mt-2 text-muted">
        Google Maps will start the route from where you are. If your browser asks, allow location.
      </p>
      <a
        href={googleDirections(to)}
        className="mt-6 inline-block text-[15px] font-medium underline decoration-fg/30 underline-offset-4 hover:decoration-fg"
      >
        Open Google Maps without it
      </a>
    </div>
  );
}
