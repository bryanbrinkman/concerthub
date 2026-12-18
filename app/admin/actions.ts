"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, eq, sql } from "drizzle-orm";

import {
  ADMIN_COOKIE,
  adminEnabled,
  adminToken,
  isAdmin,
  verifyAdminPassword,
} from "@/lib/admin";
import { getDb, type Db } from "@/lib/db";
import * as t from "@/lib/db/schema";
import { mergeArtists, mergeShows, mergeVenues } from "@/lib/merge";

export async function adminLoginAction(formData: FormData) {
  if (!adminEnabled()) redirect("/admin");
  const password = String(formData.get("password") ?? "");
  if (!verifyAdminPassword(password)) redirect("/admin?error=1");

  const store = await cookies();
  store.set(ADMIN_COOKIE, adminToken(), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/admin",
    maxAge: 7 * 24 * 60 * 60,
  });
  redirect("/admin");
}

export async function adminLogoutAction() {
  const store = await cookies();
  store.delete({ name: ADMIN_COOKIE, path: "/admin" });
  redirect("/admin");
}

/* ---- Integrity review actions (all admin-gated, all human-initiated;
 * nothing merges or deletes without a click on a reviewed pair). ---- */

async function requireAdminDb(): Promise<Db> {
  if (!(await isAdmin())) redirect("/admin");
  const db = getDb();
  if (!db) redirect("/admin");
  return db as Db;
}

const ids = (formData: FormData): { keep: string; drop: string } => ({
  keep: String(formData.get("keepId") ?? ""),
  drop: String(formData.get("dropId") ?? ""),
});

export async function mergeShowsAction(formData: FormData) {
  const db = await requireAdminDb();
  const { keep, drop } = ids(formData);
  if (!keep || !drop || keep === drop) redirect("/admin/integrity");
  await mergeShows(db, keep, drop);
  revalidatePath("/", "layout");
  redirect("/admin/integrity");
}

export async function mergeVenuesAction(formData: FormData) {
  const db = await requireAdminDb();
  const { keep, drop } = ids(formData);
  if (!keep || !drop || keep === drop) redirect("/admin/integrity");
  await mergeVenues(db, keep, drop);
  revalidatePath("/", "layout");
  redirect("/admin/integrity");
}

export async function mergeArtistsAction(formData: FormData) {
  const db = await requireAdminDb();
  const { keep, drop } = ids(formData);
  if (!keep || !drop || keep === drop) redirect("/admin/integrity");
  await mergeArtists(db, keep, drop);
  revalidatePath("/", "layout");
  redirect("/admin/integrity");
}

/** Delete a junk performer row ONLY when nothing references it. */
export async function deleteUnusedArtistAction(formData: FormData) {
  const db = await requireAdminDb();
  const artistId = String(formData.get("artistId") ?? "");
  if (!artistId) redirect("/admin/integrity");
  const [asPrimary] = await db
    .select({ n: sql<number>`count(*)` })
    .from(t.shows)
    .where(eq(t.shows.artistId, artistId));
  const [onBills] = await db
    .select({ n: sql<number>`count(*)` })
    .from(t.showPerformers)
    .where(eq(t.showPerformers.artistId, artistId));
  const [tours] = await db
    .select({ n: sql<number>`count(*)` })
    .from(t.tours)
    .where(eq(t.tours.artistId, artistId));
  if (
    Number(asPrimary?.n ?? 0) === 0 &&
    Number(onBills?.n ?? 0) === 0 &&
    Number(tours?.n ?? 0) === 0
  ) {
    await db.delete(t.artists).where(eq(t.artists.id, artistId));
  }
  revalidatePath("/", "layout");
  redirect("/admin/integrity");
}

/** Remove a junk performer from every bill, then delete it — for noise
 * rows ("Saturday", "Main Stage") that imports attached to real shows.
 * Refuses when the artist is any show's PRIMARY act (merge instead). */
