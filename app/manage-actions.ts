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

/** "I was there": attach a canonical show to the viewer's archive —
 * attendance is independent of owning or wanting any poster from it. */
export async function attendShowAction(formData: FormData) {
  const showId = String(formData.get("showId") ?? "");
  const ctx = await requireUserDb();
  if (!ctx || !showId) return;
  const [show] = await ctx.db
    .select({ id: t.shows.id })
    .from(t.shows)
    .where(eq(t.shows.id, showId));
  if (!show) return;
  await ctx.db
    .insert(t.userShows)
    .values({ userId: ctx.userId, showId, attended: true })
    .onConflictDoNothing();
  revalidatePath("/", "layout");
}

const POSTER_STATUSES = new Set([
  "unknown",
  "confirmed",
  "none_known",
  "confirmed_none",
]);

/**
 * Record whether a show HAD an official poster. "confirmed" is derived
 * automatically once a poster is cataloged; the definitive negative
 * ("confirmed_none") is a strong claim, so it requires evidence — a
 * quotable source, not a hunch — and the setter is recorded.
 */
export async function setPosterStatusAction(formData: FormData) {
  const showId = String(formData.get("showId") ?? "");
  const status = String(formData.get("status") ?? "");
  const evidence = String(formData.get("evidence") ?? "").trim();
  const ctx = await requireUserDb();
  if (!ctx || !showId || !POSTER_STATUSES.has(status)) return;
  // Definitive claims carry evidence; "unknown"/"none_known" don't need it.
  if (status === "confirmed_none" && evidence.length < 10) return;
  try {
    await ctx.db
      .update(t.shows)
      .set({
        posterStatus: status,
        posterStatusEvidence: evidence || null,
        posterStatusBy: ctx.userId,
      })
      .where(eq(t.shows.id, showId));
    try {
      await ctx.db.insert(t.recordRevisions).values({
        entity: "show",
        entityId: showId,
        editorId: ctx.userId,
        change: { posterStatus: status, posterStatusEvidence: evidence || null },
      });
    } catch {
      // record_revision not migrated yet (0018)
    }
  } catch {
    // poster_status not migrated yet (0024)
  }
  revalidatePath(`/shows/${showId}`);
  revalidatePath("/contribute");
}

/** Toggle grail priority on one of the viewer's WANT-state posters. */
export async function setWantPriorityAction(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const priority = formData.get("priority") === "1";
  const ctx = await requireUserDb();
  if (!ctx || !id) return;
  try {
    await ctx.db
      .update(t.posters)
      .set({ wantPriority: priority })
      .where(and(eq(t.posters.id, id), eq(t.posters.userId, ctx.userId)));
  } catch {
    // want_priority not migrated yet (0020)
  }
  revalidatePath("/wantlist");
}

/** Save which variant the collector is hunting for on a want. */
export async function setWantedVariantAction(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const ctx = await requireUserDb();
  if (!ctx || !id) return;
  const variant = String(formData.get("wantedVariant") ?? "")
    .slice(0, 120)
    .trim();
  try {
    await ctx.db
      .update(t.posters)
      .set({ wantedVariant: variant || null })
      .where(and(eq(t.posters.id, id), eq(t.posters.userId, ctx.userId)));
  } catch {
    // wanted_variant not migrated yet (0020)
  }
  revalidatePath("/wantlist");
}

/** Opt the viewer's wantlist in or out of public sharing (default off). */
export async function setWantlistPublicAction(formData: FormData) {
  const ctx = await requireUserDb();
  if (!ctx) return;
  const isPublic = formData.get("public") === "1";
  try {
    await ctx.db
      .insert(t.userPrefs)
      .values({ userId: ctx.userId, wantlistPublic: isPublic })
      .onConflictDoUpdate({
        target: t.userPrefs.userId,
        set: { wantlistPublic: isPublic, updatedAt: new Date() },
      });
  } catch {
    // user_pref not migrated yet (0020)
  }
  revalidatePath("/wantlist");
}

const PROFILE_SECTIONS = ["wall", "stats", "timeline", "performers", "contributions"] as const;

/** Per-section profile visibility (0022). Checkbox form from the
 * owner's own profile; unchecked sections hide from public view. */
export async function setProfileSectionsAction(formData: FormData) {
  const ctx = await requireUserDb();
  if (!ctx) return;
  const sections: Record<string, boolean> = {};
  for (const key of PROFILE_SECTIONS) {
    sections[key] = formData.get(`section-${key}`) !== null;
  }
  // Opt-in attendee discovery (0023) rides along on the same form.
  const showAttendance = formData.get("show-attendance") !== null;
  try {
    await ctx.db
      .insert(t.userPrefs)
      .values({ userId: ctx.userId, profileSections: sections, showAttendance })
      .onConflictDoUpdate({
        target: t.userPrefs.userId,
        set: {
          profileSections: sections,
          showAttendance,
          updatedAt: new Date(),
        },
      });
  } catch {
    // show_attendance not migrated yet (0023) — save sections alone.
    try {
      await ctx.db
        .insert(t.userPrefs)
        .values({ userId: ctx.userId, profileSections: sections })
        .onConflictDoUpdate({
          target: t.userPrefs.userId,
          set: { profileSections: sections, updatedAt: new Date() },
        });
    } catch {
      // profile_sections not migrated yet (0022)
    }
  }
  revalidatePath(`/u/${ctx.userId}`);
}

const DIGEST_VALUES = new Set(["off", "daily", "weekly"]);

/** Email digest cadence (0023): off (default) | daily | weekly. */
export async function setDigestAction(formData: FormData) {
  const ctx = await requireUserDb();
  if (!ctx) return;
  const digest = String(formData.get("digest") ?? "off");
  if (!DIGEST_VALUES.has(digest)) return;
  try {
    await ctx.db
      .insert(t.userPrefs)
      .values({ userId: ctx.userId, digest })
      .onConflictDoUpdate({
        target: t.userPrefs.userId,
        set: { digest, updatedAt: new Date() },
      });
  } catch {
    // digest not migrated yet (0023)
  }
  revalidatePath("/activity");
}

const FLAG_ENTITIES = new Set([
  "show",
  "poster",
  "design",
  "artist",
  "venue",
  "user",
]);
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
