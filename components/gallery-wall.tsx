"use client";

import * as React from "react";
import { Check, Download, LayoutGrid, Loader2, Minus, Plus, X } from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

/**
 * Gallery wall: posters hung on a light wall, salon style. The editor is
 * an order-based sortable grid — drag a piece onto another and they swap,
 * and the whole wall re-tidies around the new order. Positions are
 * percentages so a layout scales from phone to desktop. Also renders
 * read-only (from saved positions) for public profiles.
 */

export interface WallPosterItem {
  posterId: string;
  imageUrl: string;
  title: string;
  /** Physical print width in inches (from edition dimensions), if known. */
  widthIn?: number;
}

export interface WallSlot {
  posterId: string;
  /** % of wall width. */
  x: number;
  /** % of wall height. */
  y: number;
  /** Width as % of wall width. */
  w: number;
  /** Stacking order. */
  z: number;
}

const MIN_W = 6;
const MAX_W = 38;
/** Wall aspect (w/h) — used to convert widths into height-% for layout. */
const WALL_ASPECT = 1.6;
/** Fallback poster aspect until the real image dimensions are known. */
const POSTER_ASPECT = 0.75;
/** The floor line (height-%). Art may never cross it. */
const FLOOR_Y = 90;
/** Bottom margin above the floor + top margin. */
const ART_BOTTOM = FLOOR_Y - 2;
const ART_TOP = 4;
/** Gallery midline the arrangement anchors to (slightly above center,
 * like eye-level hanging). */
const MIDLINE = 44;
/** The wall represents this many physical inches across — an 18" print
 * hangs at 18/160 of the wall width, so sizes are true relative to each
 * other. */
const WALL_INCHES = 160;
/** Default physical width when a print has no dimensions recorded. */
const DEFAULT_WIDTH_IN = 18;

/** Wall width-% for a print, from its physical size. */
export const wallWidthFor = (item: WallPosterItem): number =>
  Math.min(
    MAX_W,
    Math.max(MIN_W, ((item.widthIn ?? DEFAULT_WIDTH_IN) / WALL_INCHES) * 100),
  );

/**
 * Salon-style auto arrangement: uniform physical spacing, columns
 * anchored on the midline, whole composition centered on the wall.
 * Order in = order out (left-to-right, top-to-bottom within a column), so
 * reordering the item list re-tidies the wall. `aspectOf` supplies each
 * poster's real width/height ratio; `widthOf` supplies its wall width
 * (physical size, or a per-poster override).
 */
/** Wall style settings — persisted with the layout. Every key maps into
 * a curated preset; unknown values fall back to the defaults. */
export interface WallSettings {
  bg?: string;
  texture?: string;
  frame?: string;
  spacing?: string;
}

export const WALL_BGS: Record<
  string,
  { label: string; top: string; mid: string; floor: string; floor2: string }
> = {
  gallery: { label: "Gallery white", top: "#efedea", mid: "#e7e4df", floor: "#cfccc6", floor2: "#b9b6b0" },
  cream: { label: "Warm cream", top: "#f3ecdd", mid: "#ece3d0", floor: "#d6cbb4", floor2: "#c0b49c" },
  charcoal: { label: "Charcoal", top: "#2a2724", mid: "#232019", floor: "#1b1816", floor2: "#131110" },
  sage: { label: "Sage", top: "#dde3d8", mid: "#d2dacb", floor: "#b7c0ae", floor2: "#9aa690" },
  oxblood: { label: "Oxblood", top: "#4a2026", mid: "#401b20", floor: "#31151a", floor2: "#241012" },
  navy: { label: "Deep navy", top: "#20283a", mid: "#1b2233", floor: "#141a28", floor2: "#0e1220" },
};

