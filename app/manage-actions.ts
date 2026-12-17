"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";

import { currentUserId } from "@/auth";
import { getDb } from "@/lib/db";
import * as t from "@/lib/db/schema";
import { getExpressoBeansDetails } from "@/lib/expressobeans";

/** Deletes for user-owned archive items. Ownership enforced in the WHERE. */

async function requireUserDb() {
  const userId = await currentUserId();
  const db = getDb();
  if (!userId || !db) return null;
  return { userId, db };
}

export async function deleteEphemeraAction(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const ctx = await requireUserDb();
  if (!ctx || !id) return;
  await ctx.db
    .delete(t.ephemeraItems)
    .where(
      and(eq(t.ephemeraItems.id, id), eq(t.ephemeraItems.userId, ctx.userId)),
    );
  revalidatePath("/", "layout");
}

export async function deletePhotoAction(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const ctx = await requireUserDb();
  if (!ctx || !id) return;
  await ctx.db
    .delete(t.showPhotos)
    .where(and(eq(t.showPhotos.id, id), eq(t.showPhotos.userId, ctx.userId)));
  revalidatePath("/", "layout");
}

export async function deletePosterAction(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const ctx = await requireUserDb();
  if (!ctx || !id) return;
  await ctx.db
    .delete(t.posters)
    .where(and(eq(t.posters.id, id), eq(t.posters.userId, ctx.userId)));
  revalidatePath("/", "layout");
}

const POSTER_STATES = new Set(["own", "want", "trade", "sell"]);

/**
 * One-click collection state: Have / Want / For Trade / For Sale on a
 * poster the viewer owns. No form flow — the Level-1 participation
 * primitive of the collection loop.
 */
export async function setPosterStateAction(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const state = String(formData.get("state") ?? "");
  const ctx = await requireUserDb();
  if (!ctx || !id || !POSTER_STATES.has(state)) return;
  await ctx.db
    .update(t.posters)
    .set({ state, owned: state !== "want" })
    .where(and(eq(t.posters.id, id), eq(t.posters.userId, ctx.userId)));
  revalidatePath("/", "layout");
}

/**
 * Pull the current Expresso Beans community value for a poster the viewer
 * owns and store it as the copy's market value. Owner-scoped; best-effort
 * (missing EB link, unreadable page, or a pending 0017 migration no-op).
 */
export async function refreshPosterValueAction(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const ctx = await requireUserDb();
  if (!ctx || !id) return;

  const [row] = await ctx.db
    .select({ ebId: t.posters.expressoBeansId })
    .from(t.posters)
    .where(and(eq(t.posters.id, id), eq(t.posters.userId, ctx.userId)));
  if (!row?.ebId) return;

  const details = await getExpressoBeansDetails(row.ebId);
  if (!details?.valueUsd) return;

  try {
    await ctx.db
      .update(t.posters)
      .set({
        valueCents: Math.round(details.valueUsd * 100),
        valueSource: "Expresso Beans",
        valuedAt: new Date().toISOString(),
      })
      .where(and(eq(t.posters.id, id), eq(t.posters.userId, ctx.userId)));
  } catch {
    // value_cents not migrated yet (0017)
  }
  revalidatePath("/", "layout");
}

const FLAG_ENTITIES = new Set(["show", "poster", "design", "artist", "venue"]);
const FLAG_REASONS = new Set([
  "duplicate",
  "wrong_info",
  "invalid_performer",
  "other",
]);

/**
 * Community report: any signed-in collector can flag a record as a
 * duplicate or as carrying wrong info. Flags go to the admin moderation
 * queue (/admin/integrity) — they never change the record directly.
 */
export async function reportFlagAction(formData: FormData) {
  const ctx = await requireUserDb();
  if (!ctx) return;
  const entity = String(formData.get("entity") ?? "");
  const entityId = String(formData.get("entityId") ?? "");
  const reason = String(formData.get("reason") ?? "");
  if (!FLAG_ENTITIES.has(entity) || !entityId || !FLAG_REASONS.has(reason)) {
    return;
  }
  try {
    await ctx.db.insert(t.recordFlags).values({
      entity,
      entityId,
      reason,
      detail: String(formData.get("detail") ?? "").slice(0, 1000) || null,
      reporterId: ctx.userId,
    });
  } catch {
    // record_flag not migrated yet (0018)
  }
  revalidatePath("/", "layout");
}

/**
 * Save an eBay-derived estimate (median asking price from the live comps
 * card) as the owner's poster value. The number is the owner's own
 * private field, so accepting the posted cents is equivalent to them
 * typing it — bounded and owner-scoped all the same.
 */
export async function setPosterValueFromEbayAction(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const cents = Number(formData.get("cents"));
  const ctx = await requireUserDb();
  if (!ctx || !id || !Number.isFinite(cents) || cents <= 0 || cents > 1e9) {
    return;
  }
  try {
    await ctx.db
      .update(t.posters)
      .set({
        valueCents: Math.round(cents),
        valueSource: "eBay asking (median)",
        valuedAt: new Date().toISOString(),
      })
      .where(and(eq(t.posters.id, id), eq(t.posters.userId, ctx.userId)));
  } catch {
    // value_cents not migrated yet (0017)
  }
  revalidatePath("/", "layout");
}

export async function deleteMemoryAction(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const ctx = await requireUserDb();
  if (!ctx || !id) return;
  await ctx.db
    .delete(t.memories)
    .where(and(eq(t.memories.id, id), eq(t.memories.userId, ctx.userId)));
  revalidatePath("/", "layout");
}
