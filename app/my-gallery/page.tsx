import Link from "next/link";
import { Frame, Plus } from "lucide-react";
import { and, eq } from "drizzle-orm";

import { getArchive } from "@/lib/archive";
import { getDb } from "@/lib/db";
import * as t from "@/lib/db/schema";
import { enrichPosters } from "@/lib/expressobeans";
import { parsePosterSizeIn } from "@/lib/utils";
import {
  createArrangementAction,
  deleteArrangementAction,
  saveGalleryAction,
} from "@/app/gallery-actions";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
import { ShareButton } from "@/components/share-button";
import { Button } from "@/components/ui/button";
import { inputClass } from "@/components/form-controls";
import {
  GalleryWall,
  type WallPosterItem,
  type WallSettings,
  type WallSlot,
} from "@/components/gallery-wall";

export const metadata = { title: "My Gallery" };

/**
 * The gallery wall editor: hang your collection, style the wall
 * (background, texture, frames, spacing), and keep multiple named
 * arrangements — the default wall shows on your public profile, and
 * every arrangement has its own shareable page at /walls/<id>.
 */
export default async function MyGalleryPage({
  searchParams,
}: {
  searchParams: Promise<{ wall?: string }>;
}) {
  const { wall: wallParam } = await searchParams;
  const archive = await getArchive();
  const enriched = await enrichPosters(archive.posters);

  const items: WallPosterItem[] = enriched
    .filter((poster) => poster.resolvedImageUrl)
    .map((poster) => ({
      posterId: poster.id,
      imageUrl: poster.resolvedImageUrl as string,
      title: poster.title,
      widthIn:
        poster.editions[0]?.widthIn ??
        parsePosterSizeIn(poster.editions[0]?.dimensions)?.widthIn,
    }));

  if (items.length === 0) {
    return (
      <EmptyState
        icon={Frame}
        title="Nothing to hang yet"
        description="The gallery wall shows posters that have artwork. Add prints with images and they'll appear here, ready to arrange."
        actionLabel="Add a poster"
        actionHref="/add/poster"
      />
    );
  }

  const db = getDb();

  // Named arrangements (0022) — guarded; the default wall always works.
  let arrangements: Array<{ id: string; name: string }> = [];
  if (db && archive.userId) {
    try {
      arrangements = await db
        .select({ id: t.wallArrangements.id, name: t.wallArrangements.name })
        .from(t.wallArrangements)
        .where(eq(t.wallArrangements.userId, archive.userId));
    } catch {
      // wall_arrangement not migrated yet (0022)
    }
  }
  const currentArrangement = wallParam
    ? arrangements.find((a) => a.id === wallParam)
    : undefined;

  // Layout + style for whichever wall is open.
  let initialLayout: WallSlot[] | undefined;
  let initialSettings: WallSettings | undefined;
  if (db && archive.userId) {
    if (currentArrangement) {
      try {
        const [row] = await db
          .select({
            layout: t.wallArrangements.layout,
            settings: t.wallArrangements.settings,
          })
          .from(t.wallArrangements)
          .where(
            and(
              eq(t.wallArrangements.id, currentArrangement.id),
              eq(t.wallArrangements.userId, archive.userId),
            ),
          );
        initialLayout = row?.layout;
        initialSettings = row?.settings ?? undefined;
      } catch {
        /* guarded above */
      }
    } else {
      try {
        const [row] = await db
          .select({
            layout: t.galleryWalls.layout,
            settings: t.galleryWalls.settings,
          })
          .from(t.galleryWalls)
          .where(eq(t.galleryWalls.userId, archive.userId));
        initialLayout = row?.layout;
        initialSettings = row?.settings ?? undefined;
      } catch {
        // settings column not migrated yet (0022) — layout alone.
        try {
          const [row] = await db
            .select({ layout: t.galleryWalls.layout })
            .from(t.galleryWalls)
            .where(eq(t.galleryWalls.userId, archive.userId));
          initialLayout = row?.layout;
        } catch (error) {
          console.warn("[gallery] layout read failed:", error);
        }
      }
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="My Gallery"
        subtitle={
          archive.demo
            ? "Arrange the demo collection — sign in to build and save your own wall."
            : "Your collection, hung salon-style. Drag to arrange, style the wall, save when it feels right — the main wall shows on your public profile."
        }
        actions={
          archive.userId ? (
            currentArrangement ? (
              <ShareButton
                path={`/walls/${currentArrangement.id}`}
                label="Share this wall"
              />
            ) : (
              <ShareButton
                path={`/u/${archive.userId}`}
                label="Share my wall"
                trackEvent="profile_shared"
              />
            )
          ) : undefined
        }
      />

      {archive.userId ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Link
            href="/my-gallery"
            className={`rounded-full border px-3 py-1 transition-colors ${!currentArrangement ? "border-primary/60 bg-primary/10 text-primary" : "border-border hover:border-white/25"}`}
          >
            Main wall
          </Link>
          {arrangements.map((arrangement) => (
            <Link
              key={arrangement.id}
              href={`/my-gallery?wall=${arrangement.id}`}
              className={`rounded-full border px-3 py-1 transition-colors ${currentArrangement?.id === arrangement.id ? "border-primary/60 bg-primary/10 text-primary" : "border-border hover:border-white/25"}`}
            >
              {arrangement.name}
            </Link>
          ))}
          <form action={createArrangementAction} className="flex items-center gap-1.5">
            <input
              name="name"
              placeholder="New wall name…"
              className={`${inputClass} h-8 w-36 text-xs`}
            />
            <Button type="submit" variant="outline" size="sm">
              <Plus />
              New wall
            </Button>
          </form>
          {currentArrangement ? (
            <form action={deleteArrangementAction}>
              <input type="hidden" name="wallId" value={currentArrangement.id} />
              <Button
                type="submit"
                variant="ghost"
                size="sm"
                className="text-muted-foreground hover:text-destructive"
              >
                Delete this wall
              </Button>
            </form>
          ) : null}
        </div>
      ) : null}

      <GalleryWall
        items={items}
        initialLayout={initialLayout}
        initialSettings={initialSettings}
        editable
        onSave={
          archive.demo
            ? undefined
            : saveGalleryAction.bind(null, currentArrangement?.id ?? null)
        }
      />
    </div>
  );
}
