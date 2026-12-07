import { Suspense } from "react";
import { MapApp } from "./_map/map-app";

export default function Home() {
  // MapApp reads the query string, so it renders in the browser; the
  // fallback is the empty map ground.
  return (
    <Suspense fallback={<main className="fixed inset-0 bg-bg" />}>
      <MapApp />
    </Suspense>
  );
}
