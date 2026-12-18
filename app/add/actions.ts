"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";

import { currentUserId } from "@/auth";
import { getDb, type Db } from "@/lib/db";
import * as t from "@/lib/db/schema";
import { track } from "@/lib/analytics";
import { gradientFor } from "@/lib/archive";
import {
  addToShowLineup,
  upsertArtist,
  upsertPosterArtist,
  upsertPosterDesign,
  upsertTour,
  type LineupEntry,
} from "@/lib/upserts";
import { normalizeUrl, parseUsdToCents } from "@/lib/utils";
import { isUndefinedColumn } from "@/lib/resilience";
import { classifyPerformerName } from "@/lib/normalize";
import { getExpressoBeansDetails } from "@/lib/expressobeans";
import { parseSetlistFmUrl } from "@/lib/setlistfm";
import { createShow } from "@/lib/show-create";
import type { Edition, EphemeraKind } from "@/lib/types";

/** Server actions behind the add-item forms (/add/...). */

async function requireUserDb(): Promise<{ userId: string; db: Db }> {
  const userId = await currentUserId();
  const db = getDb();
  if (!userId || !db) redirect("/");
  return { userId: userId as string, db: db as Db };
}

/** The show must be in the signed-in user's archive to attach items to it. */
async function assertOwnsShow(db: Db, userId: string, showId: string) {
  const rows = await db
    .select({ showId: t.userShows.showId })
    .from(t.userShows)
    .where(
      and(eq(t.userShows.userId, userId), eq(t.userShows.showId, showId)),
    );
  if (!rows[0]) redirect("/shows");
}

const str = (formData: FormData, key: string): string =>
  String(formData.get(key) ?? "").trim();

const optional = (value: string): string | undefined =>
  value.length > 0 ? value : undefined;

/** Positive inches from a number input (3–100), else undefined. */
const posInches = (formData: FormData, key: string): number | undefined => {
  const value = Number(str(formData, key));
  return Number.isFinite(value) && value > 3 && value < 100 ? value : undefined;
};

/**
 * True when an error is Postgres "column ... does not exist" (42703) —
 * i.e. a schema migration hasn't been applied yet. Mirrors the resilient
 * read fallbacks in lib/archive.ts so poster writes never crash when a
 * pending migration (e.g. 0011 poster_type) lags behind a deploy.
 */
const BILLING_ROLES = new Set([
  "headliner",
  "co_headliner",
  "support",
  "opener",
  "festival_performer",
  "special_guest",
  "unknown",
]);
const EVENT_TYPES = new Set([
  "concert",
  "festival",
  "festival_day",
  "multi_act",
  "other",
]);

/**
 * Additional bill entries from the form: parallel repeated
 * performerName/performerRole fields (see components/lineup-fields.tsx).
 * Order = billing order. Deduped, primary act excluded.
 */
const parseLineup = (formData: FormData, primaryName: string): LineupEntry[] => {
  const names = formData.getAll("performerName").map(String);
  const roles = formData.getAll("performerRole").map(String);
  const seen = new Set<string>([primaryName.trim().toLowerCase()]);
  const entries: LineupEntry[] = [];
  names.forEach((raw, i) => {
    const name = raw.trim();
    const key = name.toLowerCase();
    if (!name || seen.has(key)) return;
    // Schedule noise ("Saturday", "Main Stage", "June 7") never becomes
    // an artist row; borderline names pass and surface in the admin audit.
    if (classifyPerformerName(name).hard) return;
    seen.add(key);
    entries.push({
      name,
      role: BILLING_ROLES.has(roles[i]) ? roles[i] : "support",
    });
  });
  return entries;
};

/**
 * Resolve a pasted setlist.fm URL to a setlist id that isn't already
 * claimed by a different canonical show. Returns undefined when the URL
 * doesn't parse or the id is taken.
 */
