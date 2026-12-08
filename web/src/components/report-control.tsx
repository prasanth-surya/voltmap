"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { CheckIcon, CloseIcon } from "@/app/_map/icons";
import { ReportError, sendReport, withdrawReport } from "@/lib/browser-api";
import { canUndo, clearMine, isNewest, parseMine, readMine, saveMine, subscribeMine, type Outcome } from "@/lib/report";
import { formatAgo, PROBLEMS, type Problem } from "@/lib/status";
import type { Station } from "@/lib/types";

type Props = {
  station: Station;
  // Called with the station as it stands after a report or an undo.
  onChange: (s: Station) => void;
};

const choice =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-raised px-3 text-[15px] font-medium shadow-sm transition-colors duration-150 hover:bg-raised-hover disabled:cursor-default disabled:opacity-60 md:min-h-10 md:text-sm";
const link = "font-medium underline decoration-fg/30 underline-offset-4 hover:decoration-fg disabled:opacity-60";

function message(e: unknown): string {
  if (e instanceof ReportError && e.reason === "limited") {
    const minutes = Math.max(1, Math.ceil(e.retryAfter / 60));
    return `Too many reports from this phone or network. Try again in ${minutes === 1 ? "a minute" : `${minutes} minutes`}.`;
  }
  return "Couldn’t send that. Check your connection and try again.";
}

// ReportControl asks a driver whether the charger worked. It sits at the
// foot of the status block, the thing it changes.
export function ReportControl({ station, onChange }: Props) {
  const slug = station.slug;
  const mine = parseMine(useSyncExternalStore(subscribeMine, () => readMine(slug), () => null));
  const [step, setStep] = useState<"ask" | "problem">("ask");
  const [changing, setChanging] = useState(false); // asking again over today's report
  const [sending, setSending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [thanked, setThanked] = useState(false);
  const label = useId();

  // Buttons disappear as the steps change, so focus is moved on purpose
  // rather than dropped to the page.
  const box = useRef<HTMLDivElement>(null);
  const focusNext = useRef<"first" | "box" | null>(null);
  useEffect(() => {
    const target = focusNext.current;
    focusNext.current = null;
    if (target === "first") box.current?.querySelector<HTMLButtonElement>("button")?.focus();
    if (target === "box") box.current?.focus();
  });

  function go(next: "ask" | "problem") {
    setStep(next);
    setError(null);
    focusNext.current = "first";
  }

  async function send(outcome: Outcome, problem?: Problem) {
    setSending(problem ?? outcome);
    setError(null);
    try {
      const updated = await sendReport(slug, outcome, problem);
      saveMine(slug, { outcome, problem, at: new Date().toISOString() });
      setStep("ask");
      setChanging(false);
      setThanked(true);
      focusNext.current = "box";
      onChange(updated);
    } catch (e) {
      setError(message(e));
    } finally {
      setSending(null);
    }
  }

  async function undo() {
    setSending("undo");
    setError(null);
    try {
      onChange(await withdrawReport(slug));
      clearMine(slug);
      setThanked(false);
      focusNext.current = "first";
    } catch (e) {
      if (e instanceof ReportError && e.reason === "gone") {
        clearMine(slug);
        setThanked(false);
      } else {
        setError(message(e));
      }
    } finally {
      setSending(null);
    }
  }

  const busy = sending !== null;
  const alert = error && (
    <p role="alert" className="mt-2 text-sm text-bad">
      {error}
    </p>
  );

  if (mine && !changing) {
    const said = mine.outcome === "working" ? "it worked" : "it didn’t work";
    // When the status above already quotes this report, say whose it is
    // rather than repeat it.
    const quoted = isNewest(mine, station.evidence);
    return (
      <div ref={box} tabIndex={-1} className="mt-3 border-t border-fg/10 pt-2.5 text-sm outline-none">
        <div className="flex items-baseline justify-between gap-3" aria-live="polite">
          <p className="min-w-0 text-muted">
            {thanked ? (
              <>
                <span className="font-medium text-fg">Thanks.</span> {quoted ? "That’s your report." : `You said ${said}.`}
              </>
            ) : quoted ? (
              "That was you."
            ) : (
              `You said ${said} ${formatAgo(mine.at)}.`
            )}
          </p>
          {canUndo(mine) ? (
            <button type="button" onClick={undo} disabled={busy} className={`shrink-0 ${link}`}>
              {sending === "undo" ? "Undoing…" : "Undo"}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setChanging(true);
                go("ask");
              }}
              className={`shrink-0 ${link}`}
            >
              Change
            </button>
          )}
        </div>
        {alert}
      </div>
    );
  }

  return (
    <div className="mt-3 border-t border-fg/10 pt-3">
      {step === "ask" ? (
        <>
          <p id={label} className="text-sm font-medium">
            Tried charging here?
          </p>
          <div ref={box} role="group" aria-labelledby={label} className="mt-2 grid grid-cols-2 gap-2">
            <button type="button" onClick={() => send("working")} disabled={busy} className={choice}>
              <CheckIcon className="size-4 text-ok" />
              {sending === "working" ? "Sending…" : "It worked"}
            </button>
            <button type="button" onClick={() => go("problem")} disabled={busy} className={choice}>
              <CloseIcon className="size-4 text-bad" />
              It didn’t
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="flex items-baseline justify-between gap-3">
            <p id={label} className="text-sm font-medium">
              What went wrong?
            </p>
            <button type="button" onClick={() => go("ask")} disabled={busy} className={`text-sm text-muted ${link}`}>
              Back
            </button>
          </div>
          <div ref={box} role="group" aria-labelledby={label} className="mt-2 grid grid-cols-2 gap-2">
            {PROBLEMS.map((p) => (
              <button
                key={p.code}
                type="button"
                onClick={() => send("broken", p.code)}
                disabled={busy}
                className={`${choice} justify-start px-3 py-2 text-left leading-snug`}
              >
                {sending === p.code ? "Sending…" : p.label}
              </button>
            ))}
          </div>
        </>
      )}
      {changing && step === "ask" && (
        <button type="button" onClick={() => setChanging(false)} className={`mt-2 text-sm text-muted ${link}`}>
          Keep my report
        </button>
      )}
      {alert}
    </div>
  );
}
