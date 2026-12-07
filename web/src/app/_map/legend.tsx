"use client";

import { SPEED_COLORS, SPEEDS } from "@/lib/speed";
import { usePrefersDark } from "@/lib/use-dark";

export function Legend() {
  const theme = usePrefersDark() ? "dark" : "light";

  return (
    <ul
      aria-label="Map key"
      className="pointer-events-auto grid grid-cols-2 gap-x-4 gap-y-1 rounded-xl border border-border bg-card px-3 py-2 text-xs text-muted shadow-[0_4px_16px_-8px_rgb(15_23_42/0.25)]"
    >
      {SPEEDS.map(({ speed, label }) => (
        <li key={speed} className="flex items-center gap-1.5">
          <span
            className="size-2.5 rounded-full ring-1 ring-card"
            style={{ background: SPEED_COLORS[theme][speed] }}
            aria-hidden="true"
          />
          {label}
        </li>
      ))}
    </ul>
  );
}