async function claimSetlistFmId(
  db: Db,
  url: string,
  forShowId?: string,
): Promise<string | undefined> {
  const parsed = parseSetlistFmUrl(url);
  if (!parsed) return undefined;
  const taken = await db
    .select({ id: t.shows.id })
    .from(t.shows)
    .where(eq(t.shows.setlistFmId, parsed));
  if (taken[0] && taken[0].id !== forShowId) return undefined;
  return parsed;
}

export async function addShowAction(formData: FormData) {
  const { userId, db } = await requireUserDb();
  const artistName = str(formData, "artistName");
  const venueName = str(formData, "venueName");
  const date = str(formData, "date"); // yyyy-mm-dd from <input type="date">
  if (!artistName || !venueName || !date) return;

  const showId = await createShow(db, userId, {
    artistName,
    venueName,
    city: str(formData, "city"),
    region: str(formData, "region"),
    country: str(formData, "country"),
    date,
    showTime: str(formData, "showTime"),
    eventType: str(formData, "eventType"),
    eventName: str(formData, "eventName"),
    endDate: str(formData, "endDate"),
    tourName: str(formData, "tourName"),
    lineup: parseLineup(formData, artistName),
    setlistFmUrl: str(formData, "setlistFmUrl"),
    favorite: formData.get("favorite") !== null,
  });

  revalidatePath("/", "layout");
  redirect(`/shows/${showId}`);
}

/**
 * Edit a show/event: event type & name, dates, tour, the full bill, and
 * the setlist.fm link (the retroactive path for manually added shows
 * whose artist/date never auto-matched).
 */
export async function updateShowAction(formData: FormData) {
  const { userId, db } = await requireUserDb();
  const showId = str(formData, "showId");
  if (!showId) return;
  await assertOwnsShow(db, userId, showId);

  // Explicit columns: a full select() would reference newer provenance
  // columns (0018) and throw on a lagging schema before the fill-only
  // update even runs.
  const [show] = await db
    .select({
      id: t.shows.id,
      artistId: t.shows.artistId,
      date: t.shows.date,
      name: t.shows.name,
      eventType: t.shows.eventType,
      endDate: t.shows.endDate,
      showTime: t.shows.showTime,
      tourId: t.shows.tourId,
      setlistFmId: t.shows.setlistFmId,
    })
    .from(t.shows)
    .where(eq(t.shows.id, showId));
  if (!show) return;
  const [artistRow] = await db
    .select({ name: t.artists.name })
    .from(t.artists)
    .where(eq(t.artists.id, show.artistId));
  const primaryName = artistRow?.name ?? "";

  // A show record is COMMUNAL — many attendees share the same canonical row.
  // So edits only FILL blanks; they never overwrite or erase a value another
  // attendee already contributed. (Your own posters/memories stay yours to
  // edit and delete.) This keeps one bad actor from wiping the archive.
  const set: Partial<typeof t.shows.$inferInsert> = {};

  if (!show.name) {
    const eventName = optional(str(formData, "eventName"));
    if (eventName) set.name = eventName;
  }
  // Upgrade the default "concert" to a more specific type, but don't change
  // a type someone already set (e.g. don't flip a festival back).
  if (show.eventType === "concert") {
    const eventTypeInput = str(formData, "eventType");
    if (EVENT_TYPES.has(eventTypeInput) && eventTypeInput !== "concert") {
      set.eventType = eventTypeInput;
    }
  }
  if (!show.endDate) {
    const endDateInput = str(formData, "endDate");
    if (endDateInput && endDateInput > show.date) set.endDate = endDateInput;
  }
  if (!show.showTime) {
    const showTime = optional(str(formData, "showTime"));
    if (showTime) set.showTime = showTime;
  }
  if (!show.tourId) {
    const tourName = optional(str(formData, "tourName"));
    if (tourName) {
      set.tourId = await upsertTour(
        db,
        show.artistId,
        tourName,
        show.date.slice(0, 4),
      );
    }
  }
  // setlist.fm: link only when not already linked. Never unlink or relink
  // over an existing link someone else attached.
  if (!show.setlistFmId) {
    const urlInput = str(formData, "setlistFmUrl");
    if (urlInput) {
      const claimed = await claimSetlistFmId(db, urlInput, showId);
      if (claimed) {
        set.setlistFmId = claimed;
        set.setlistFmUrl = urlInput;
      }
    }
  }

  if (Object.keys(set).length > 0) {
    await db.update(t.shows).set(set).where(eq(t.shows.id, showId));
    // Provenance (0018): stamp the edit + log what was filled in.
    // Best-effort — a lagging schema never blocks the edit itself.
    try {
      await db
        .update(t.shows)
        .set({ updatedAt: new Date().toISOString() })
        .where(eq(t.shows.id, showId));
      await db.insert(t.recordRevisions).values({
        entity: "show",
        entityId: showId,
        editorId: userId,
        change: set,
      });
      await track(db, userId, "first_contribution");
    } catch {
      // record_revision / updated_at not migrated yet (0018)
    }
  }

  // The bill is ADDITIVE: add the primary act + any performers the form
  // lists, keeping everything others already contributed. Nothing is ever
  // removed — a user can add support acts, not delete them.
  const primaryRole = str(formData, "primaryRole");
  await addToShowLineup(db, showId, [
    {
      name: primaryName,
      role: BILLING_ROLES.has(primaryRole) ? primaryRole : "headliner",
    },
    ...parseLineup(formData, primaryName),
  ]);

  revalidatePath("/", "layout");
  redirect(`/shows/${showId}`);
}

