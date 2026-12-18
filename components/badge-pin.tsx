import { badgeByKey } from "@/lib/badges";
import { cn } from "@/lib/utils";

/**
 * Enamel-pin badge: layered radial gradients give the domed-enamel
 * look — metal rim, colored enamel fill, glyph stamp, gloss highlight.
 * Pure CSS on the Concert Collect palette; no image assets.
 */

const TONES: Record<string, { rim: string; fill: string; text: string }> = {
  amber: {
    rim: "linear-gradient(145deg,#f8d891,#8a6a1f 60%,#f5a524)",
    fill: "radial-gradient(120% 120% at 30% 25%, #ffd98a 0%, #f5a524 45%, #995f08 100%)",
    text: "#2a1c04",
  },
  emerald: {
    rim: "linear-gradient(145deg,#b8f0d4,#1e5e41 60%,#34d399)",
    fill: "radial-gradient(120% 120% at 30% 25%, #a7f3d0 0%, #10b981 45%, #065f46 100%)",
    text: "#04281b",
  },
  sky: {
    rim: "linear-gradient(145deg,#bfe3ff,#1e4a6e 60%,#38bdf8)",
    fill: "radial-gradient(120% 120% at 30% 25%, #bae6fd 0%, #0ea5e9 45%, #075985 100%)",
    text: "#06293d",
  },
  rose: {
    rim: "linear-gradient(145deg,#ffc9d4,#7c2434 60%,#fb7185)",
    fill: "radial-gradient(120% 120% at 30% 25%, #fecdd3 0%, #f43f5e 45%, #881337 100%)",
    text: "#3d0714",
  },
  violet: {
    rim: "linear-gradient(145deg,#ddd2ff,#453078 60%,#a78bfa)",
    fill: "radial-gradient(120% 120% at 30% 25%, #ddd6fe 0%, #8b5cf6 45%, #4c1d95 100%)",
    text: "#1e1238",
  },
};

export function BadgePin({
  badge,
  size = "md",
  className,
}: {
  badge: string;
  size?: "sm" | "md";
  className?: string;
}) {
  const spec = badgeByKey.get(badge);
  if (!spec) return null;
  const tone = TONES[spec.tone] ?? TONES.amber;
  const px = size === "sm" ? 34 : 52;
  return (
    <span
      className={cn("group relative inline-flex flex-col items-center", className)}
      title={`${spec.label} — ${spec.description}`}
    >
      <span
        className="relative inline-flex items-center justify-center rounded-full shadow-[0_3px_8px_-2px_rgba(0,0,0,0.6)]"
        style={{ width: px, height: px, background: tone.rim, padding: px * 0.08 }}
      >
        <span
          className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-full font-serif font-bold"
          style={{
            background: tone.fill,
            color: tone.text,
            fontSize: px * (spec.glyph.length > 2 ? 0.22 : 0.34),
            letterSpacing: "-0.02em",
          }}
        >
          {spec.glyph}
          {/* enamel gloss */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-full"
            style={{
              background:
                "radial-gradient(90% 55% at 32% 18%, rgba(255,255,255,0.55) 0%, rgba(255,255,255,0.12) 38%, transparent 60%)",
            }}
          />
        </span>
      </span>
      {size === "md" ? (
        <span className="mt-1 max-w-[5.5rem] text-center text-[10px] leading-tight text-muted-foreground">
          {spec.label}
        </span>
      ) : null}
    </span>
  );
}
