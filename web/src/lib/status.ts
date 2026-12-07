import { formatSource } from "./format";

// What a driver sees, from the engine's summary and the newest evidence.
export type DisplayStatus = "working" | "listed" | "broken" | "last_broken" | "none";

export const DISPLAY_STATUSES: { state: DisplayStatus; label: string }[] = [
  { state: "working", label: "Working" },
  { state: "listed", label: "Listed as working" },
  { state: "broken", label: "Not working" },
  { state: "last_broken", label: "Last reported not working" },
  { state: "none", label: "No information" },
];

export function displayStatus(summary: string, lastKnown: string | null | undefined): DisplayStatus {
  if (summary === "likely_working") return "working";
  if (summary === "likely_broken") return "broken";
  if (lastKnown === "working") return "listed";
  if (lastKnown === "broken") return "last_broken";
  return "none";
}

const DAY = 24 * 60 * 60 * 1000;

export function formatAgo(iso: string, now: Date = new Date()): string {
  const days = Math.floor((now.getTime() - new Date(iso).getTime()) / DAY);
  if (days < 1) return "today";
  if (days < 2) return "yesterday";
  if (days < 60) return `${days} days ago`;
  if (days < 365) return `${Math.floor(days / 30)} months ago`;
  const years = Math.floor(days / 365);
  return years === 1 ? "1 year ago" : `${years} years ago`;
}

// "on Open Charge Map", "on the BEE list".
function onSource(source: string | null): string {
  if (!source) return "";
  return source === "bee" ? " on the BEE list" : ` on ${formatSource(source)}`;
}

export type StatusInfo = {
  summary: string;
  confidence: number;
  last_known: string | null;
  last_signal_at: string | null;
  last_source: string | null;
};

// statusHeadline says what is known and how fresh it is. when formats the
// date: relative ("12 days ago") in the live panel, a plain date on the
// server-rendered page, which may be cached.
export function statusHeadline(
  s: StatusInfo,
  when: (iso: string) => string,
): { state: DisplayStatus; title: string; detail: string } {
  const state = displayStatus(s.summary, s.last_known);
  const title = DISPLAY_STATUSES.find((d) => d.state === state)!.label;
  const at = s.last_signal_at ? when(s.last_signal_at) : "";
  const where = onSource(s.last_source);
  switch (state) {
    case "working":
      return { state, title, detail: `Confirmed ${at}${where}.` };
    case "broken":
      return { state, title, detail: `Reported ${at}${where}.` };
    case "listed":
      return { state, title, detail: `Last confirmed ${at}${where}. Nothing newer.` };
    case "last_broken":
      return { state, title, detail: `Reported ${at}${where}. Nothing newer.` };
    default:
      return { state, title, detail: "No source says whether it works." };
  }
}

export type EvidenceItem = { source: string; kind: string; status: string; note?: string; observed_at: string };

export function evidenceLine(e: EvidenceItem): string {
  const src = formatSource(e.source);
  if (e.kind === "checkin") return `Driver on ${src}: ${e.note ?? (e.status === "working" ? "charged" : "could not charge")}`;
  if (e.note) return `${src}: ${e.note}`;
  if (e.kind === "listing") return e.source === "bee" ? "Listed on the BEE list" : `Listed on ${src}`;
  return e.status === "working" ? `${src} confirmed it working` : `${src} marked it not working`;
}

// Map colours. MapLibre needs hex, so these are the --ok and --bad tokens
// converted; ring fill is the page ground, so hollow pins read as rings.
export const STATUS_COLORS = {
  light: { ok: "#2e9e52", bad: "#de3b3d", grey: "#9c9fa1", ring: "#f9fafb", halo: "#ffffff" },
  dark: { ok: "#51c672", bad: "#fa6863", grey: "#6d7277", ring: "#0d1013", halo: "#0d1013" },
};
