import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";

import { getDb, type Db } from "@/lib/db";
import * as t from "@/lib/db/schema";
import { getRewind } from "@/lib/rewind";
import { RewindView } from "@/components/rewind-view";

/** Shared Rewind — a personal page, reachable by link, never advertised
 * to crawlers (consistent with profiles staying out of the sitemap). */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string; year: string }>;
}): Promise<Metadata> {
  const { year } = await params;
  return {
    title: `${year} Rewind`,
    robots: { index: false, follow: false },
  };
}
export const dynamic = "force-dynamic";

export default async function SharedRewindPage({
  params,
}: {
  params: Promise<{ id: string; year: string }>;
}) {
  const { id, year: yearParam } = await params;
  const year = Number(yearParam);
  const db = getDb() as Db | null;
  if (!db || !Number.isFinite(year)) notFound();

  const [user] = await db
    .select({ id: t.users.id, name: t.users.name })
    .from(t.users)
    .where(eq(t.users.id, id));
  if (!user) notFound();

  // Respect the profile's timeline visibility: a hidden timeline hides
  // the shared Rewind too (same data class — attended shows).
  try {
    const [pref] = await db
      .select({ profileSections: t.userPrefs.profileSections })
      .from(t.userPrefs)
      .where(eq(t.userPrefs.userId, user.id));
    if (pref?.profileSections?.timeline === false) notFound();
  } catch {
    /* user_pref not migrated — default visible, like the profile */
  }

  const rewind = await getRewind(db, user.id, year);
  if (!rewind) notFound();

  const name = user.name ?? "A collector";

  return (
    <div className="space-y-6">
      <RewindView rewind={rewind} name={name} />
      <p className="text-center text-xs text-muted-foreground">
        <Link href={`/u/${user.id}`} className="text-primary hover:underline">
          {name}&apos;s full archive →
        </Link>{" "}
        · Built on{" "}
        <Link href="/" className="text-primary hover:underline">
          Concert Collect
        </Link>
      </p>
    </div>
  );
}
