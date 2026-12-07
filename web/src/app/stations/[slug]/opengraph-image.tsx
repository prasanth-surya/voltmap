import { ImageResponse } from "next/og";
import { getConnectorTypes, getStation } from "@/lib/api";
import { formatPower } from "@/lib/format";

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
          <div style={{ width: 22, height: 22, borderRadius: 11, background: "#1c3cb2" }} />
          Voltmap
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ fontSize: name.length > 36 ? 60 : 76, fontWeight: 700, lineHeight: 1.05, letterSpacing: -1.5 }}>
            {name}
          </div>
          {where && <div style={{ fontSize: 34, color: "#5b6270" }}>{where}</div>}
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
