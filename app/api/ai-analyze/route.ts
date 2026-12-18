import { NextResponse } from "next/server";
import { and, eq, gte, ilike, inArray, isNotNull, or, sql } from "drizzle-orm";

import { currentUserId } from "@/auth";
import { getDb, type Db } from "@/lib/db";
import * as t from "@/lib/db/schema";
import {
  aiCatalogingEnabled,
  analyzePosterImage,
  hashDistance,
  type PosterAnalysis,
} from "@/lib/ai";
import { classifyPerformerName } from "@/lib/normalize";
import { badContentType, isJsonRequest } from "@/lib/request-guard";

/**
 * POST /api/ai-analyze { imageUrl, imageHash? }
 *
 * The AI cataloging workflow endpoint. Signed-in only; feature-flagged
 * on ANTHROPIC_API_KEY (the manual form never depends on this). The
 * image must already live on OUR Cloudinary account — the server never
 * fetches arbitrary external URLs, it only passes a validated asset URL
 * to the provider. Results carry source + confidence per field; DB
 * matches and duplicate candidates are labeled separately from model
 * output. Nothing here writes to any record.
 *
 * Abuse controls: 25 analyses/user/day, 300/day globally (both from the
 * ai_usage log), upload size capped client-side, body kept tiny.
 */
export const maxDuration = 60;

const DAY_MS = 86_400_000;

function allowedImageUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return null;
    if (url.hostname !== "res.cloudinary.com") return null;
    return url.toString();
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  if (!isJsonRequest(request)) return badContentType();
  const userId = await currentUserId();
  const db = getDb() as Db | null;
  if (!userId || !db) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  if (!aiCatalogingEnabled()) {
    return NextResponse.json({ configured: false }, { status: 503 });
  }

  let body: { imageUrl?: string; imageHash?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const imageUrl = allowedImageUrl(String(body.imageUrl ?? ""));
  if (!imageUrl) {
    return NextResponse.json(
      { error: "Upload the photo first — analysis reads the uploaded copy." },
      { status: 400 },
    );
  }
  const imageHash = /^[0-9a-f]{16}$/.test(String(body.imageHash ?? ""))
    ? String(body.imageHash)
    : undefined;

  // Rate limits from the usage log (guarded: without 0021 the feature
  // still works, uncapped only for the owner-configured key).
  try {
    const since = new Date(Date.now() - DAY_MS);
    const [mine] = await db
      .select({ n: sql<number>`count(*)` })
      .from(t.aiUsage)
      .where(and(eq(t.aiUsage.userId, userId), gte(t.aiUsage.createdAt, since)));
    if (Number(mine?.n ?? 0) >= 25) {
      return NextResponse.json(
        { error: "Daily analysis limit reached — back tomorrow." },
        { status: 429 },
      );
    }
    const [all] = await db
      .select({ n: sql<number>`count(*)` })
      .from(t.aiUsage)
      .where(gte(t.aiUsage.createdAt, since));
    if (Number(all?.n ?? 0) >= 300) {
      return NextResponse.json(
        { error: "The site's daily analysis budget is used up." },
        { status: 429 },
      );
    }
  } catch {
    // ai_usage not migrated yet (0021)
  }

  const result = await analyzePosterImage(imageUrl);
  if (!result.ok || !result.analysis) {
    return NextResponse.json(
      { configured: true, error: result.error ?? "Analysis failed." },
      { status: 502 },
    );
  }

  // Performer hygiene: the same junk filter the import paths use.
  const analysis: PosterAnalysis = {
    ...result.analysis,
    performers: result.analysis.performers.filter(
      (p) => !classifyPerformerName(p.value).hard,
    ),
  };

  // Usage log (best-effort).
  try {
    if (result.usage) {
      await db.insert(t.aiUsage).values({
        userId,
        model: result.usage.model,
        inputTokens: result.usage.inputTokens,
        outputTokens: result.usage.outputTokens,
        estimatedCostCents: result.usage.estimatedCostCents,
      });
    }
  } catch {
    // ai_usage not migrated yet (0021)
  }

  /* ---- Database matching — labeled separately from model output ---- */
  const matches: {
    shows: Array<{ id: string; label: string; venueName: string; date: string }>;
    designs: Array<{ id: string; title: string; designer: string }>;
  } = { shows: [], designs: [] };
  const duplicates: Array<{
    id: string;
    title: string;
    reason: "similar_artwork" | "metadata";
  }> = [];

  try {
    const names = analysis.performers.slice(0, 3).map((p) => p.value);
    if (names.length > 0) {
      const artistRows = await db
        .select({ id: t.artists.id, name: t.artists.name })
        .from(t.artists)
        .where(or(...names.map((name) => ilike(t.artists.name, name))))
        .limit(5);
      if (artistRows.length > 0) {
        const year = Number(analysis.year?.value);
        const showRows = await db
          .select({
            id: t.shows.id,
            date: t.shows.date,
            name: t.shows.name,
            artistName: t.artists.name,
            venueName: t.venues.name,
          })
          .from(t.shows)
          .innerJoin(t.artists, eq(t.shows.artistId, t.artists.id))
          .innerJoin(t.venues, eq(t.shows.venueId, t.venues.id))
          .where(
            inArray(
              t.shows.artistId,
              artistRows.map((a) => a.id),
            ),
          )
          .limit(200);
        matches.shows = showRows
          .filter((show) => {
            if (analysis.date?.value && /^\d{4}-\d{2}-\d{2}$/.test(analysis.date.value)) {
              return show.date === analysis.date.value;
            }
            return Number.isFinite(year)
              ? show.date.startsWith(String(year))
              : true;
          })
          .slice(0, 6)
          .map((show) => ({
            id: show.id,
            label: show.name ?? show.artistName,
            venueName: show.venueName,
            date: show.date,
          }));
      }
    }
    if (analysis.posterArtist?.value) {
      matches.designs = await db
        .select({
          id: t.posterDesigns.id,
          title: t.posterDesigns.title,
          designer: t.posterDesigns.designer,
        })
        .from(t.posterDesigns)
        .where(ilike(t.posterDesigns.designer, analysis.posterArtist.value))
        .limit(6);
    }
  } catch (error) {
    console.warn("[ai-analyze] match queries failed:", error);
  }

  /* ---- Duplicate detection: perceptual hash + metadata ---- */
  try {
    if (imageHash) {
      const hashed = await db
        .select({
          id: t.posters.id,
          title: t.posters.title,
          imageHash: t.posters.imageHash,
        })
        .from(t.posters)
        .where(isNotNull(t.posters.imageHash))
        .limit(3000);
      for (const row of hashed) {
        const distance = hashDistance(imageHash, row.imageHash);
        if (distance >= 0 && distance <= 10) {
          duplicates.push({ id: row.id, title: row.title, reason: "similar_artwork" });
          if (duplicates.length >= 5) break;
        }
      }
    }
  } catch {
    // image_hash not migrated yet (0021)
  }
  try {
    const primary = analysis.performers[0]?.value;
    const year = Number(analysis.year?.value);
    if (primary && duplicates.length < 5) {
      const metaRows = await db
        .select({ id: t.posters.id, title: t.posters.title, year: t.posters.year })
        .from(t.posters)
        .where(ilike(t.posters.title, `%${primary}%`))
        .limit(10);
      for (const row of metaRows) {
        if (duplicates.some((d) => d.id === row.id)) continue;
        if (!Number.isFinite(year) || Math.abs(row.year - year) <= 1) {
          duplicates.push({ id: row.id, title: row.title, reason: "metadata" });
          if (duplicates.length >= 5) break;
        }
      }
    }
  } catch (error) {
    console.warn("[ai-analyze] metadata dup check failed:", error);
  }

  return NextResponse.json({
    configured: true,
    analysis,
    matches,
    duplicates,
    usage: result.usage,
  });
}
