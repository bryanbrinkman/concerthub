"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";

import { currentUserId } from "@/auth";
import { getDb, type Db } from "@/lib/db";
import * as t from "@/lib/db/schema";
import { upsertPosterArtist } from "@/lib/upserts";

/**
 * A collector claims to BE the poster artist behind a page. Nothing is
 * granted here: the claim lands in the admin review queue, and only a
 * human identity review (approve on /admin/integrity) links the page
 * and awards the Verified Poster Artist badge.
 */
export async function submitArtistClaimAction(
  slug: string,
  formData: FormData,
) {
  const userId = await currentUserId();
  if (!userId) redirect("/api/auth/signin");
  const db = getDb() as Db | null;
  if (!db || !slug) redirect(`/poster-artists/${slug}`);

  const evidence = String(formData.get("evidence") ?? "").trim();
  const name = String(formData.get("artistName") ?? "").trim();
  // Identity review needs something to review.
  if (evidence.length < 20) {
    redirect(`/poster-artists/${slug}?claim=evidence`);
  }

  try {
    // Make sure the poster_artist row exists so approval has a target.
    if (name) await upsertPosterArtist(db, name);

    // Already verified for someone? Don't queue a competing claim
    // silently — admins resolve disputes out of band.
    const [row] = await db
      .select({ claimedBy: t.posterArtists.claimedBy })
      .from(t.posterArtists)
      .where(eq(t.posterArtists.slug, slug));
    if (row?.claimedBy) redirect(`/poster-artists/${slug}`);

    // One open claim per user + page.
    const [open] = await db
      .select({ id: t.artistClaims.id })
      .from(t.artistClaims)
      .where(
        and(
          eq(t.artistClaims.slug, slug),
          eq(t.artistClaims.userId, userId),
          eq(t.artistClaims.status, "open"),
        ),
      );
    if (!open) {
      await db
        .insert(t.artistClaims)
        .values({ slug, userId, evidence: evidence.slice(0, 2000) });
    }
  } catch (error) {
    // NEXT_REDIRECT must propagate; only swallow DB errors (0024 pending).
    if (error instanceof Error && error.message.includes("NEXT_REDIRECT")) {
      throw error;
    }
    if (
      typeof error === "object" &&
      error !== null &&
      "digest" in error &&
      String((error as { digest?: unknown }).digest).startsWith("NEXT_REDIRECT")
    ) {
      throw error;
    }
  }
  revalidatePath(`/poster-artists/${slug}`);
  redirect(`/poster-artists/${slug}?claim=sent`);
}

/** A verified artist updates the website on their own page. Gated on
 * claimedBy — nobody else, admins aside, can touch it here. */
export async function updateArtistWebsiteAction(
  slug: string,
  formData: FormData,
) {
  const userId = await currentUserId();
  if (!userId) redirect("/api/auth/signin");
  const db = getDb() as Db | null;
  if (!db || !slug) redirect(`/poster-artists/${slug}`);

  let website = String(formData.get("website") ?? "").trim();
  if (website && !/^https?:\/\//i.test(website)) website = `https://${website}`;
  try {
    new URL(website);
  } catch {
    website = "";
  }

  try {
    await db
      .update(t.posterArtists)
      .set({ website: website || null })
      .where(
        and(eq(t.posterArtists.slug, slug), eq(t.posterArtists.claimedBy, userId)),
      );
  } catch {
    /* claimed_by not migrated yet (0024) */
  }
  revalidatePath(`/poster-artists/${slug}`);
  redirect(`/poster-artists/${slug}`);
}