export const WALL_TEXTURES: Record<string, { label: string; css?: string }> = {
  none: { label: "Smooth" },
  linen: {
    label: "Linen",
    css: "repeating-linear-gradient(0deg, rgba(255,255,255,0.05) 0 1px, transparent 1px 3px), repeating-linear-gradient(90deg, rgba(0,0,0,0.045) 0 1px, transparent 1px 3px)",
  },
  plaster: {
    label: "Plaster",
    css: "radial-gradient(120% 90% at 30% 10%, rgba(255,255,255,0.10), transparent 60%), radial-gradient(100% 80% at 80% 50%, rgba(0,0,0,0.08), transparent 55%)",
  },
};

export const WALL_FRAMES: Record<string, { label: string; className: string }> = {
  gallery: {
    label: "White gallery",
    className: "border-[3px] border-white bg-white ring-1 ring-black/15",
  },
  black: {
    label: "Matte black",
    className: "border-[4px] border-neutral-900 bg-neutral-900 ring-1 ring-black/40",
  },
  walnut: {
    label: "Walnut",
    className: "border-[4px] border-[#5b3a24] bg-[#5b3a24] ring-1 ring-black/40",
  },
  none: { label: "Frameless", className: "" },
};

export const WALL_SPACING: Record<string, { label: string; scale: number }> = {
  tight: { label: "Tight", scale: 0.6 },
  normal: { label: "Normal", scale: 1 },
  airy: { label: "Airy", scale: 1.7 },
};

const bgOf = (s?: WallSettings) => WALL_BGS[s?.bg ?? ""] ?? WALL_BGS.gallery;
const textureOf = (s?: WallSettings) =>
  WALL_TEXTURES[s?.texture ?? ""] ?? WALL_TEXTURES.none;
export const frameClassOf = (s?: WallSettings) =>
  (WALL_FRAMES[s?.frame ?? ""] ?? WALL_FRAMES.gallery).className;
const gapScaleOf = (s?: WallSettings) =>
  (WALL_SPACING[s?.spacing ?? ""] ?? WALL_SPACING.normal).scale;
const wallBackgroundCss = (s?: WallSettings) => {
  const bg = bgOf(s);
  return `linear-gradient(180deg, ${bg.top} 0%, ${bg.mid} ${FLOOR_Y - 0.5}%, ${bg.floor} ${FLOOR_Y}%, ${bg.floor2} 100%)`;
};