export async function addEphemeraAction(formData: FormData) {
  const { userId, db } = await requireUserDb();
  const showId = str(formData, "showId");
  const title = str(formData, "title");
  if (!showId || !title) return;
  await assertOwnsShow(db, userId, showId);

  const kind = (str(formData, "kind") || "other") as EphemeraKind;
  await db.insert(t.ephemeraItems).values({
    userId,
    showId,
    kind,
    title,
    detail: optional(str(formData, "detail")),
    imageUrl: optional(str(formData, "imageUrl")),
    gradient: gradientFor(title + kind),
  });

  revalidatePath("/", "layout");
  redirect(`/shows/${showId}`);
}

/** Resolve a poster's target: a specific show, or a tour (upserting the
 * artist + tour so tour posters group correctly). */
async function resolvePosterTarget(
  db: Db,
  userId: string,
  formData: FormData,
  year: number,
): Promise<{ posterType: string; showId?: string; tourId?: string }> {
  const raw = str(formData, "posterType");
  const posterType =
    raw === "tour" ? "tour" : raw === "festival" ? "festival" : "show";

  if (posterType === "tour") {
    const tourArtist = str(formData, "tourArtist");
    const tourName = str(formData, "tourName");
    let tourId: string | undefined;
    if (tourArtist && tourName) {
      const artistId = await upsertArtist(db, tourArtist);
      tourId = await upsertTour(db, artistId, tourName, String(year || ""));
    }
    return { posterType, tourId };
  }

  // Festival: create (or reuse) a festival show with its full lineup, then
  // tie the poster to it. The first act is billed at the top; the rest are
  // festival performers — every name becomes a searchable artist.
  if (posterType === "festival") {
    const festivalName = str(formData, "festivalName");
    const venueName = str(formData, "festivalVenue");
    const date = str(formData, "festivalDate"); // yyyy-mm-dd
    const lineupNames = String(formData.get("festivalLineup") ?? "")
      .split(/[\n,]/)
      .map((s) => s.trim())
      // Pasted festival schedules carry day/stage labels — drop the
      // unambiguous noise so it never becomes an artist row.
      .filter((name) => name && !classifyPerformerName(name).hard);
    // Need a name, place, date, and at least one act to make a real event.
    if (festivalName && venueName && date && lineupNames.length > 0) {
      const [primary, ...rest] = lineupNames;
      const showId = await createShow(db, userId, {
        artistName: primary,
        venueName,
        city: str(formData, "festivalCity"),
        date,
        endDate: str(formData, "festivalEndDate"),
        eventType: "festival",
        eventName: festivalName,
        lineup: rest.map((name) => ({ name, role: "festival_performer" })),
      });
      return { posterType, showId };
    }
    // Incomplete festival details — keep the poster, just unlinked.
    return { posterType };
  }

  const showId = optional(str(formData, "showId"));
  if (showId) await assertOwnsShow(db, userId, showId);
  return { posterType, showId };
}

