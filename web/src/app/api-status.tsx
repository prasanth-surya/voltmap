import { connection } from "next/server";
import { getApiHealth } from "@/lib/api";

type Tone = "ok" | "warn" | "bad" | "idle";

const dot: Record<Tone, string> = {
  ok: "bg-ok",
  warn: "bg-warn",
  bad: "bg-bad",
  idle: "bg-border",
};

export async function ApiStatus() {
  await connection(); // checked per request, never prerendered
  const health = await getApiHealth();

  if (health.api === "down") {
    return (
      <StatusRows
        rows={[
          { label: "API", tone: "bad", value: "Not reachable" },
          { label: "Database", tone: "idle", value: "Unknown" },
        ]}
      />
    );
  }
  return (
    <StatusRows
      rows={[
        { label: "API", tone: "ok", value: "Up", detail: `${health.latencyMs} ms` },
        health.database === "connected"
          ? { label: "Database", tone: "ok", value: "Connected" }
          : { label: "Database", tone: "warn", value: "Not reachable" },
      ]}
    />
  );
}

export function ApiStatusSkeleton() {
  return (
    <StatusRows
      busy
      rows={[
        { label: "API", tone: "idle", value: "Checking…" },
        { label: "Database", tone: "idle", value: "Checking…" },
      ]}
    />
  );
}

function StatusRows({
  rows,
  busy = false,
}: {
  rows: { label: string; tone: Tone; value: string; detail?: string }[];
  busy?: boolean;
}) {
  return (
    <dl className="divide-y divide-border" aria-busy={busy} role="status">
      {rows.map((row) => (
        <div key={row.label} className="flex h-12 items-center justify-between px-5">
          <dt className="text-sm text-muted">{row.label}</dt>
          <dd className="flex items-center gap-2 text-sm font-medium">
            <span className={`size-2 rounded-full ${dot[row.tone]}`} aria-hidden="true" />
            {row.value}
            {row.detail && (
              <span className="font-normal tabular-nums text-muted">{row.detail}</span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
