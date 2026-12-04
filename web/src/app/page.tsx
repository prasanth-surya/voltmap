import { Suspense } from "react";
import { ApiStatus, ApiStatusSkeleton } from "./api-status";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">Voltmap</h1>
      <p className="mt-2 text-muted">
        EV chargers in India, and whether they are working right now.
      </p>

      <section
        aria-labelledby="status-title"
        className="mt-10 overflow-hidden rounded-xl border border-border bg-card"
      >
        <h2
          id="status-title"
          className="border-b border-border px-5 py-3 text-xs font-medium uppercase tracking-wide text-muted"
        >
          System status
        </h2>
        <Suspense fallback={<ApiStatusSkeleton />}>
          <ApiStatus />
        </Suspense>
      </section>

      <p className="mt-6 text-sm text-muted">The charger map is next.</p>
    </main>
  );
}