/** Best-effort: record the poster artist (+ website from the form) so it
 * never fails the poster write if the poster_artist table isn't migrated. */
async function recordPosterArtist(db: Db, formData: FormData, designer: string) {
  try {
    await upsertPosterArtist(
      db,
      designer,
      normalizeUrl(str(formData, "designerWebsite")),
    );
  } catch (error) {
    console.warn("[poster] poster-artist upsert failed (migration pending?):", error);
  }
}

export async function addPosterAction(formData: FormData) {
  const { userId, db } = await requireUserDb();
  const title = str(formData, "title");
  const year = Number(str(formData, "year"));
  if (!title || !Number.isFinite(year)) return;

  const { posterType, showId, tourId } = await resolvePosterTarget(
    db,
    userId,
    formData,
    year,
  );

  const runSize = Number(str(formData, "runSize"));
  const copyNumber = Number(str(formData, "copyNumber"));
  const edition: Edition = {
    id: crypto.randomUUID(),
    name: str(formData, "editionName") || "Regular",
    runSize: Number.isFinite(runSize) && runSize > 0 ? runSize : undefined,
    copyNumber:
      Number.isFinite(copyNumber) && copyNumber > 0 ? copyNumber : undefined,
    technique: optional(str(formData, "technique")),
    widthIn: posInches(formData, "widthIn"),
    heightIn: posInches(formData, "heightIn"),
    signed: formData.get("signed") !== null,
    markings: optional(str(formData, "markings")),
    printer: optional(str(formData, "printer")),
  };

  // First image is the cover; the rest are detail shots.
  const imageUrls = formData
    .getAll("imageUrls")
    .map((v) => String(v).trim())
    .filter(Boolean);
  const cover = imageUrls[0] ?? optional(str(formData, "imageUrl"));
  const designer = str(formData, "designer") || "Unknown";
  const variantOf = optional(str(formData, "variantOf"));

  // Canonical design link (best-effort until 0015 runs).
  let designId: string | undefined;
  try {
    designId = await upsertPosterDesign(db, {
      showId,
      tourId,
      posterType,
      title,
      designer,
      year,
      imageUrl: cover,
    });
  } catch {
    // poster_design not migrated yet — copy stays unlinked for now
  }

  // EB reference from the prefill field, when one was linked.
  const expressoBeansId = (() => {
    const n = Number(str(formData, "expressoBeansId"));
    return Number.isFinite(n) && n > 0 ? n : undefined;
  })();

  // Market value: a typed estimate is kept; when the print is linked to
  // EB and the number matches EB's community value (or none was typed),
  // credit EB as the source. The EB page is already cached from prefill.
  let valueCents = parseUsdToCents(str(formData, "value"));
  let valueSource = valueCents ? "manual" : undefined;
  if (expressoBeansId) {
    const eb = await getExpressoBeansDetails(expressoBeansId);
    const ebCents = eb?.valueUsd ? Math.round(eb.valueUsd * 100) : undefined;
    if (ebCents && (!valueCents || valueCents === ebCents)) {
      valueCents = ebCents;
      valueSource = "Expresso Beans";
    }
  }

  const values = {
    userId,
    showId,
    tourId,
    posterType,
    variantOf,
    designId,
    title,
    designer,
    year,
    notes: optional(str(formData, "notes")),
    owned: str(formData, "state") !== "want",
    state: str(formData, "state") || "own",
    imageUrl: cover,
    imageUrls: imageUrls.length > 1 ? imageUrls.slice(1) : undefined,
    gradient: gradientFor(title),
    editions: [edition],
    expressoBeansId,
    valueCents,
    valueSource,
    valuedAt: valueCents ? new Date().toISOString() : undefined,
    // Copy-level collector fields (0014). Price + private notes stay
    // owner-only in every read surface.
    condition: optional(str(formData, "condition")),
    framed: formData.get("framed") !== null,
    acquiredOn: optional(str(formData, "acquiredOn")),
    acquiredPrice: optional(str(formData, "acquiredPrice")),
    privateNotes: optional(str(formData, "privateNotes")),
    acquiredFrom: optional(str(formData, "acquiredFrom")),
    imageHash: (() => {
      const hash = str(formData, "imageHash");
      return /^[0-9a-f]{16}$/.test(hash) ? hash : undefined;
    })(),
  };
  try {
    await db.insert(t.posters).values(values);
  } catch (error) {
    // Newer columns not migrated yet (0011/0013/0014/0015) — insert the
    // legacy shape so cataloging never breaks on a lagging schema.
    if (!isUndefinedColumn(error)) throw error;
    const {
      posterType: _a,
      variantOf: _b,
      designId: _c,
      condition: _d,
      framed: _e,
      acquiredOn: _f,
      acquiredPrice: _g,
      privateNotes: _h,
      valueCents: _i,
      valueSource: _j,
      valuedAt: _k,
      acquiredFrom: _l,
      imageHash: _m,
      ...legacy
    } = values;
    await db.insert(t.posters).values(legacy);
  }
  await recordPosterArtist(db, formData, designer);

  // Activation milestones (privacy-conscious: event name + user only).
  await track(db, userId, "first_poster");
  if (values.state === "want") await track(db, userId, "first_wantlist");
  if (cover) await track(db, userId, "poster_upload");

  revalidatePath("/", "layout");
  // Land by the memory panel with a fresh-poster nudge — the moment to
  // capture "the night this is from" is right after cataloging it.
  redirect(showId ? `/shows/${showId}?saved=poster#memory` : "/my-posters");
}

