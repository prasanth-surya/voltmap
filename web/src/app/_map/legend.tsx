"use client";

import { DISPLAY_STATUSES, STATUS_COLORS, type DisplayStatus } from "@/lib/status";
import { usePrefersDark } from "@/lib/use-dark";

export function Legend() {
  const c = STATUS_COLORS[usePrefersDark() ? "dark" : "light"];
  const swatch = (state: DisplayStatus) => {
    switch (state) {
      case "working":
        return { background: c.ok };
      case "broken":
        return { background: c.bad };
      case "listed":
        return { boxShadow: `inset 0 0 0 2px ${c.ok}` };
      case "last_broken":
        return { boxShadow: `inset 0 0 0 2px ${c.bad}` };
      default:
        return { boxShadow: `inset 0 0 0 2px ${c.grey}` };
    }
  };

  return (
    <div className="pointer-events-auto rounded-xl border border-border bg-card px-3 py-2 text-xs text-muted shadow-[0_4px_16px_-8px_rgb(15_23_42/0.25)]">
      <ul aria-label="Map key" className="grid grid-cols-2 gap-x-4 gap-y-1">
        {DISPLAY_STATUSES.map(({ state, label }) => (
          <li key={state} className="flex items-center gap-1.5">
            <span className="size-2.5 shrink-0 rounded-full" style={swatch(state)} aria-hidden="true" />
            {label}
          </li>
        ))}
      </ul>
      <p className="mt-1.5 border-t border-border pt-1.5">Larger dot: 50 kW or more</p>
    </div>
  );
}
