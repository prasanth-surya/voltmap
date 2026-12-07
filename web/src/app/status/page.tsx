import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ApiStatus, ApiStatusSkeleton } from "./api-status";

export const metadata: Metadata = { title: "Status · Voltmap" };

export default function StatusPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6 py-16">
      <Link href="/" className="text-sm text-muted underline-offset-4 hover:text-fg hover:underline">
        Back to the map
      </Link>
      <h1 className="mt-4 text-2xl font-semibold tracking-tight">System status</h1>
      <section className="mt-6 overflow-hidden rounded-xl border border-border bg-card">
        <Suspense fallback={<ApiStatusSkeleton />}>
          <ApiStatus />
        </Suspense>
      </section>
    </main>
  );
}
