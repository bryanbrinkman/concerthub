"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";

import { currentUserId } from "@/auth";
import { getDb } from "@/lib/db";
import * as t from "@/lib/db/schema";
import { isUndefinedColumn } from "@/lib/resilience";
import type { WallSettings, WallSlot } from "@/components/gallery-wall";

const clamp = (n: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Number.isFinite(n) ? n : min));

const SETTING_KEYS = ["bg", "texture", "frame", "spacing"] as const;

function cleanSettings(settings: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (settings && typeof settings === "object") {
    for (const key of SETTING_KEYS) {
      const value = (settings as Record<string, unknown>)[key];
      if (typeof value === "string" && value.length <= 24) out[key] = value;
    }
  }
  return out;
}

async function cleanLayout(userId: string, layout: WallSlot[]) {
  const db = getDb();
  if (!db) return null;
  // Only the viewer's own posters can hang on their wall.
  const owned = new Set(
    (
      await db
        .select({ id: t.posters.id })
        .from(t.posters)
        .where(eq(t.posters.userId, userId))
    ).map((row) => row.id),
  );
  return layout
    .filter((slot) => slot && owned.has(String(slot.posterId)))
    .slice(0, 150)
    .map((slot, index) => ({
      posterId: String(slot.posterId),
      x: clamp(Number(slot.x), 0, 100),
      y: clamp(Number(slot.y), 0, 100),
      w: clamp(Number(slot.w), 4, 40),
      z: clamp(Math.round(Number(slot.z)), 0, 1000) || index + 1,
    }));
}

/**
 * Persist a wall. wallId null = the default wall (gallery_wall row,
 * shown on the profile); otherwise one of the collector's named
 * arrangements (wall_arrangement, owner-scoped). Bound server-side via
 * .bind from the editor page.
 */
export async function saveGalleryAction(
  wallId: string | null,
  layout: WallSlot[],
  settings: WallSettings,
) {
  const userId = await currentUserId();
  const db = getDb();
  if (!userId || !db || !Array.isArray(layout)) return;
  const clean = await cleanLayout(userId, layout);
  if (!clean) return;
  const style = cleanSettings(settings);

  if (wallId) {
    try {
      await db
        .update(t.wallArrangements)
        .set({ layout: clean, settings: style, updatedAt: new Date() })
        .where(
          and(
            eq(t.wallArrangements.id, wallId),
            eq(t.wallArrangements.userId, userId),
          ),
        );
    } catch (error) {
      console.warn("[gallery] arrangement save failed (0022 pending?):", error);
    }
  } else {
    try {
      await db
        .insert(t.galleryWalls)
        .values({ userId, layout: clean, settings: style, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: t.galleryWalls.userId,
          set: { layout: clean, settings: style, updatedAt: new Date() },
        });
    } catch (error) {
      // settings column not migrated yet (0022) — save the layout alone.
      if (!isUndefinedColumn(error)) throw error;
      await db
        .insert(t.galleryWalls)
        .values({ userId, layout: clean, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: t.galleryWalls.userId,
          set: { layout: clean, updatedAt: new Date() },
        });
    }
  }

  revalidatePath("/my-gallery");
  revalidatePath(`/u/${userId}`);
  if (wallId) revalidatePath(`/walls/${wallId}`);
}

/** Create a named arrangement, seeded from the default wall. */
export async function createArrangementAction(formData: FormData) {
  const userId = await currentUserId();
  const db = getDb();
  if (!userId || !db) return;
  const name =
    String(formData.get("name") ?? "")
      .trim()
      .slice(0, 60) || "New wall";
  let seedLayout: WallSlot[] = [];
  let seedSettings: Record<string, string> = {};
  try {
    const [main] = await db
      .select({ layout: t.galleryWalls.layout, settings: t.galleryWalls.settings })
      .from(t.galleryWalls)
      .where(eq(t.galleryWalls.userId, userId));
    seedLayout = main?.layout ?? [];
    seedSettings = main?.settings ?? {};
  } catch {
    // settings column missing — seed layout only
    try {
      const [main] = await db
        .select({ layout: t.galleryWalls.layout })
        .from(t.galleryWalls)
        .where(eq(t.galleryWalls.userId, userId));
      seedLayout = main?.layout ?? [];
    } catch {
      /* no default wall */
    }
  }
  try {
    const inserted = await db
      .insert(t.wallArrangements)
      .values({ userId, name, layout: seedLayout, settings: seedSettings })
      .returning({ id: t.wallArrangements.id });
    redirect(`/my-gallery?wall=${inserted[0].id}`);
  } catch (error) {
    if (isUndefinedColumn(error) || /relation .* does not exist/i.test(String(error))) {
      redirect("/my-gallery");
    }
    throw error;
  }
}

export async function deleteArrangementAction(formData: FormData) {
  const wallId = String(formData.get("wallId") ?? "");
  const userId = await currentUserId();
  const db = getDb();
  if (!userId || !db || !wallId) return;
  try {
    await db
      .delete(t.wallArrangements)
      .where(
        and(
          eq(t.wallArrangements.id, wallId),
          eq(t.wallArrangements.userId, userId),
        ),
      );
  } catch {
    // wall_arrangement not migrated yet (0022)
  }
  redirect("/my-gallery");
}
