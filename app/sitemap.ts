import type { MetadataRoute } from "next";
import { desc, eq } from "drizzle-orm";

import { getDb } from "@/lib/db";
import * as t from "@/lib/db/schema";
import { artistPath, posterPath, showPath, venuePath } from "@/lib/paths";
import { BASE_URL } from "@/lib/seo";
import { posterArtistSlug } from "@/lib/utils";

/**
 * Public archive sitemap. A single file is plenty at the current scale
 * (well under the 50k-URL limit); if the archive ever grows past that,
 * split into sitemap-shows/posters/etc. index files.
 *
 * Every dynamic URL is the slugged CANONICAL (/<type>/<id>/<slug>), the
 * same one the page's canonical tag declares and bare-id URLs redirect
 * to. Only canonical public records are included — no auth, admin, api,
 * personal, or share-link routes (profiles and shared collections are
 * reachable but deliberately not advertised to crawlers).
 */
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const url = (path: string, lastModified?: Date): MetadataRoute.Sitemap[number] => ({
    url: `${BASE_URL}${path}`,
    lastModified: lastModified ?? new Date(),
    changeFrequency: "weekly",
    priority: path === "/" ? 1 : 0.7,
  });

  const staticRoutes = [
    "/",
    "/explore",
    "/shows",
    "/posters",
    "/artists",
    "/poster-artists",
    "/venues",
    "/about",
  ].map((path) => url(path));

  const db = getDb();
  if (!db) return staticRoutes;

  const dynamicRoutes: MetadataRoute.Sitemap = [];
  try {
    const [posters, artists, venues, designers] = await Promise.all([
      // One row per poster with the show context its slug is made of.
      db
        .select({
          id: t.posters.id,
          title: t.posters.title,
          year: t.posters.year,
          imageUrl: t.posters.imageUrl,
          designer: t.posters.designer,
          showId: t.posters.showId,
          showName: t.shows.name,
          showDate: t.shows.date,
          artistName: t.artists.name,
          venueName: t.venues.name,
        })
        .from(t.posters)
        .leftJoin(t.shows, eq(t.posters.showId, t.shows.id))
        .leftJoin(t.artists, eq(t.shows.artistId, t.artists.id))
        .leftJoin(t.venues, eq(t.shows.venueId, t.venues.id))
        .orderBy(desc(t.posters.year))
        .limit(10000),
      db
        .select({ id: t.artists.id, name: t.artists.name })
        .from(t.artists)
        .limit(10000),
      db
        .select({ id: t.venues.id, name: t.venues.name, city: t.venues.city })
        .from(t.venues)
        .limit(10000),
      db.select({ designer: t.posters.designer }).from(t.posters).limit(10000),
    ]);

    // Poster art is the archive's key image asset — attach it so the pages
    // surface in Google Images (image sitemap extension).
    for (const p of posters) {
      dynamicRoutes.push({
        ...url(posterPath(p.id, p)),
        images: p.imageUrl ? [p.imageUrl] : undefined,
      });
    }
    for (const a of artists) dynamicRoutes.push(url(artistPath(a.id, a.name)));
    for (const v of venues) dynamicRoutes.push(url(venuePath(v.id, v)));

    // Only shows that carry a poster (the public show database's bar for
    // "documented enough to be worth indexing") keeps thin pages out.
    // First poster image per show feeds the show page's image entry.
    const showSeen = new Set<string>();
    for (const p of posters) {
      if (!p.showId || showSeen.has(p.showId)) continue;
      showSeen.add(p.showId);
      dynamicRoutes.push({
        ...url(
          showPath(p.showId, {
            name: p.showName,
            artistName: p.artistName,
            venueName: p.venueName,
            date: p.showDate,
          }),
        ),
        images: p.imageUrl ? [p.imageUrl] : undefined,
      });
    }

    const artistSlugs = new Set(
      designers
        .map((d) => d.designer)
        .filter((n): n is string => Boolean(n) && n.toLowerCase() !== "unknown")
        .map((n) => posterArtistSlug(n))
        .filter(Boolean),
    );
    for (const slug of artistSlugs)
      dynamicRoutes.push(url(`/poster-artists/${slug}`));
  } catch (error) {
    console.warn("[sitemap] dynamic route query failed:", error);
  }

  return [...staticRoutes, ...dynamicRoutes];
}
