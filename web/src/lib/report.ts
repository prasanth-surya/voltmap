// What this browser remembers about reporting: its own random device id,
// and its latest report on each station, so the panel can say "you said
// it worked" and offer to undo it. Nothing here identifies a person; the
// API keeps only a hash of the device id.

import type { EvidenceItem, Problem } from "./status";

export type Outcome = "working" | "broken";
export type MyReport = { outcome: Outcome; problem?: Problem; at: string };

// The API takes a report back for an hour. After a day the question is
// asked again, as the charger may have changed.
const UNDO_FOR = 60 * 60 * 1000;
const SHOWN_FOR = 24 * 60 * 60 * 1000;

const DEVICE = "voltmap:device";
const PREFIX = "voltmap:report:";
const CHANGED = "voltmap:reports"; // the storage event fires only in other tabs

// Storage can be missing or full (private windows, blocked cookies); a
// report still goes through, it just is not remembered.
function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {}
}

let unsaved: string | null = null;

// deviceId is this browser's random id, made on first use.
export function deviceId(): string {
  const saved = read(DEVICE);
  if (saved && /^[0-9a-f]{32}$/.test(saved)) return saved;
  if (!unsaved) {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    unsaved = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  write(DEVICE, unsaved);
  return unsaved;
}

// readMine returns the stored text, which useSyncExternalStore can compare
// between renders; parseMine turns it into a report.
export function readMine(slug: string): string | null {
  return read(PREFIX + slug);
}

export function parseMine(raw: string | null, now = Date.now()): MyReport | null {
  if (!raw) return null;
  try {
    const r = JSON.parse(raw) as MyReport;
    if ((r.outcome === "working" || r.outcome === "broken") && now - Date.parse(r.at) < SHOWN_FOR) return r;
  } catch {}
  return null;
}

export function canUndo(r: MyReport, now = Date.now()): boolean {
  return now - Date.parse(r.at) < UNDO_FOR;
}

// isNewest says whether this browser's report is the newest driver report
// on the station, so the panel can say "that was you" instead of repeating
// it. The phone's clock may be off, so it allows a few minutes either way.
export function isNewest(r: MyReport, evidence: EvidenceItem[]): boolean {
  const newest = evidence.find((e) => e.kind === "report");
  return !!newest && newest.status === r.outcome && Math.abs(Date.parse(newest.observed_at) - Date.parse(r.at)) < 5 * 60 * 1000;
}

export function saveMine(slug: string, r: MyReport) {
  forgetOld();
  write(PREFIX + slug, JSON.stringify(r));
  window.dispatchEvent(new Event(CHANGED));
}

export function clearMine(slug: string) {
  write(PREFIX + slug, null);
  window.dispatchEvent(new Event(CHANGED));
}

export function subscribeMine(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGED, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGED, onChange);
  };
}

function forgetOld() {
  try {
    const keys = Object.keys(window.localStorage).filter((k) => k.startsWith(PREFIX));
    for (const k of keys) if (!parseMine(read(k))) write(k, null);
  } catch {}
}