export async function updatePosterAction(formData: FormData) {
  const { userId, db } = await requireUserDb();
  const posterId = str(formData, "posterId");
  if (!posterId) return;

  // Explicit columns: a full select() would reference newer columns and
  // throw on a lagging schema before the guarded update even runs.
  const [existing] = await db
    .select({
      id: t.posters.id,
      title: t.posters.title,
      year: t.posters.year,
      editions: t.posters.editions,
    })
    .from(t.posters)
    .where(and(eq(t.posters.id, posterId), eq(t.posters.userId, userId)));
  if (!existing) return;

  const title = str(formData, "title") || existing.title;
  const yearInput = Number(str(formData, "year"));
  const year =
    Number.isFinite(yearInput) && yearInput > 0 ? yearInput : existing.year;
  const { posterType, showId, tourId } = await resolvePosterTarget(
    db,
    userId,
    formData,
    year,
  );

  const runSize = Number(str(formData, "runSize"));
  const copyNumber = Number(str(formData, "copyNumber"));
  const edition: Edition = {
    // keep the edition id stable across edits
    id: existing.editions?.[0]?.id ?? crypto.randomUUID(),
    name: str(formData, "editionName") || "Regular",
    runSize: Number.isFinite(runSize) && runSize > 0 ? runSize : undefined,
    copyNumber:
      Number.isFinite(copyNumber) && copyNumber > 0 ? copyNumber : undefined,
    technique: optional(str(formData, "technique")),
    widthIn: posInches(formData, "widthIn"),
    heightIn: posInches(formData, "heightIn"),
    signed: formData.get("signed") !== null,
    markings: optional(str(formData, "markings")),
    printer: optional(str(formData, "printer")),
  };

  const imageUrls = formData
    .getAll("imageUrls")
    .map((v) => String(v).trim())
    .filter(Boolean);

  const designer = str(formData, "designer") || "Unknown";
  // A poster can't be a variant of itself.
  const variantOfInput = optional(str(formData, "variantOf"));
  const variantOf = variantOfInput === posterId ? undefined : variantOfInput;

  // Re-link the canonical design (title/designer/show may have changed).
  let designId: string | undefined;
  try {
    designId = await upsertPosterDesign(db, {
      showId,
      tourId,
      posterType,
      title,
      designer,
      year,
      imageUrl: imageUrls[0],
    });
  } catch {
    // poster_design not migrated yet
  }

  // Market value: keep the source honest — an unchanged number keeps its
  // stored source/timestamp, a new number becomes a manual estimate, a
  // cleared field clears the valuation. A form without the field (older
  // page) leaves the stored value untouched. Guarded read: 0017 pending
  // must not break edits.
  let storedValue:
    | { valueCents: number | null; valueSource: string | null; valuedAt: string | null }
    | undefined;
  try {
    const [v] = await db
      .select({
        valueCents: t.posters.valueCents,
        valueSource: t.posters.valueSource,
        valuedAt: t.posters.valuedAt,
      })
      .from(t.posters)
      .where(and(eq(t.posters.id, posterId), eq(t.posters.userId, userId)));
    storedValue = v;
  } catch {
    // value_cents not migrated yet (0017)
  }
  const valueField = formData.get("value");
  let newValueCents =
    valueField === null
      ? storedValue?.valueCents ?? null
      : parseUsdToCents(String(valueField)) ?? null;
  const valueUnchanged =
    newValueCents != null && newValueCents === (storedValue?.valueCents ?? null);
  let newValueSource =
    newValueCents == null
      ? null
      : valueUnchanged
        ? storedValue?.valueSource ?? "manual"
        : "manual";
  let newValuedAt =
    newValueCents == null
      ? null
      : valueUnchanged
        ? storedValue?.valuedAt ?? new Date().toISOString()
        : new Date().toISOString();

  // EB link from the prefill field (rendered on the edit form too): it only
  // posts an id after a successful lookup, so absent means leave the stored
  // link untouched. A fresh link with no value on record pulls EB's
  // community value right away.
  const ebIdRaw = formData.get("expressoBeansId");
  const ebIdNum = Number(ebIdRaw);
  const newEbId =
    ebIdRaw !== null && Number.isFinite(ebIdNum) && ebIdNum > 0
      ? ebIdNum
      : undefined;
  if (newValueCents == null && newEbId) {
    const eb = await getExpressoBeansDetails(newEbId);
    if (eb?.valueUsd) {
      newValueCents = Math.round(eb.valueUsd * 100);
      newValueSource = "Expresso Beans";
      newValuedAt = new Date().toISOString();
    }
  }

  const set = {
    title,
    designer,
    year,
    notes: optional(str(formData, "notes")) ?? null,
    updatedAt: new Date().toISOString(),
    valueCents: newValueCents,
    valueSource: newValueSource,
    valuedAt: newValuedAt,
    ...(newEbId ? { expressoBeansId: newEbId } : {}),
    owned: str(formData, "state") !== "want",
    state: str(formData, "state") || "own",
    posterType,
    variantOf: variantOf ?? null,
    designId: designId ?? null,
    showId: showId ?? null,
    tourId: tourId ?? null,
    imageUrl: imageUrls[0] ?? null,
    imageUrls: imageUrls.length > 1 ? imageUrls.slice(1) : null,
    editions: [edition],
    condition: optional(str(formData, "condition")) ?? null,
    framed: formData.get("framed") !== null,
    acquiredOn: optional(str(formData, "acquiredOn")) ?? null,
    acquiredPrice: optional(str(formData, "acquiredPrice")) ?? null,
    privateNotes: optional(str(formData, "privateNotes")) ?? null,
    acquiredFrom: optional(str(formData, "acquiredFrom")) ?? null,
    ...(/^[0-9a-f]{16}$/.test(str(formData, "imageHash"))
      ? { imageHash: str(formData, "imageHash") }
      : {}),
  };
  const where = and(eq(t.posters.id, posterId), eq(t.posters.userId, userId));
  try {
    await db.update(t.posters).set(set).where(where);
  } catch (error) {
    // Newer columns not migrated yet — update the legacy shape instead.
    if (!isUndefinedColumn(error)) throw error;
    const {
      posterType: _a,
      variantOf: _b,
      designId: _c,
      condition: _d,
      framed: _e,
      acquiredOn: _f,
      acquiredPrice: _g,
      privateNotes: _h,
      valueCents: _i,
      valueSource: _j,
      valuedAt: _k,
      updatedAt: _l,
      acquiredFrom: _m,
      imageHash: _n,
      ...legacy
    } = set;
    await db.update(t.posters).set(legacy).where(where);
  }
  // Revision log (0018), with owner-private fields scrubbed before
  // logging. Best-effort — never blocks the edit.
  try {
    const {
      acquiredPrice: _p1,
      privateNotes: _p2,
      valueCents: _p3,
      valueSource: _p4,
      valuedAt: _p5,
      updatedAt: _p6,
      acquiredFrom: _p7,
      ...publicChange
    } = set;
    await db.insert(t.recordRevisions).values({
      entity: "poster",
      entityId: posterId,
      editorId: userId,
      change: publicChange,
    });
    await track(db, userId, "first_contribution");
  } catch {
    // record_revision not migrated yet (0018)
  }
  await recordPosterArtist(db, formData, designer);

  revalidatePath("/", "layout");
  redirect(showId ? `/shows/${showId}` : "/my-posters");
}

