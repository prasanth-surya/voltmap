import type { DisplayStatus } from "@/lib/status";

// StatusMark draws a status the way the map does. Filled means confirmed
// now; a ring means the last confirmation has lapsed, green within the
// year and grey before that; a faint ring means nobody ever confirmed it.
// An × marks anything not working.
export function StatusMark({ state, className = "size-3" }: { state: DisplayStatus; className?: string }) {
  const look = {
    working: { fill: true, color: "text-ok", faint: false },
    lapsed: { fill: false, color: "text-ok", faint: false },
    stale: { fill: false, color: "text-status-grey", faint: false },
    never: { fill: false, color: "text-status-grey", faint: true },
    broken: { fill: true, color: "text-bad", faint: false },
    last_broken: { fill: false, color: "text-bad", faint: false },
  }[state];
  const crossColour = state === "broken" ? "var(--card)" : "currentColor";
  return (
    <svg viewBox="0 0 12 12" className={`${className} shrink-0 ${look.color}`} aria-hidden="true">
      <circle
        cx="6"
        cy="6"
        r={look.fill ? 5.5 : 4.75}
        fill={look.fill ? "currentColor" : "none"}
        stroke={look.fill ? "none" : "currentColor"}
        strokeWidth={look.faint ? 1.2 : 1.5}
        strokeOpacity={look.faint ? 0.55 : 1}
      />
      {(state === "broken" || state === "last_broken") && (
        <path d="M4.2 4.2l3.6 3.6M7.8 4.2L4.2 7.8" stroke={crossColour} strokeWidth="1.4" strokeLinecap="round" />
      )}
    </svg>
  );
}
