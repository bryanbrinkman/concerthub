import { findArtist, findShow, findVenue, getArchive } from "@/lib/archive";

/**
 * GET /api/export/collection — the signed-in collector's own posters as
 * CSV, private fields included (it's their data, delivered only to
 * them). Uses the archive loader, so schema lag degrades gracefully.
 */

const esc = (value: unknown): string => {
  const str = value == null ? "" : String(value);
  return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
};

export async function GET() {
  const archive = await getArchive();
  if (archive.demo) {
    return new Response("Sign in to export your collection.", { status: 401 });
  }

  const header = [
    "title",
    "performer",
    "show_date",
    "venue",
    "venue_city",
    "year",
    "poster_artist",
    "poster_type",
    "status",
    "edition_name",
    "run_size",
    "copy_number",
    "technique",
    "printer",
    "width_in",
    "height_in",
    "signed",
    "markings",
    "condition",
    "framed",
    "acquired_on",
    "acquired_price",
    "acquired_from",
    "est_value_usd",
    "value_source",
    "wanted_variant",
    "grail",
    "notes",
    "private_notes",
    "image_url",
    "expresso_beans_id",
    "poster_url",
  ];

  const lines = [header.join(",")];
  for (const poster of archive.posters) {
    const show = poster.showId ? findShow(archive, poster.showId) : undefined;
    const artist = show ? findArtist(archive, show.artistId) : undefined;
    const venue = show ? findVenue(archive, show.venueId) : undefined;
    const edition = poster.editions?.[0];
    lines.push(
      [
        poster.title,
        artist?.name,
        show?.date,
        venue?.name,
        venue?.city,
        poster.year,
        poster.designer,
        poster.posterType ?? "show",
        poster.state ?? (poster.owned ? "own" : "want"),
        edition?.name,
        edition?.runSize,
        edition?.copyNumber,
        edition?.technique,
        edition?.printer,
        edition?.widthIn,
        edition?.heightIn,
        edition?.signed ? "yes" : "",
        edition?.markings,
        poster.condition,
        poster.framed ? "yes" : "",
        poster.acquiredOn,
        poster.acquiredPrice,
        poster.acquiredFrom,
        poster.valueCents != null ? (poster.valueCents / 100).toFixed(2) : "",
        poster.valueSource,
        poster.wantedVariant,
        poster.wantPriority ? "yes" : "",
        poster.notes,
        poster.privateNotes,
        poster.imageUrl,
        poster.expressoBeansId,
        `https://concertcollect.com/posters/${poster.id}`,
      ]
        .map(esc)
        .join(","),
    );
  }

  return new Response(lines.join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="concert-collect-collection-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
