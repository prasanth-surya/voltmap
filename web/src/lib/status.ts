import { formatDate, formatSource } from "./format";

// What the map shows for a station; the API works it out (see stateSQL in
// the store). Working and not working come from the status engine.
// Otherwise the state says how long ago anyone saw the station work: a
// listing, however official, is never a confirmation.
export type DisplayStatus = "working" | "lapsed" | "stale" | "never" | "broken" | "last_broken";

// In the order the map key lists them.
export const DISPLAY_STATUSES: { state: DisplayStatus; label: string }[] = [
  { state: "working", label: "Working" },
  { state: "lapsed", label: "Confirmed in the past year" },
  { state: "stale", label: "Confirmed over a year ago" },
  { state: "never", label: "Never confirmed" },
  { state: "broken", label: "Not working" },
  { state: "last_broken", label: "Last reported not working" },
];

export const stateLabel = (state: DisplayStatus) => DISPLAY_STATUSES.find((d) => d.state === state)!.label;

// The map points endpoint sends each state as one letter.
const CODES: Record<DisplayStatus, string> = { working: "w", lapsed: "c", stale: "o", never: "n", broken: "b", last_broken: "l" };

export function pointCode(state: DisplayStatus): string {
  return CODES[state];
}

export function pointStatus(code: string): DisplayStatus {
  return (Object.keys(CODES) as DisplayStatus[]).find((s) => CODES[s] === code) ?? "never";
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
  // Months up to two years: "1 year ago" would hide whether it is 12 or 23.
  if (days < 730) return `${Math.floor(days / 30)} months ago`;
  return `${Math.floor(days / 365)} years ago`;
}

export type StatusInfo = {
  summary: string;
  confidence: number;
  last_known: string | null;
  last_signal_at: string | null;
  last_source: string | null;
  last_confirmed_at?: string | null;
  state?: DisplayStatus;
};

// stateOf reads the API's state, or works out what it can from the summary
// for a response cached from before the API sent one.
export function stateOf(s: StatusInfo): DisplayStatus {
  if (s.state) return s.state;
  if (s.summary === "likely_working") return "working";
  if (s.summary === "likely_broken") return "broken";
  return s.last_known === "broken" ? "last_broken" : "never";
}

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
// and the evidence, newest first. It credits the confirmation or failure
// behind the state, not whatever is newest: a listing can be newer than the
// check that counts. when formats dates: formatAgo ("12 days ago") in the
// live panel, onDate on the station page.
export function statusHeadline(
  s: StatusInfo,
  evidence: EvidenceItem[],
  when: (iso: string) => string,
): { state: DisplayStatus; title: string; detail: string } {
  const state = stateOf(s);
  const say = (title: string, detail: string) => ({ state, title, detail });
  const confirmed = evidence.find((e) => e.status === "working" && e.kind !== "listing");
  const failed = evidence.find((e) => e.status === "broken");
  const lastConfirmed = confirmed
    ? `Last confirmed ${by(confirmed)} ${when(confirmed.observed_at)}.`
    : s.last_confirmed_at
      ? `Last confirmed ${when(s.last_confirmed_at)}.`
      : "";

  switch (state) {
    case "working":
      if (!confirmed) return say("Working", "");
      return say(
        "Working",
        confirmed.kind === "report"
          ? `A driver charged here ${when(confirmed.observed_at)}.`
          : `Confirmed ${by(confirmed)} ${when(confirmed.observed_at)}.`,
      );
    case "broken":
    case "last_broken": {
      const title = state === "broken" ? "Not working" : "Last reported not working";
      if (!failed) return say(title, "");
      if (failed.kind === "report") {
        const why = problem(failed.note)?.sentence;
        return say(title, `A driver couldn’t charge here ${when(failed.observed_at)}.${why ? ` ${why}` : ""}`);
      }
      return say(title, `Reported not working ${by(failed)} ${when(failed.observed_at)}.`);
    }
    case "lapsed":
      if (confirmed?.kind === "report" && s.confidence >= reportFaded) {
        return say("Reported working", `A driver charged here ${when(confirmed.observed_at)}. One more report will confirm it.`);
      }
      return say("Not confirmed recently", lastConfirmed);
    case "stale":
      return say("Not confirmed in over a year", lastConfirmed);
  }

  const newest = evidence[0];
  if (!newest) return say("Never confirmed", "No source says whether it works.");
  if (newest.source === "bee") return say("Never confirmed", `On the government BEE list dated ${formatDate(newest.observed_at)}.`);
  if (newest.source === "ocm") return say("Never confirmed", `Listed by a mapper ${when(newest.observed_at)}.`);
  const verb = newest.source === "osm" ? "Mapped" : "Listed";
  return say("Never confirmed", `${verb} on ${formatSource(newest.source)} ${when(newest.observed_at)}.`);
}

// evidenceRows is the evidence as lines to show, newest first, with drivers
// who said the same thing one after another folded into one line dated by
// the newest of them.
export function evidenceRows(items: EvidenceItem[]): { line: string; at: string; count: number }[] {
  const rows: { line: string; at: string; count: number }[] = [];
  for (const e of items) {
    const line = evidenceLine(e);
    const last = rows.at(-1);
    if (last && e.kind === "report" && last.line.endsWith(line.replace(/^A driver/, ""))) {
      last.count++;
      if (line.startsWith("A driver")) last.line = `${last.count} drivers${line.slice("A driver".length)}`;
      continue;
    }
    rows.push({ line, at: e.observed_at, count: 1 });
  }
  return rows;
}

// by says who stood behind a piece of evidence. Open Charge Map is credited
// on the map and the data page; next to a station, what matters is that a
// driver or a mapper said it.
function by(e: EvidenceItem): string {
  if (e.kind === "report" || e.kind === "checkin") return "by a driver";
  if (e.source === "ocm") return "by a mapper";
  return `on ${formatSource(e.source)}`;
}

export function evidenceLine(e: EvidenceItem): string {
  const lower = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
  if (e.kind === "report") {
    if (e.status === "working") return "A driver charged here";
    const p = problem(e.note);
    return p?.sentence ? `A driver couldn’t charge: ${lower(p.label)}` : "A driver couldn’t charge";
  }
  if (e.kind === "checkin") {
    return `A driver checked in: ${lower(e.note ?? (e.status === "working" ? "Charged" : "Could not charge"))}`;
  }
  if (e.kind === "listing") {
    if (e.source === "bee") return "On the government BEE list";
    if (e.source === "ocm") return "Listed by a mapper";
    return `${e.source === "osm" ? "Mapped" : "Listed"} on ${formatSource(e.source)}`;
  }
  const marked = e.status === "working" ? "Marked working" : "Marked not working";
  if (e.source === "ocm") return `${marked} ${by(e)}`;
  return e.note ? `${e.note} ${by(e)}` : `${marked} ${by(e)}`;
}

// Map colours. MapLibre needs hex, so these are the --ok and --bad tokens
// converted. Ring is the page ground, so hollow pins read as rings; grey
// keeps 3:1 against the basemap.
export const STATUS_COLORS = {
  light: { ok: "#2e9e52", bad: "#de3b3d", grey: "#7c8187", ring: "#f9fafb", halo: "#ffffff" },
  dark: { ok: "#51c672", bad: "#fa6863", grey: "#8a9096", ring: "#0d1013", halo: "#0d1013" },
};
