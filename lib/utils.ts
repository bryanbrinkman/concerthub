import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** "2022-09-14" -> "Wed, Sep 14, 2022" (parsed as a local date, not UTC). */
export function formatShowDate(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return date.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/**
 * Physical print size in inches from a legacy dimensions string —
 * `18" x 24"`, `18x24`, `18 × 24 in` all parse (width first).
 */
export function parsePosterSizeIn(
  dimensions?: string,
): { widthIn: number; heightIn: number } | undefined {
  if (!dimensions) return undefined;
  const match = dimensions.match(
    /(\d+(?:\.\d+)?)\s*(?:"|”|in(?:ch(?:es)?)?)?\s*[x×]\s*(\d+(?:\.\d+)?)/i,
  );
  if (!match) return undefined;
  const widthIn = Number(match[1]);
  const heightIn = Number(match[2]);
  if (!Number.isFinite(widthIn) || widthIn <= 3 || widthIn >= 100) {
    return undefined;
  }
  return {
    widthIn,
    heightIn:
      Number.isFinite(heightIn) && heightIn > 3 && heightIn < 100
        ? heightIn
        : widthIn,
  };
}

/** Edition size for display: structured fields first, legacy fallback. */
export function formatEditionSize(edition?: {
  widthIn?: number;
  heightIn?: number;
  dimensions?: string;
}): string | undefined {
  if (edition?.widthIn && edition?.heightIn) {
    return `${edition.widthIn}" × ${edition.heightIn}"`;
  }
  return edition?.dimensions || undefined;
}

/**
 * URL slug for a poster artist (free-text designer name). Poster artists
 * aren't their own DB entity, so the slug is the stable public key that
 * groups every print sharing a designer name.
 */
export function posterArtistSlug(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** "2014-06-06".."2014-06-08" → "June 6–8, 2014" (multi-day events). */
export function formatDateRange(startIso: string, endIso: string): string {
  const [sy, sm, sd] = startIso.split("-").map(Number);
  const [ey, em, ed] = endIso.split("-").map(Number);
  const month = (m: number, style: "long" | "short" = "long") =>
    new Date(2000, m - 1, 1).toLocaleDateString("en-US", { month: style });
  if (sy === ey && sm === em) return `${month(sm)} ${sd}–${ed}, ${sy}`;
  if (sy === ey)
    return `${month(sm, "short")} ${sd} – ${month(em, "short")} ${ed}, ${sy}`;
  return `${month(sm, "short")} ${sd}, ${sy} – ${month(em, "short")} ${ed}, ${ey}`;
}

/**
 * Pull real section/row/seat/price out of a ticket ephemera detail line
 * like "Sec 110 · Row 18 · Seat 7 · $89.50" so the default ticket-stub
 * artwork can print the actual seats.
 */
export function parseTicketStub(detail?: string): {
  sec?: string;
  row?: string;
  seat?: string;
  price?: string;
} {
  if (!detail) return {};
  const sec = detail.match(/sec(?:tion)?\.?\s*[:#]?\s*([A-Za-z0-9]+)/i)?.[1];
  const row = detail.match(/row\.?\s*[:#]?\s*([A-Za-z0-9]+)/i)?.[1];
  const seat = detail.match(/seat\.?\s*[:#]?\s*([A-Za-z0-9]+)/i)?.[1];
  const price = detail.match(/\$\s?(\d+(?:\.\d{2})?)/)?.[0]?.replace(/\s/, "");
  return { sec, row, seat, price };
}

/** Normalize a user-entered website into an absolute URL (adds https://
 * when no scheme is present); undefined for blank input. */
export function normalizeUrl(url?: string): string | undefined {
  const value = (url ?? "").trim();
  if (!value) return undefined;
  return /^https?:\/\//i.test(value) ? value : `https://${value}`;
}

/** Bare host for display — "killeracid.com" from "https://killeracid.com/". */
export function displayHost(url?: string): string | undefined {
  const value = (url ?? "").trim();
  if (!value) return undefined;
  return value
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/\/+$/, "");
}

/** "$1,234" from integer cents (whole dollars — estimates, not invoices). */
export function formatUsd(cents: number): string {
  return `$${Math.round(cents / 100).toLocaleString("en-US")}`;
}

/**
 * Loose money parse → cents: "$1,234.56", "1234", "about $60" all work.
 * Undefined when there's no plausible dollar figure.
 */
export function parseUsdToCents(value?: string | null): number | undefined {
  if (!value) return undefined;
  const match = value.replace(/,/g, "").match(/(\d+(?:\.\d{1,2})?)/);
  if (!match) return undefined;
  const dollars = Number(match[1]);
  return Number.isFinite(dollars) && dollars > 0 && dollars < 10_000_000
    ? Math.round(dollars * 100)
    : undefined;
}

/** "2022-09-14" -> "Sep 14, 2022" */
export function formatShortDate(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
