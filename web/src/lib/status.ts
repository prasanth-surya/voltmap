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

// pointCode is the one-letter state the map points endpoint sends.
export function pointCode(summary: string, lastKnown: string | null | undefined): string {
  return { working: "w", broken: "b", last_broken: "l", unconfirmed: "u" }[displayStatus(summary, lastKnown)];
}

// pointStatus reads the one-letter state the map points endpoint sends.
export function pointStatus(code: string): DisplayStatus {
  return ({ w: "working", b: "broken", l: "last_broken" } as const)[code as "w" | "b" | "l"] ?? "unconfirmed";
}

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"} ago`;

export function formatAgo(iso: string, now: Date = new Date()): string {
  const ms = now.getTime() - new Date(iso).getTime();
  if (ms < MINUTE) return "just now";
  if (ms < HOUR) return plural(Math.floor(ms / MINUTE), "minute");
  if (ms < DAY) return plural(Math.floor(ms / HOUR), "hour");
  const days = Math.floor(ms / DAY);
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

// What a driver can say went wrong. The codes are the API's.
export const PROBLEMS = [
  { code: "offline", label: "Charger off or offline", sentence: "The charger was off or offline." },
  { code: "payment", label: "App or payment failed", sentence: "The app or payment failed." },
  { code: "damaged", label: "Plug or cable damaged", sentence: "A plug or cable was damaged." },
  { code: "other", label: "Something else", sentence: "" },
] as const;

export type Problem = (typeof PROBLEMS)[number]["code"];

const problem = (code: string | undefined) => PROBLEMS.find((p) => p.code === code);

// onDate writes a date to follow a verb: "on 25 Nov 2026". The station
// page uses it, as its HTML is cached and a relative time would go stale.
export const onDate = (iso: string) => `on ${formatDate(iso)}`;

// Below this confidence a lone driver's report has faded; see the status
// engine's weights.
const reportFaded = 0.15;

// statusHeadline says what is known and how fresh it is, from the status
// and the newest piece of evidence. when formats dates: formatAgo ("12
// days ago") in the live panel, onDate on the station page.
export function statusHeadline(
  s: StatusInfo,
  newest: EvidenceItem | undefined,
  when: (iso: string) => string,
): { state: DisplayStatus; title: string; detail: string } {
  const state = displayStatus(s.summary, s.last_known);
  const title = DISPLAY_STATUSES.find((d) => d.state === state)!.label;
  const say = (detail: string) => ({ state, title, detail });
  if (!newest) return say("No source says whether it works.");

  const at = when(newest.observed_at);
  if (newest.kind === "report") {
    if (newest.status === "broken") {
      const why = problem(newest.note)?.sentence;
      return say(`A driver couldn’t charge here ${at}.${why ? ` ${why}` : ""}`);
    }
    if (state === "working") return say(`A driver charged here ${at}.`);
    if (s.confidence >= reportFaded) return say(`A driver charged here ${at}. One more report will confirm it.`);
    return say(`Last confirmed by a driver ${at}. Nothing since.`);
  }

  const on = `on ${formatSource(newest.source)}`;
  switch (state) {
    case "working":
      return say(`Confirmed ${on} ${at}.`);
    case "broken":
      return say(`Reported not working ${on} ${at}.`);
    case "last_broken":
      return say(`Reported not working ${on} ${at}. No report since.`);
  }
  if (newest.kind !== "listing") return say(`Last confirmed ${on} ${at}. Nothing since.`);
  if (newest.source === "bee") {
    return say(`On the government BEE list dated ${formatDate(newest.observed_at)}. Nobody has confirmed it since.`);
  }
  return say(`Mapped ${on} ${at}. Nobody has confirmed it since.`);
}

export function evidenceLine(e: EvidenceItem): string {
  const src = formatSource(e.source);
  if (e.kind === "report") {
    if (e.status === "working") return "A driver charged here";
    const p = problem(e.note);
    return p?.sentence ? `A driver couldn’t charge: ${p.label.charAt(0).toLowerCase()}${p.label.slice(1)}` : "A driver couldn’t charge";
  }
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