export async function addPhotoAction(formData: FormData) {
  const { userId, db } = await requireUserDb();
  const showId = str(formData, "showId");
  const imageUrl = optional(str(formData, "imageUrl"));
  if (!showId || !imageUrl) return;
  await assertOwnsShow(db, userId, showId);

  await db.insert(t.showPhotos).values({
    userId,
    showId,
    caption: str(formData, "caption"),
    imageUrl,
    gradient: gradientFor(imageUrl),
  });

  revalidatePath("/", "layout");
  redirect(`/shows/${showId}`);
}

/**
 * Batch-catalog save: one minimal, user-reviewed poster per uploaded
 * photo. Returns a result object (no redirect) so the batch review
 * queue can mark rows saved in place. Everything else about the record
 * is editable later through the normal edit form.
 */
export async function quickAddPosterAction(formData: FormData): Promise<{
  ok: boolean;
  id?: string;
  error?: string;
}> {
  const userId = await currentUserId();
  const db = getDb();
  if (!userId || !db) return { ok: false, error: "Sign in first." };

  const title = str(formData, "title");
  if (!title) return { ok: false, error: "A title is required." };
  const designer = str(formData, "designer") || "Unknown";
  const yearInput = Number(str(formData, "year"));
  const year =
    Number.isFinite(yearInput) && yearInput > 1900 && yearInput < 2100
      ? yearInput
      : new Date().getFullYear();
  const imageUrl = optional(str(formData, "imageUrl"));
  const hash = str(formData, "imageHash");

  let designId: string | undefined;
  try {
    designId = await upsertPosterDesign(db as Db, {
      posterType: "show",
      title,
      designer,
      year,
      imageUrl,
    });
  } catch {
    // poster_design not migrated — copy stays unlinked
  }

  const values = {
    userId,
    title,
    designer,
    year,
    owned: true,
    state: "own",
    imageUrl,
    gradient: gradientFor(title + designer),
    editions: [],
    designId,
    imageHash: /^[0-9a-f]{16}$/.test(hash) ? hash : undefined,
  };
  try {
    const inserted = await (db as Db)
      .insert(t.posters)
      .values(values)
      .returning({ id: t.posters.id });
    await track(db as Db, userId, "first_poster");
    if (imageUrl) await track(db as Db, userId, "poster_upload");
    revalidatePath("/", "layout");
    return { ok: true, id: inserted[0]?.id };
  } catch (error) {
    if (!isUndefinedColumn(error)) {
      console.warn("[quick add] failed:", error);
      return { ok: false, error: "Couldn\'t save — try the full form." };
    }
    const { designId: _a, imageHash: _b, ...legacy } = values;
    const inserted = await (db as Db)
      .insert(t.posters)
      .values(legacy)
      .returning({ id: t.posters.id });
    revalidatePath("/", "layout");
    return { ok: true, id: inserted[0]?.id };
  }
}