export async function removeJunkPerformerAction(formData: FormData) {
  const db = await requireAdminDb();
  const artistId = String(formData.get("artistId") ?? "");
  if (!artistId) redirect("/admin/integrity");
  const [asPrimary] = await db
    .select({ n: sql<number>`count(*)` })
    .from(t.shows)
    .where(eq(t.shows.artistId, artistId));
  if (Number(asPrimary?.n ?? 0) === 0) {
    await db
      .delete(t.showPerformers)
      .where(eq(t.showPerformers.artistId, artistId));
    await db.delete(t.tours).where(eq(t.tours.artistId, artistId));
    await db.delete(t.artists).where(eq(t.artists.id, artistId));
  }
  revalidatePath("/", "layout");
  redirect("/admin/integrity");
}

/** Award or revoke a reviewed badge. Founding Collector is the only
 * administrator-assigned badge grantable here; Verified Poster Artist
 * goes through the artist-claim review below so it always carries an
 * identity-review record. */
export async function adminSetBadgeAction(formData: FormData) {
  const db = await requireAdminDb();
  const userId = String(formData.get("userId") ?? "");
  const grant = String(formData.get("grant") ?? "") === "1";
  if (userId) {
    try {
      if (grant) {
        await db
          .insert(t.userBadges)
          .values({ userId, badge: "founding_collector" })
          .onConflictDoNothing();
      } else {
        await db
          .delete(t.userBadges)
          .where(
            and(
              eq(t.userBadges.userId, userId),
              eq(t.userBadges.badge, "founding_collector"),
            ),
          );
      }
    } catch {
      /* user_badge not migrated yet */
    }
  }
  revalidatePath("/admin");
  redirect("/admin");
}

/** Resolve an artist-page claim after identity review. Approval links
 * the poster-artist page to the claimant and grants the
 * verified_poster_artist badge; rejection records the reason. Either
 * way the claim row is kept as the review record. */
export async function resolveArtistClaimAction(formData: FormData) {
  const db = await requireAdminDb();
  const claimId = String(formData.get("claimId") ?? "");
  const decision = String(formData.get("decision") ?? "");
  const resolution = String(formData.get("resolution") ?? "").trim() || null;
  if (!claimId || !["approved", "rejected"].includes(decision)) {
    redirect("/admin/integrity");
  }
  try {
    const [claim] = await db
      .select({
        id: t.artistClaims.id,
        slug: t.artistClaims.slug,
        userId: t.artistClaims.userId,
        status: t.artistClaims.status,
      })
      .from(t.artistClaims)
      .where(eq(t.artistClaims.id, claimId));
    if (claim && claim.status === "open") {
      await db
        .update(t.artistClaims)
        .set({ status: decision, resolution, resolvedAt: new Date() })
        .where(eq(t.artistClaims.id, claimId));
      if (decision === "approved") {
        await db
          .update(t.posterArtists)
          .set({ claimedBy: claim.userId })
          .where(eq(t.posterArtists.slug, claim.slug));
        await db
          .insert(t.userBadges)
          .values({ userId: claim.userId, badge: "verified_poster_artist" })
          .onConflictDoNothing();
      }
    }
  } catch {
    /* artist_claim not migrated yet (0024) */
  }
  revalidatePath("/", "layout");
  redirect("/admin/integrity");
}

/** Close a community flag as resolved or dismissed. */
export async function resolveFlagAction(formData: FormData) {
  const db = await requireAdminDb();
  const id = String(formData.get("flagId") ?? "");
  const status = String(formData.get("status") ?? "");
  if (!id || !["resolved", "dismissed"].includes(status)) {
    redirect("/admin/integrity");
  }
  try {
    await db
      .update(t.recordFlags)
      .set({
        status,
        resolution: String(formData.get("resolution") ?? "") || null,
        resolvedAt: new Date(),
      })
      .where(and(eq(t.recordFlags.id, id), eq(t.recordFlags.status, "open")));
  } catch {
    // record_flag not migrated yet (0018)
  }
  redirect("/admin/integrity");
}
