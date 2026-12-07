"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { googleDirections, parseTo } from "@/lib/directions";

// Finder asks the browser where it is, then replaces itself with Google
// Maps, so Back returns to the station and not here. If the browser can't
// or won't say, Google gets the destination alone.
export function Finder() {
  const params = useSearchParams();
  const param = params.get("to");
  const name = params.get("name")?.trim().slice(0, 120);
  const to = parseTo(param);
  // A browser asking for permission can take a while; only then say so.
  const [waiting, setWaiting] = useState(false);

  useEffect(() => {
    const dest = parseTo(param);
    if (!dest) return;
    if (!("geolocation" in navigator)) {
      window.location.replace(googleDirections(dest));
      return;
    }
    const hint = setTimeout(() => setWaiting(true), 2500);
    navigator.geolocation.getCurrentPosition(
      (p) => window.location.replace(googleDirections(dest, { lat: p.coords.latitude, lon: p.coords.longitude })),
      () => window.location.replace(googleDirections(dest)),
      { maximumAge: 5 * 60 * 1000, timeout: 15000 },
    );
    return () => clearTimeout(hint);
  }, [param]);

  if (!to) {
    return (
      <div className="flex flex-col items-center text-center">
        <h1 className="text-xl font-semibold tracking-tight">No charger to go to</h1>
        <p className="mt-1.5 text-muted">This directions link is missing where to go.</p>
        <Link
          href="/"
          className="mt-8 inline-flex h-11 items-center rounded-xl bg-fg px-4 text-[15px] font-medium text-bg hover:bg-fg/85"
        >
          Open the map
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center text-center">
      <Battery />
      <h1 className="mt-9 text-xl font-semibold tracking-tight">Finding your location</h1>
      <p className="mt-1.5 max-w-xs text-balance text-muted">{name ? `Route to ${name}` : "For your route in Google Maps"}</p>
      <p
        aria-live="polite"
        className={`mt-4 min-h-5 text-sm text-muted transition-opacity duration-300 ${waiting ? "opacity-100" : "opacity-0"}`}
      >
        {waiting && "If your browser asks, allow location."}
      </p>
      <a
        href={googleDirections(to)}
        className="mt-6 text-sm text-muted underline decoration-muted/40 underline-offset-4 transition-colors duration-150 hover:text-fg hover:decoration-fg"
      >
        Continue without location
      </a>
    </div>
  );
}

// A battery filling one segment at a time. With reduced motion it simply
// shows full.
function Battery() {
  return (
    <div className="flex items-center" aria-hidden="true">
      <div className="h-12 w-[5.5rem] rounded-[10px] border-2 border-fg/20 p-[5px]">
        <div className="flex h-full animate-charge gap-1 motion-reduce:animate-none">
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className="flex-1 rounded-[3px] bg-ok" />
          ))}
        </div>
      </div>
      <div className="ml-[3px] h-4 w-[5px] rounded-r-[3px] bg-fg/20" />
    </div>
  );
}
