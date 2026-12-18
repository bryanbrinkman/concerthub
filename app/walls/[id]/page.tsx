import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq, isNotNull } from "drizzle-orm";

import { getDb } from "@/lib/db";
import * as t from "@/lib/db/schema";
import { parsePosterSizeIn } from "@/lib/utils";
import { GalleryWall, type WallPosterItem } from "@/components/gallery-wall";

export const dynamic = "force-dynamic";

/** Share-by-link page — never advertised to crawlers. */
export const metadata: Metadata = {
  title: "Poster wall",
  robots: { index: false, follow: false },
};

/**
 * A shared wall arrangement — the public URL for one named gallery wall
 * (the default wall lives on the collector's profile). Read-only; only
 * the arrangement owner's own posters can appear (enforced at save).
 */

async function loadWall(id: string) {
  const db = getDb();
  if (!db) return null;
  try {
    const [wall] = await db
      .select({
        id: t.wallArrangements.id,
        name: t.wallArrangements.name,
        layout: t.wallArrangements.layout,
        settings: t.wallArrangements.settings,
        userId: t.wallArrangements.userId,
        ownerName: t.users.name,
      })
      .from(t.wallArrangements)
      .innerJoin(t.users, eq(t.wallArrangements.userId, t.users.id))
      .where(eq(t.wallArrangements.id, id));
    if (!wall) return null;
    const posters = await db
      .select({
        id: t.posters.id,
        title: t.posters.title,
        imageUrl: t.posters.imageUrl,
        editions: t.posters.editions,
      })
      .from(t.posters)
      .where(
        and(eq(t.posters.userId, wall.userId), isNotNull(t.posters.imageUrl)),
      );
    return { wall, posters };
  } catch {
    return null; // wall_arrangement not migrated yet (0022)
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const data = await loadWall(id);
  if (!data) return { title: "Gallery wall" };
  const title = `${data.wall.name} — ${data.wall.ownerName ?? "a collector"}'s wall`;
  return {
    title,
    description: `A concert-poster gallery wall on Concert Collect.`,
    openGraph: { title, type: "website" },
  };
}

export default async function SharedWallPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const data = await loadWall(id);
  if (!data) notFound();
  const { wall, posters } = data;

  const items: WallPosterItem[] = posters.map((poster) => ({
    posterId: poster.id,
    imageUrl: poster.imageUrl as string,
    title: poster.title,
    widthIn:
      poster.editions?.[0]?.widthIn ??
      parsePosterSizeIn(poster.editions?.[0]?.dimensions)?.widthIn,
  }));

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-serif text-2xl tracking-tight">{wall.name}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          A wall from{" "}
          <Link href={`/u/${wall.userId}`} className="text-primary hover:underline">
            {wall.ownerName ?? "a collector"}
          </Link>
          &apos;s archive
        </p>
      </div>
      <GalleryWall
        items={items}
        initialLayout={wall.layout}
        initialSettings={wall.settings ?? undefined}
      />
      <p className="text-xs text-muted-foreground">
        Concert Collect — hang your own collection.{" "}
        <Link href="/" className="text-primary hover:underline">
          Start your archive
        </Link>
      </p>
    </div>
  );
}
