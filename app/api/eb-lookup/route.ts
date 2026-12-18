import { NextResponse } from "next/server";

import { currentUserId } from "@/auth";
import { badContentType, isJsonRequest } from "@/lib/request-guard";
import {
  getExpressoBeansDetails,
  parseExpressoBeansPaste,
  parseExpressoBeansUrl,
} from "@/lib/expressobeans";

/**
 * POST /api/eb-lookup { url, pageText? }
 *
 * Parse a pasted Expresso Beans item link and return catalog facts
 * (edition size, dimensions, technique, market value) to prefill the
 * add/edit-poster form. When `pageText` is supplied (the collector
 * copied the EB page from their own browser), we parse that and fetch
 * nothing — EB's bot protection blocks server fetches, and the human-
 * carried text is the sanctioned path. Signed-in only; at most one
 * cached page read per item — never a crawler.
 */
export const maxDuration = 20;

const MAX_PASTE_BYTES = 300_000;

export async function POST(request: Request) {
  if (!isJsonRequest(request)) return badContentType();
  const userId = await currentUserId();
  if (!userId) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  let body: { url?: string; pageText?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }

  const id = parseExpressoBeansUrl(String(body.url ?? ""));
  if (!id) {
    return NextResponse.json({
      details: null,
      error: "That doesn't look like an Expresso Beans item link.",
    });
  }

  const pageText = String(body.pageText ?? "").slice(0, MAX_PASTE_BYTES);
  if (pageText.trim().length > 40) {
    return NextResponse.json({ details: parseExpressoBeansPaste(id, pageText) });
  }

  const details = (await getExpressoBeansDetails(id)) ?? null;
  return NextResponse.json({
    details,
    // The id parses from the URL alone, so the link is still recordable
    // when EB's bot protection blocks our single-page read.
    id,
    error: details
      ? undefined
      : "EB blocked the robot read — link saved. Paste the page text below to fill details.",
    blocked: !details,
  });
}
