"use client";

import { useState } from "react";
import { StatusMark } from "@/components/status-mark";
import { DISPLAY_STATUSES } from "@/lib/status";

const card = "rounded-xl border border-border bg-card shadow-[0_4px_16px_-8px_rgb(15_23_42/0.25)]";

function KeyList() {
  return (
    <>
      {/* Down the first column, how long since anyone saw it work; down
          the second, never and failures. */}
      <ul aria-label="Map key" className="grid grid-flow-col grid-cols-2 grid-rows-3 gap-x-4 gap-y-1.5">
        {DISPLAY_STATUSES.map(({ state, label }) => (
          <li key={state} className="flex items-center gap-1.5">
            <StatusMark state={state} />
            {label}
          </li>
        ))}
      </ul>
      <p className="mt-2 border-t border-border pt-2">Larger pin: 50 kW or faster</p>
    </>
  );
}

// The key sits open on a wide screen. On a phone it is a button, so it
// never covers the map's own controls.
export function Legend() {
  const [open, setOpen] = useState(false);
  return (
    <div className="pointer-events-auto text-xs text-muted">
      <div className={`hidden px-3 py-2.5 md:block ${card}`}>
        <KeyList />
      </div>
      <div className="md:hidden">
        {open && (
          <div id="map-key" className={`mb-2 px-3 py-2.5 text-[13px] ${card}`}>
            <KeyList />
          </div>
        )}
        <button
          type="button"
          aria-expanded={open}
          aria-controls="map-key"
          onClick={() => setOpen((o) => !o)}
          className={`flex h-10 items-center gap-2 px-3.5 text-[15px] font-medium text-fg ${card}`}
        >
          <span className="flex -space-x-1" aria-hidden="true">
            <StatusMark state="working" />
            <StatusMark state="never" />
            <StatusMark state="broken" />
          </span>
          {open ? "Hide key" : "Key"}
        </button>
      </div>
    </div>
  );
}
