import { formatDate, formatSource } from "./format";

// What a driver sees. Only recent confirmations count as working; a
// listing, however official, is "not confirmed".
export type DisplayStatus = "working" | "unconfirmed" | "broken" | "last_broken";

export const DISPLAY_STATUSES: { state: DisplayStatus; label: string }[] = [
  { state: "working", label: "Working" },
  { state: "unconfirmed", label: "Not confirmed" },
  { state: "broken", label: "Not working" },
  { state: "last_broken", label: "Last reported not working" },
];

export function displayStatus(summary: string, lastKnown: string | null | undefined): DisplayStatus {
  if (summary === "likely_working") return "working";
  if (summary === "likely_broken") return "broken";
  if (lastKnown === "broken") return "last_broken";
  return "unconfirmed";
}

// pointStatus reads the one-letter state the map points endpoint sends.
export function pointStatus(code: string): DisplayStatus {
  return ({ w: "working", b: "broken", l: "last_broken" } as const)[code as "w" | "b" | "l"] ?? "unconfirmed";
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

export type StatusInfo = {
  summary: string;
  confidence: number;
  last_known: string | null;
  last_signal_at: string | null;
  last_source: string | null;
};

export type EvidenceItem = { source: string; kind: string; status: string; note?: string; observed_at: string };

// statusHeadline says what is known and how fresh it is, from the status
// and the newest piece of evidence. when formats dates: relative ("12 days
// ago") in the live panel, a plain date on the server-rendered page.
export function statusHeadline(
  s: StatusInfo,
  newest: EvidenceItem | undefined,
  when: (iso: string) => string,
): { state: DisplayStatus; title: string; detail: string } {
  const state = displayStatus(s.summary, s.last_known);
  const title = DISPLAY_STATUSES.find((d) => d.state === state)!.label;
  if (!newest) return { state, title, detail: "No source says whether it works." };

  const at = when(newest.observed_at);
  const on = `on ${formatSource(newest.source)}`;
  switch (state) {
    case "working":
      return { state, title, detail: `Confirmed ${at} ${on}.` };
    case "broken":
      return { state, title, detail: `Reported not working ${at} ${on}.` };
    case "last_broken":
      return { state, title, detail: `Reported not working ${at} ${on}. No report since.` };
  }
  if (newest.kind !== "listing") {
    return { state, title, detail: `Last confirmed ${at} ${on}. Nothing since.` };
  }
  if (newest.source === "bee") {
    return {
      state,
      title,
      detail: `On the government BEE list dated ${formatDate(newest.observed_at)}. Nobody has confirmed it since.`,
    };
  }
  return { state, title, detail: `Mapped ${at} ${on}. Nobody has confirmed it since.` };
}

export function evidenceLine(e: EvidenceItem): string {
  const src = formatSource(e.source);
  if (e.kind === "checkin") {
    const what = e.note ?? (e.status === "working" ? "Charged" : "Could not charge");
    return `Driver on ${src}: ${what.charAt(0).toLowerCase()}${what.slice(1)}`;
  }
  if (e.kind === "listing") return e.source === "bee" ? "On the government BEE list" : `Mapped on ${src}`;
  if (e.note) return `${e.note} on ${src}`;
  return e.status === "working" ? `Marked working on ${src}` : `Marked not working on ${src}`;
}

// Map colours. MapLibre needs hex, so these are the --ok and --bad tokens
// converted. Ring is the page ground, so hollow pins read as rings; grey
// keeps 3:1 against the basemap.
export const STATUS_COLORS = {
  light: { ok: "#2e9e52", bad: "#de3b3d", grey: "#7c8187", ring: "#f9fafb", halo: "#ffffff" },
  dark: { ok: "#51c672", bad: "#fa6863", grey: "#8a9096", ring: "#0d1013", halo: "#0d1013" },
};
