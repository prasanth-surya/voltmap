"use client";

import { useSyncExternalStore } from "react";
import { directionsPath, googleDirections, type LatLon } from "@/lib/directions";

// A mouse means a computer, where Google can only guess the start of the
// route; see lib/directions.
const computer = "(hover: hover) and (pointer: fine)";

function subscribe(onChange: () => void) {
  const m = window.matchMedia(computer);
  m.addEventListener("change", onChange);
  return () => m.removeEventListener("change", onChange);
}

type Props = {
  to: LatLon;
  name?: string; // shown while /directions finds the driver
  className?: string;
  children: React.ReactNode;
};

export function DirectionsLink({ to, name, className, children }: Props) {
  const onComputer = useSyncExternalStore(subscribe, () => window.matchMedia(computer).matches, () => false);
  const href = onComputer ? directionsPath({ lat: to.lat, lon: to.lon }, name) : googleDirections(to);
  return (
    <a href={href} target="_blank" rel="noreferrer" className={className}>
      {children}
    </a>
  );
}
