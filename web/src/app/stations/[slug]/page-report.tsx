"use client";

import { ReportControl } from "@/components/report-control";
import type { Station } from "@/lib/types";
import { refreshStation } from "./actions";

// The page is rendered on the server and cached, so after a report it asks
// the server for a fresh render rather than patching itself.
export function PageReport({ station }: { station: Station }) {
  return <ReportControl station={station} onChange={() => refreshStation(station.slug)} />;
}