export function autoArrangeWall(
  items: WallPosterItem[],
  aspectOf: (posterId: string) => number = () => POSTER_ASPECT,
  widthOf: (item: WallPosterItem) => number = wallWidthFor,
  /** Fixed posters-per-column; omit for the auto (count-based) salon look. */
  perColumn?: number,
  /** Spacing multiplier from WallSettings (tight/normal/airy). */
  gapScale = 1,
): WallSlot[] {
  const baseGapX = 2.2 * gapScale;
  const heightOf = (w: number, aspect: number) => (w / aspect) * WALL_ASPECT;
  const maxColumnH = ART_BOTTOM - ART_TOP;
  // Pack columns denser as the collection grows, so a big wall stays inside
  // its bounds (many short columns would run off the sides) instead of being
  // cropped. Small walls keep the loose 2–3-per-column salon look.
  const n = items.length;
  const perColBase =
    n <= 12 ? 2 : n <= 24 ? 3 : n <= 40 ? 4 : n <= 64 ? 5 : n <= 96 ? 6 : 7;
  // A single piece can never be taller than the whole art band — a very
  // tall/narrow print is width-clamped so it fits instead of clipping the
  // floor or its neighbors.
  const fit = (w: number, aspect: number): { w: number; h: number } => {
    let height = heightOf(w, aspect);
    if (height > maxColumnH) {
      w = (w * maxColumnH) / height;
      height = maxColumnH;
    }
    return { w, h: height };
  };

  interface ColumnEntry { item: WallPosterItem; w: number; h: number }

  const build = (scale: number) => {
    // Gaps scale with the composition, so shrinking to fit actually reduces
    // total width (fixed gaps would otherwise block convergence).
    const gapX = baseGapX * scale;
    const gapY = gapX * WALL_ASPECT;
    const columns: Array<{ entries: ColumnEntry[]; w: number; h: number }> = [];
    let index = 0;
    while (index < items.length) {
      const entries: ColumnEntry[] = [];
      let columnH = 0;
      // Organic column heights: vary per column so rows don't line up into a
      // grid. Deterministic from the leading poster.
      const maxThisColumn =
        perColumn && perColumn > 0
          ? perColumn
          : perColBase + Math.round(rand01(items[index].posterId));
      while (index < items.length && entries.length < maxThisColumn) {
        // True-to-size: width from physical dimensions, height-clamped.
        const rawW = Math.max(2.2, widthOf(items[index]) * scale);
        const { w, h } = fit(rawW, aspectOf(items[index].posterId));
        if (entries.length > 0 && columnH + gapY + h > maxColumnH) break;
        entries.push({ item: items[index], w, h });
        columnH += (entries.length > 1 ? gapY : 0) + h;
        index++;
      }
      columns.push({
        entries,
        w: Math.max(...entries.map((e) => e.w)),
        h: columnH,
      });
    }
    const totalW =
      columns.reduce((sum, c) => sum + c.w, 0) + gapX * (columns.length - 1);
    return { columns, totalW, gapX, gapY };
  };

  // Fit-to-width: shrink until the whole composition fits the wall, iterating
  // because the min-width floor makes one pass imperfect. Guarantees nothing
  // is cropped, however many posters there are.
  let scale = 1;
  let result = build(scale);
  for (let guard = 0; result.totalW > 94 && guard < 6; guard++) {
    scale *= 94 / result.totalW;
    result = build(scale);
  }
  const { columns, totalW, gapX, gapY } = result;

  // Center the whole composition horizontally on the wall.
  const slots: WallSlot[] = [];
  let x = Math.max(1, (100 - totalW) / 2);
  for (const column of columns) {
    // Vertical anchor: near the eye-level midline, then a deterministic
    // stagger within the column's slack so the wall reads salon-hung, not
    // gridded — bounded so nothing crosses the top or the floor.
    const lo = ART_TOP;
    const hi = Math.max(ART_TOP, ART_BOTTOM - column.h);
    const centered = Math.min(hi, Math.max(lo, MIDLINE - column.h / 2));
    const slack = hi - lo;
    const jitter = (rand01(`${column.entries[0].item.posterId}y`) - 0.5) * slack * 0.7;
    let y = Math.min(hi, Math.max(lo, centered + jitter));
    for (const entry of column.entries) {
      slots.push({
        posterId: entry.item.posterId,
        x: x + (column.w - entry.w) / 2,
        y,
        w: entry.w,
        z: slots.length + 1,
      });
      y += entry.h + gapY;
    }
    x += column.w + gapX;
  }
  return slots;
}

/** Deterministic 0–1 pseudo-random from a string (stable across renders;
 * Math.random is unavailable here and would reshuffle every paint). */
function rand01(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

/** Reading order (left-to-right by column, then top-to-bottom) from saved
 * positions, so an existing layout re-derives a stable item order. */
function orderFromSlots(slots: WallSlot[]): string[] {
  return [...slots]
    .sort((a, b) => (Math.abs(a.x - b.x) > 4 ? a.x - b.x : a.y - b.y))
    .map((s) => s.posterId);
}

/** Read-only wall (public profiles): render saved positions as-is. */
function StaticWall({
  items,
  layout,
  settings,
}: {
  items: WallPosterItem[];
  layout: WallSlot[];
  settings?: WallSettings;
}) {
  const itemById = new Map(items.map((item) => [item.posterId, item]));
  const slots = layout.filter((s) => itemById.has(s.posterId));
  const texture = textureOf(settings);
  return (
    <div
      className="relative w-full overflow-hidden rounded-xl border border-white/10 aspect-[8/5]"
      style={{ background: wallBackgroundCss(settings) }}
    >
      {texture.css ? (
        <div
          className="pointer-events-none absolute inset-0"
          style={{ backgroundImage: texture.css }}
        />
      ) : null}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(90%_60%_at_50%_0%,rgba(255,255,255,0.4),transparent_60%)]" />
      {slots.map((slot) => {
        const item = itemById.get(slot.posterId);
        if (!item) return null;
        return (
          <div
            key={slot.posterId}
            style={{ left: `${slot.x}%`, top: `${slot.y}%`, width: `${slot.w}%`, zIndex: slot.z }}
            className="absolute"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={item.imageUrl}
              alt={item.title}
              loading="lazy"
              className={cn(
                "w-full shadow-[0_9px_22px_-6px_rgba(0,0,0,0.5)]",
                frameClassOf(settings),
              )}
            />
          </div>
        );
      })}
    </div>
  );
}

