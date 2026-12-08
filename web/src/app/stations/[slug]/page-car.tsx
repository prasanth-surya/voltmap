"use client";

import { useEffect, useState } from "react";
import { CarFit } from "@/components/station-parts";
import { fetchVehicles } from "@/lib/browser-api";
import type { ConnectorType, Station } from "@/lib/types";
import { rememberedCar, type Vehicle } from "@/lib/vehicles";

// PageCar tells a driver who chose their car on the map how fast it
// charges here. The page itself is cached for everyone, so this part is
// filled in by the browser.
export function PageCar({ station, types }: { station: Station; types: ConnectorType[] }) {
  const [car, setCar] = useState<Vehicle | null>(null);

  useEffect(() => {
    const id = rememberedCar();
    if (!id) return;
    const ctrl = new AbortController();
    fetchVehicles()
      .then((list) => {
        if (!ctrl.signal.aborted) setCar(list.vehicles.find((v) => v.id === id) ?? null);
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, []);

  if (!car) return null;
  return (
    <div className="mt-3">
      <CarFit station={station} car={car} types={types} />
    </div>
  );
}
