import { BRAND_LOGOS } from "@/lib/brand-logos";

// Each size fits a logo into a slot: wide wordmarks use the width, emblems
// the height. A make with no logo gets its initial in a circle the height of
// the slot; too small to read, it's left out.
const MARK = {
  lg: { h: 40, w: 84, text: ["text-lg", "text-sm", "text-xs"] },
  md: { h: 28, w: 64, text: ["text-sm", "text-[11px]", "text-[9px]"] },
  sm: { h: 14, w: 36, text: null },
};

// A wide logo is a wordmark: it spells the make's name.
export const isWordmark = (make: string) => (BRAND_LOGOS[make]?.aspect ?? 1) >= 2;

export function BrandMark({ make, size }: { make: string; size: keyof typeof MARK }) {
  const logo = BRAND_LOGOS[make];
  const { h, w, text } = MARK[size];
  if (logo) {
    const height = Math.min(h, w / logo.aspect);
    return (
      <svg
        viewBox={logo.viewBox}
        width={Math.round(height * logo.aspect)}
        height={Math.round(height)}
        fill="currentColor"
        aria-hidden="true"
        className="shrink-0"
      >
        {logo.paths.map((p, i) => (
          <path key={i} d={p.d} transform={p.t} fillRule={p.evenodd ? "evenodd" : undefined} />
        ))}
      </svg>
    );
  }
  if (!text) return null;
  const letters = make[0];
  return (
    <span
      aria-hidden="true"
      style={{ width: h, height: h }}
      className={`grid shrink-0 place-items-center rounded-full border-[1.5px] border-current font-semibold tracking-tight ${text[letters.length - 1]}`}
    >
      {letters}
    </span>
  );
}