export function GalleryWall({
  items,
  initialLayout,
  initialSettings,
  editable,
  onSave,
}: {
  /** Every poster available for the wall (with artwork). */
  items: WallPosterItem[];
  initialLayout?: WallSlot[];
  initialSettings?: WallSettings;
  editable?: boolean;
  /** Server action persisting the layout + wall style. */
  onSave?: (layout: WallSlot[], settings: WallSettings) => Promise<void>;
}) {
  const itemById = React.useMemo(
    () => new Map(items.map((item) => [item.posterId, item])),
    [items],
  );

  if (!editable) {
    const layout =
      initialLayout && initialLayout.length > 0
        ? initialLayout
        : autoArrangeWall(
            items,
            undefined,
            undefined,
            undefined,
            gapScaleOf(initialSettings),
          );
    return (
      <StaticWall items={items} layout={layout} settings={initialSettings} />
    );
  }

  return (
    <EditableWall
      items={items}
      itemById={itemById}
      initialLayout={initialLayout}
      initialSettings={initialSettings}
      onSave={onSave}
    />
  );
}

function EditableWall({
  items,
  itemById,
  initialLayout,
  initialSettings,
  onSave,
}: {
  items: WallPosterItem[];
  itemById: Map<string, WallPosterItem>;
  initialLayout?: WallSlot[];
  initialSettings?: WallSettings;
  onSave?: (layout: WallSlot[], settings: WallSettings) => Promise<void>;
}) {
  // The wall is an ordered list of poster ids. Positions are DERIVED from
  // that order via autoArrangeWall, so any reorder re-tidies the wall.
  const [order, setOrder] = React.useState<string[]>(() => {
    const saved = (initialLayout ?? []).filter((s) => itemById.has(s.posterId));
    return saved.length > 0
      ? orderFromSlots(saved)
      : items.map((i) => i.posterId);
  });
  // Per-poster width override (the +/- control); otherwise physical size.
  const [sizeOverride, setSizeOverride] = React.useState<Map<string, number>>(
    new Map(),
  );
  // Posters-per-column: null = auto (count-based). A fixed value lets you
  // stack more (or fewer) in each column than the auto amount. Remembered
  // per browser so the editor restores your choice.
  const [perColumn, setPerColumn] = React.useState<number | null>(null);
  React.useEffect(() => {
    const saved = window.localStorage.getItem("cc-gallery-percol");
    if (saved && saved !== "auto") {
      const n = Number(saved);
      if (Number.isFinite(n) && n >= 1) setPerColumn(n);
    }
  }, []);
  const changePerColumn = (next: number | null) => {
    setPerColumn(next);
    window.localStorage.setItem("cc-gallery-percol", next === null ? "auto" : String(next));
    setDirty(true);
  };
  const [selected, setSelected] = React.useState<string | null>(null);
  const [dragId, setDragId] = React.useState<string | null>(null);
  const [dragPos, setDragPos] = React.useState<{ x: number; y: number } | null>(null);
  const [dirty, setDirty] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [savedFlash, setSavedFlash] = React.useState(false);

  const wallRef = React.useRef<HTMLDivElement>(null);
  const pointerOffset = React.useRef({ x: 0, y: 0 });
  const lastIndex = React.useRef<number>(-1);

  // Measured image aspects (drive tidy heights); recompute layout when new
  // measurements land.
  const aspects = React.useRef(new Map<string, number>());
  const [measured, setMeasured] = React.useState(0);
  const aspectOf = React.useCallback(
    (posterId: string) => aspects.current.get(posterId) ?? POSTER_ASPECT,
    [],
  );
  const widthOf = React.useCallback(
    (item: WallPosterItem) => sizeOverride.get(item.posterId) ?? wallWidthFor(item),
    [sizeOverride],
  );

  const onWall = React.useMemo(
    () => order.map((id) => itemById.get(id)).filter((i): i is WallPosterItem => Boolean(i)),
    [order, itemById],
  );

  // Preload every poster's true aspect ratio so the layout spaces tall
  // pieces correctly from the start (otherwise they default to 3:4, get
  // under-spaced, and overlap). Resolves once all are known.
  const loadAspects = React.useCallback(async () => {
    const missing = onWall.filter((it) => !aspects.current.has(it.posterId));
    if (missing.length === 0) return;
    await Promise.all(
      missing.map(
        (it) =>
          new Promise<void>((resolve) => {
            const img = new Image();
            img.onload = () => {
              if (img.naturalWidth && img.naturalHeight) {
                aspects.current.set(
                  it.posterId,
                  img.naturalWidth / img.naturalHeight,
                );
              }
              resolve();
            };
            img.onerror = () => resolve();
            img.src = it.imageUrl;
          }),
      ),
    );
    setMeasured((n) => n + 1);
  }, [onWall]);

  React.useEffect(() => {
    void loadAspects();
  }, [loadAspects]);

  // Wall style (background / texture / frames / spacing) — saved with
  // the layout and applied live. Declared before the layout memo, which
  // depends on the spacing setting.
  const [settings, setSettings] = React.useState<WallSettings>(
    initialSettings ?? {},
  );
  const setStyle = (key: keyof WallSettings, value: string) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
  };

  // Positions derived from order + sizes. Recomputed on any of those (or a
  // new measurement) — this is what makes the wall reflow on reorder.
  const layout = React.useMemo(
    () => {
      const slots = autoArrangeWall(
        onWall,
        aspectOf,
        widthOf,
        perColumn ?? undefined,
        gapScaleOf(settings),
      );
      return new Map(slots.map((s) => [s.posterId, s]));
    },
    // measured is a dep so tidy heights refine as art loads
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [onWall, widthOf, measured, perColumn, settings.spacing],
  );
  const hPctOf = (slot: WallSlot) => (slot.w / aspectOf(slot.posterId)) * WALL_ASPECT;

  const markDirty = () => setDirty(true);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>, posterId: string) => {
    const wall = wallRef.current;
    const slot = layout.get(posterId);
    if (!wall || !slot) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = wall.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * 100;
    const py = ((e.clientY - rect.top) / rect.height) * 100;
    pointerOffset.current = { x: px - slot.x, y: py - slot.y };
    lastIndex.current = -1;
    setDragId(posterId);
    setDragPos({ x: slot.x, y: slot.y });
    setSelected(posterId);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const wall = wallRef.current;
    if (!dragId || !wall) return;
    const rect = wall.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * 100;
    const py = ((e.clientY - rect.top) / rect.height) * 100;
    const dragged = layout.get(dragId);
    const dragW = dragged?.w ?? 15;
    const dragH = dragged ? hPctOf(dragged) : 20;
    // The dragged piece follows the pointer (clamped to wall + floor).
    setDragPos({
      x: Math.min(100 - dragW, Math.max(0, px - pointerOffset.current.x)),
      y: Math.min(Math.max(0, ART_BOTTOM - dragH), Math.max(0, py - pointerOffset.current.y)),
    });

    // Target insertion point in the reading-order list (columns left→right,
    // top→bottom) from the pointer — works over pieces AND in the gaps and
    // empty space, so you can drop into a new column (far left/right) or add
    // to an existing one. Moving the item to that index makes the wall flow
    // it into place and re-tidy around it.
    const others = order.filter((id) => id !== dragId);
    let idx = others.length; // default: new rightmost column
    for (let i = 0; i < others.length; i++) {
      const s = layout.get(others[i]);
      if (!s) continue;
      const cy = s.y + hPctOf(s) / 2;
      if (px < s.x) {
        idx = i; // pointer is in the gap left of this column
        break;
      }
      if (px <= s.x + s.w && py < cy) {
        idx = i; // same column, above this piece
        break;
      }
    }
    if (idx !== lastIndex.current) {
      lastIndex.current = idx;
      setOrder((list) => {
        const without = list.filter((id) => id !== dragId);
        without.splice(idx, 0, dragId);
        return without;
      });
      markDirty();
    }
  };

  const onPointerUp = () => {
    // Release: the piece animates from its free drag position into its
    // (possibly new) tidy slot.
    setDragId(null);
    setDragPos(null);
    lastIndex.current = -1;
  };

  const resize = (posterId: string, delta: number) => {
    const item = itemById.get(posterId);
    if (!item) return;
    const current = sizeOverride.get(posterId) ?? wallWidthFor(item);
    const next = Math.min(MAX_W, Math.max(MIN_W, current + delta));
    setSizeOverride((map) => new Map(map).set(posterId, next));
    markDirty();
  };

  const removeFromWall = (posterId: string) => {
    setOrder((list) => list.filter((id) => id !== posterId));
    setSelected(null);
    markDirty();
  };

  const offWall = items.filter((item) => !order.includes(item.posterId));

  const save = async () => {
    if (!onSave) return;
    setSaving(true);
    try {
      // Guarantee true aspects before computing the layout we persist, so
      // the saved (and public) wall never has overlapping tall pieces.
      await loadAspects();
      await onSave(
        autoArrangeWall(
          onWall,
          aspectOf,
          widthOf,
          perColumn ?? undefined,
          gapScaleOf(settings),
        ),
        settings,
      );
      setDirty(false);
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 2500);
    } finally {
      setSaving(false);
    }
  };

  const [exporting, setExporting] = React.useState(false);

  /** Render the current wall to a JPEG and download it. Images are re-loaded
   * with CORS so the canvas isn't tainted; any that can't (a non-CORS host)
   * fall back to a neutral rectangle rather than breaking the export. */
  const downloadImage = async () => {
    setExporting(true);
    try {
      const W = 2000;
      const H = Math.round((W * 5) / 8);
      const canvas = document.createElement("canvas");
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      // Wall background + floor (mirrors the on-screen gradient + chosen
      // wall color).
      const wallBg = bgOf(settings);
      const bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, wallBg.top);
      bg.addColorStop((FLOOR_Y - 0.5) / 100, wallBg.mid);
      bg.addColorStop(FLOOR_Y / 100, wallBg.floor);
      bg.addColorStop(1, wallBg.floor2);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      const placed = onWall
        .map((item) => ({ item, slot: layout.get(item.posterId) }))
        .filter(
          (p): p is { item: WallPosterItem; slot: WallSlot } => Boolean(p.slot),
        );

      const images = await Promise.all(
        placed.map(
          ({ item }) =>
            new Promise<HTMLImageElement | null>((resolve) => {
              const img = new Image();
              img.crossOrigin = "anonymous";
              img.onload = () => resolve(img);
              img.onerror = () => resolve(null);
              img.src = item.imageUrl;
            }),
        ),
      );

      const frame = Math.max(2, W * 0.0022);
      placed.forEach(({ slot }, i) => {
        const img = images[i];
        const x = (slot.x / 100) * W;
        const y = (slot.y / 100) * H;
        const w = (slot.w / 100) * W;
        // Height from the image's OWN dimensions so the aspect is exact and
        // thin posters are never stretched wider; fall back to the layout
        // height only for images that failed to load.
        const h =
          img && img.naturalWidth
            ? w * (img.naturalHeight / img.naturalWidth)
            : (hPctOf(slot) / 100) * H;
        ctx.save();
        ctx.shadowColor = "rgba(0,0,0,0.35)";
        ctx.shadowBlur = W * 0.006;
        ctx.shadowOffsetY = W * 0.004;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(x - frame, y - frame, w + frame * 2, h + frame * 2);
        ctx.restore();
        if (img) ctx.drawImage(img, x, y, w, h);
        else {
          ctx.fillStyle = "#dedbd6";
          ctx.fillRect(x, y, w, h);
        }
      });

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.92),
      );
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "my-gallery-wall.jpg";
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => void save()} disabled={!dirty || saving || !onSave}>
          {saving ? <Loader2 className="animate-spin" /> : <Check />}
          {saving ? "Saving…" : savedFlash ? "Saved" : "Save wall"}
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setOrder(items.map((i) => i.posterId));
            setSizeOverride(new Map());
            markDirty();
          }}
        >
          <LayoutGrid />
          Tidy wall
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void downloadImage()}
          disabled={exporting || onWall.length === 0}
        >
          {exporting ? <Loader2 className="animate-spin" /> : <Download />}
          {exporting ? "Rendering…" : "Download JPG"}
        </Button>
        <div className="flex items-center gap-0.5 rounded-lg border border-border bg-card px-1.5 py-1">
          <span className="px-1 text-xs text-muted-foreground">Per column</span>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Fewer per column"
            onClick={() =>
              changePerColumn(
                perColumn === null || perColumn - 1 < 1 ? null : perColumn - 1,
              )
            }
          >
            <Minus />
          </Button>
          <span className="min-w-[2.25rem] text-center text-xs tabular-nums">
            {perColumn ?? "Auto"}
          </span>
          <Button
            variant="ghost"
            size="icon"
            aria-label="More per column"
            onClick={() => changePerColumn(Math.min(8, (perColumn ?? 2) + 1))}
          >
            <Plus />
          </Button>
        </div>
        <div className="flex items-center gap-1.5 rounded-lg border border-border bg-card px-2 py-1 text-xs">
          <label className="text-muted-foreground" htmlFor="wall-bg">Wall</label>
          <select
            id="wall-bg"
            value={settings.bg ?? "gallery"}
            onChange={(e) => setStyle("bg", e.target.value)}
            className="rounded bg-secondary px-1 py-0.5"
          >
            {Object.entries(WALL_BGS).map(([key, bg]) => (
              <option key={key} value={key}>{bg.label}</option>
            ))}
          </select>
          <select
            aria-label="Wall texture"
            value={settings.texture ?? "none"}
            onChange={(e) => setStyle("texture", e.target.value)}
            className="rounded bg-secondary px-1 py-0.5"
          >
            {Object.entries(WALL_TEXTURES).map(([key, tx]) => (
              <option key={key} value={key}>{tx.label}</option>
            ))}
          </select>
          <select
            aria-label="Frame style"
            value={settings.frame ?? "gallery"}
            onChange={(e) => setStyle("frame", e.target.value)}
            className="rounded bg-secondary px-1 py-0.5"
          >
            {Object.entries(WALL_FRAMES).map(([key, fr]) => (
              <option key={key} value={key}>{fr.label}</option>
            ))}
          </select>
          <select
            aria-label="Spacing"
            value={settings.spacing ?? "normal"}
            onChange={(e) => setStyle("spacing", e.target.value)}
            className="rounded bg-secondary px-1 py-0.5"
          >
            {Object.entries(WALL_SPACING).map(([key, sp]) => (
              <option key={key} value={key}>{sp.label}</option>
            ))}
          </select>
        </div>
        {selected && order.includes(selected) ? (
          <div className="flex items-center gap-1 rounded-lg border border-border bg-card px-2 py-1">
            <span className="max-w-32 truncate px-1 text-xs text-muted-foreground">
              {itemById.get(selected)?.title}
            </span>
            <Button variant="ghost" size="icon" aria-label="Smaller" onClick={() => resize(selected, -2)}>
              <Minus />
            </Button>
            <Button variant="ghost" size="icon" aria-label="Bigger" onClick={() => resize(selected, 2)}>
              <Plus />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Take off the wall"
              className="text-muted-foreground hover:text-destructive"
              onClick={() => removeFromWall(selected)}
            >
              <X />
            </Button>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            Drag a poster onto another to swap them — the wall re-tidies itself.
          </p>
        )}
      </div>

      {/* The wall */}
      <div
        ref={wallRef}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className="relative w-full select-none overflow-hidden rounded-xl border border-white/10 aspect-[8/5]"
        style={{ background: wallBackgroundCss(settings) }}
      >
        {textureOf(settings).css ? (
          <div
            className="pointer-events-none absolute inset-0"
            style={{ backgroundImage: textureOf(settings).css }}
          />
        ) : null}
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(90%_60%_at_50%_0%,rgba(255,255,255,0.4),transparent_60%)]" />
        {onWall.map((item, index) => {
          const slot = layout.get(item.posterId);
          if (!slot) return null;
          const isDragging = dragId === item.posterId;
          const pos = isDragging && dragPos ? dragPos : slot;
          return (
            <div
              key={item.posterId}
              onPointerDown={(e) => onPointerDown(e, item.posterId)}
              style={{
                left: `${pos.x}%`,
                top: `${pos.y}%`,
                width: `${slot.w}%`,
                zIndex: isDragging ? 999 : index + 1,
                touchAction: "none",
                transition: isDragging
                  ? "none"
                  : "left 0.3s cubic-bezier(0.22, 1, 0.36, 1), top 0.3s cubic-bezier(0.22, 1, 0.36, 1), width 0.3s cubic-bezier(0.22, 1, 0.36, 1)",
              }}
              className={cn(
                "group absolute cursor-grab active:cursor-grabbing",
                isDragging && "scale-[1.04] shadow-2xl",
                selected === item.posterId &&
                  !isDragging &&
                  "outline outline-2 outline-offset-2 outline-[#f5a524]",
              )}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={item.imageUrl}
                alt={item.title}
                draggable={false}
                onLoad={(e) => {
                  const img = e.currentTarget;
                  if (img.naturalWidth && img.naturalHeight) {
                    aspects.current.set(item.posterId, img.naturalWidth / img.naturalHeight);
                    setMeasured((n) => n + 1);
                  }
                }}
                className={cn(
                  "w-full shadow-[0_9px_22px_-6px_rgba(0,0,0,0.5)]",
                  frameClassOf(settings),
                )}
              />
              {/* Hover delete — take the piece off the wall; the scene
                  re-tidies around the gap. stopPropagation so the click
                  doesn't start a drag. */}
              {!isDragging ? (
                <button
                  type="button"
                  aria-label={`Take ${item.title} off the wall`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    removeFromWall(item.posterId);
                  }}
                  className={cn(
                    "absolute right-1 top-1 z-10 flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border border-white/20 bg-black/65 text-white shadow-md backdrop-blur-sm transition-opacity hover:bg-black/85 focus-visible:opacity-100 focus-visible:outline-none",
                    selected === item.posterId
                      ? "opacity-100"
                      : "opacity-0 group-hover:opacity-100",
                  )}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
          );
        })}
        {onWall.length === 0 ? (
          <p className="absolute inset-0 flex items-center justify-center text-sm text-zinc-500">
            An empty wall — add posters below.
          </p>
        ) : null}
      </div>

      {/* Off-wall tray */}
      {offWall.length > 0 ? (
        <div>
          <p className="mb-1.5 text-xs text-muted-foreground">
            Not on the wall — tap to hang:
          </p>
          <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none">
            {offWall.map((item) => (
              <button
                key={item.posterId}
                type="button"
                title={item.title}
                onClick={() => {
                  setOrder((list) => [...list, item.posterId]);
                  setSelected(item.posterId);
                  markDirty();
                }}
                className="shrink-0 cursor-pointer overflow-hidden rounded-md opacity-70 ring-1 ring-border transition-opacity hover:opacity-100"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={item.imageUrl}
                  alt={item.title}
                  className="h-16 w-12 bg-black/40 object-contain"
                />
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
