"use server";

import { updateTag } from "next/cache";
import { stationTag } from "@/lib/api";

// refreshStation drops the cached station after a driver's report, so the
// page re-renders with it.
export async function refreshStation(slug: string) {
  if (/^[a-z0-9-]{1,160}$/.test(slug)) updateTag(stationTag(slug));
}
