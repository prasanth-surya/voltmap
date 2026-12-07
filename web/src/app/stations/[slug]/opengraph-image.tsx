import { ImageResponse } from "next/og";
import { getConnectorTypes, getStation } from "@/lib/api";
import { formatDate, formatPower } from "@/lib/format";
import { statusHeadline, STATUS_COLORS } from "@/lib/status";

export const alt = "EV charger on Voltmap";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [s, types] = await Promise.all([getStation(slug), getConnectorTypes()]);
  const typeName = (code: string) => types.find((t) => t.code === code)?.name ?? code;
  const name = s?.name ?? "EV charger";
  const where = s ? [s.operator?.name, s.city].filter(Boolean).join(" · ") : "";
  const plugs = (s?.connectors ?? []).slice(0, 3);
  const h = s ? statusHeadline(s.status, s.evidence[0], formatDate) : null;
  const c = STATUS_COLORS.light;
  const mark =
    h?.state === "working"
      ? { background: c.ok }
      : h?.state === "broken"
        ? { background: c.bad }
        : { border: `4px solid ${h?.state === "last_broken" ? c.bad : c.grey}` };

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px 72px",
          background: "#f7f8fa",
          color: "#1b1f27",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 30, fontWeight: 700 }}>
          <div style={{ width: 22, height: 22, borderRadius: 11, border: "4px solid #1b1f27", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <div style={{ width: 8, height: 8, borderRadius: 4, background: c.ok }} />
          </div>
          Voltmap
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ fontSize: name.length > 36 ? 60 : 76, fontWeight: 700, lineHeight: 1.05, letterSpacing: -1.5 }}>
            {name}
          </div>
          {where && <div style={{ fontSize: 34, color: "#5b6270" }}>{where}</div>}
          {h && (
            <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 18, fontSize: 30 }}>
              <div style={{ width: 24, height: 24, borderRadius: 12, ...mark }} />
              <span>{h.title}</span>
              <span style={{ color: "#5b6270" }}>{h.detail.replace(/\. Nobody has confirmed it since\.$|\. Nothing since\.$|\. No report since\.$/, ".")}</span>
            </div>
          )}
        </div>
        <div style={{ display: "flex", gap: 16 }}>
          {plugs.map((c) => (
            <div
              key={c.id}
              style={{
                display: "flex",
                gap: 12,
                padding: "14px 24px",
                borderRadius: 18,
                background: "#ffffff",
                border: "2px solid #e3e6eb",
                fontSize: 28,
              }}
            >
              <span>{typeName(c.type)}</span>
              <span style={{ color: "#5b6270" }}>
                {formatPower(c.power_kw)}
                {c.quantity > 1 ? ` × ${c.quantity}` : ""}
              </span>
            </div>
          ))}
        </div>
      </div>
    ),
    size,
  );
}
