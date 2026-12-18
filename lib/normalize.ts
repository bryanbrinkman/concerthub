/**
 * Normalization + hygiene helpers for the communal catalog (ROADMAP:
 * integrity phase). Pure functions — no DB access — shared by the add
 * flows, the importer, the audit script, and the admin review UI.
 */

/** Lowercase, strip diacritics, collapse punctuation/whitespace. */
function fold(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Canonical comparison key for a venue name: folds case/punctuation,
 * drops a leading "the", and unifies the spellings that cause most
 * duplicate venues (theatre/theater, amphitheatre/amphitheater,
 * centre/center) plus noise words ("the fillmore" = "fillmore").
 * NEVER a display value — only a match key.
 */
export function normalizeVenueName(name: string): string {
  return fold(name)
    .replace(/^the /, "")
    .replace(/\btheatre\b/g, "theater")
    .replace(/\bamphitheatre\b/g, "amphitheater")
    .replace(/\bamp\b/g, "amphitheater")
    .replace(/\bcentre\b/g, "center")
    .replace(/\bctr\b/g, "center")
    .replace(/\baud\b/g, "auditorium")
    .replace(/\bballrm\b/g, "ballroom");
}

/** Canonical comparison key for a performer name. */
export function normalizeArtistName(name: string): string {
  return fold(name).replace(/^the /, "");
}

/** Match key for a city (venue dedupe is always name+city scoped). */
export function normalizeCity(city: string): string {
  return fold(city).replace(/^st /, "saint ");
}

export interface PerformerVerdict {
  ok: boolean;
  /** Why the name looks invalid (set when ok is false). */
  reason?:
    | "day_of_week"
    | "calendar_date"
    | "stage_label"
    | "schedule_label"
    | "combined_names"
    | "too_long";
  /** Hard junk is safe to drop silently at import time; everything else
   * only gets FLAGGED for admin review, never auto-removed. */
  hard: boolean;
}

const OK: PerformerVerdict = { ok: true, hard: false };

const DAY_RE = /^(mon|tues?|wednes|thurs?|fri|satur|sun)day$/i;
const MONTH_RE =
  /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(st|nd|rd|th)?(,?\s*\d{4})?$/i;
const NUMERIC_DATE_RE = /^\d{1,4}[-/.]\d{1,2}([-/.]\d{1,4})?$/;
const STAGE_RE =
  /^(the\s+)?((main|second|2nd|third|3rd|side|north|south|east|west|outdoor|indoor)\s+)?(stage|tent|pavilion)(\s+\d+|\s+[a-z])?$/i;
const SCHEDULE_RE =
  /^(day\s*\d+|doors?|lineup|schedule|set\s*times?|tba|tbd|tb[ad]|more\s+tba|and\s+(many\s+)?more|special\s+guests?|headliners?|supports?|a-z|after\s*party)$/i;

/**
 * Classify a would-be performer name. Festival imports historically
 * produced junk rows ("Saturday", "June 7", "Main Stage", "Day 2",
 * "A + B + C + D + …"); this is the chokepoint that catches them.
 * Legitimate oddities (one-word bands, numbers like "311", "The 1975")
 * stay ok — only unambiguous schedule noise is `hard`.
 */
export function classifyPerformerName(raw: string): PerformerVerdict {
  const name = raw.trim();
  if (!name) return { ok: false, reason: "schedule_label", hard: true };
  if (DAY_RE.test(name)) return { ok: false, reason: "day_of_week", hard: true };
  if (MONTH_RE.test(name) || NUMERIC_DATE_RE.test(name)) {
    // "311" / "1975" style band names are a single number with no
    // separators — those don't match NUMERIC_DATE_RE (which needs one).
    return { ok: false, reason: "calendar_date", hard: true };
  }
  if (STAGE_RE.test(name)) return { ok: false, reason: "stage_label", hard: true };
  if (SCHEDULE_RE.test(name)) {
    return { ok: false, reason: "schedule_label", hard: true };
  }
  if (name.length > 80) return { ok: false, reason: "too_long", hard: false };
  // "A + B + C", "A / B / C", "A • B • C": two or more joiners usually
  // means a schedule line was pasted as one "artist". One joiner is a
  // legitimate collab ("Elton John & Billy Joel") — leave those alone.
  const joiners =
    (name.match(/\s[+/•|]\s/g) ?? []).length +
    (name.match(/\bb2b\b/gi) ?? []).length;
  if (joiners >= 2) return { ok: false, reason: "combined_names", hard: false };
  return OK;
}

/**
 * Consistent display title for a poster/design from whatever verified
 * metadata exists — unknowns simply drop out instead of placeholding.
 * "Pearl Jam — Benaroya Hall, Seattle 2003" / "Phish — Summer Tour 1999"
 * / bare stored title as the last resort.
 */
/** A stored poster title that carries no identifying information —
 * placeholder words, bare "poster"/"print", or empty. Used to decide
 * when the derived display title should lead; the user-entered title
 * is always preserved and shown alongside. */
export function isGenericPosterTitle(title: string | null | undefined): boolean {
  const clean = (title ?? "").trim().toLowerCase();
  if (clean.length < 3) return true;
  return /^(untitled|poster|print|show poster|gig poster|concert poster|tour poster|festival poster|unknown|n\/?a)$/.test(
    clean,
  );
}

export function posterDisplayTitle(parts: {
  artistName?: string;
  eventName?: string;
  tourName?: string;
  venueName?: string;
  city?: string;
  year?: number | string;
  fallbackTitle: string;
}): string {
  const subject = parts.eventName ?? parts.artistName;
  if (!subject) return parts.fallbackTitle;
  const where = parts.tourName ?? [parts.venueName, parts.city].filter(Boolean).join(", ");
  const when = parts.year ? ` ${parts.year}` : "";
  return where ? `${subject} — ${where}${when}` : `${subject}${when}`;
}
