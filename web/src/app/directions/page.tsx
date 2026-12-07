import type { Metadata } from "next";
import { Suspense } from "react";
import { Finder } from "./finder";

export const metadata: Metadata = {
  title: "Directions · Voltmap",
  robots: { index: false },
};

// A computer opens this in a new tab on its way to Google Maps; see
// lib/directions.
export default function DirectionsPage() {
  return (
    <main className="grid min-h-dvh place-items-center px-6 py-16">
      <Suspense>
        <Finder />
      </Suspense>
    </main>
  );
}
