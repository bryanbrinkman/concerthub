import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { Star } from "lucide-react";

import { getDb } from "@/lib/db";
import * as t from "@/lib/db/schema";

export const metadata = { title: "Wantlist" };
export const dynamic = "force-dynamic";

/**
 * A collector's PUBLIC wantlist — renders only when they opted in
 * (user_pref.wantlist_public, default false). Shows want records with
 * priority + desired variant; never prices, notes, or anything from
 * the owner-private field set.
 */
export default async function PublicWantlistPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const db = getDb();
  if (!db) notFound();

  const [user] = await db
    .select({ id: t.users.id, name: t.users.name })
    .from(t.users)
    .where(eq(t.users.id, id));
  if (!user) notFound();

  // Opt-in gate — no pref row (or pre-0020 schema) means private.
  let isPublic = false;
  try {
    const [pref] = await db
      .select({ wantlistPublic: t.userPrefs.wantlistPublic })
      .from(t.userPrefs)
      .where(eq(t.userPrefs.userId, user.id));
    isPublic = pref?.wantlistPublic ?? false;
  } catch {
    isPublic = false;
  }
  if (!isPublic) notFound();

  const wants = await db
    .select({
      id: t.posters.id,
      title: t.posters.title,
      designer: t.posters.designer,
      year: t.posters.year,
      imageUrl: t.posters.imageUrl,
      wantPriority: t.posters.wantPriority,
      wantedVariant: t.posters.wantedVariant,
      artistName: t.artists.name,
    })
    .from(t.posters)
    .leftJoin(t.shows, eq(t.posters.showId, t.shows.id))
    .leftJoin(t.artists, eq(t.shows.artistId, t.artists.id))
    .where(and(eq(t.posters.userId, user.id), eq(t.posters.state, "want")))
    .limit(100);
  const sorted = [...wants].sort(
    (a, b) => Number(b.wantPriority ?? false) - Number(a.wantPriority ?? false),
  );
  const name = user.name ?? "A collector";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-2xl tracking-tight">
          {name}&apos;s wantlist
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {sorted.length} print{sorted.length === 1 ? "" : "s"} they&apos;re
          hunting — have one to trade?{" "}
          <Link href={`/u/${user.id}`} className="text-primary hover:underline">
            See their collection
          </Link>
        </p>
      </div>

      {sorted.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border px-4 py-6 text-sm text-muted-foreground">
          Nothing on the hunt list right now.
        </p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {sorted.map((want) => (
            <li
              key={want.id}
              className="flex items-center gap-3 rounded-lg border border-border bg-card p-3"
            >
              <Link href={`/posters/${want.id}`} className="shrink-0">
                {want.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={want.imageUrl}
                    alt={want.title}
                    loading="lazy"
                    className="h-20 w-16 rounded-md border border-white/10 bg-black/40 object-contain"
                  />
                ) : (
                  <span className="flex h-20 w-16 items-center justify-center rounded-md border border-border bg-secondary p-1 text-center font-mono text-[9px] uppercase text-muted-foreground">
                    {want.title.slice(0, 24)}
                  </span>
                )}
              </Link>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5">
                  {want.wantPriority ? (
                    <Star
                      aria-label="Grail"
                      className="h-3.5 w-3.5 shrink-0 fill-primary text-primary"
                    />
                  ) : null}
                  <Link
                    href={`/posters/${want.id}`}
                    className="truncate text-sm font-medium hover:text-primary"
                  >
                    {want.artistName ?? want.title}
                  </Link>
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {[
                    want.designer !== "Unknown" ? want.designer : null,
                    want.year,
                    want.wantedVariant ? `wants: ${want.wantedVariant}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}

      <p className="text-xs text-muted-foreground">
        Shared by the collector on Concert Collect.{" "}
        <Link href="/" className="text-primary hover:underline">
          Start your own archive
        </Link>
      </p>
    </div>
  );
}
