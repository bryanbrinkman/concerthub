/**
 * eBay Browse API integration (official, server-side only) — live
 * asking-price comps for posters. This is eBay's generally-available
 * API: it returns ACTIVE listings (asking prices), not sold prices.
 * Sold-price history lives in the Marketplace Insights API, which is
 * limited-release/partner-gated — if access is ever granted, extend
 * this module rather than scraping.
 *
 * Requires a production keyset from developer.ebay.com in env:
 *   EBAY_CLIENT_ID, EBAY_CLIENT_SECRET
 * Every entry point degrades gracefully: missing keys, auth failures,
 * or API errors all return empty results and the UI renders nothing.
 */

export interface EbayComp {
  title: string;
  priceCents: number;
  currency: string;
  url: string;
  imageUrl?: string;
  condition?: string;
}

export interface EbayCompsResult {
  configured: boolean;
  ok: boolean;
  items: EbayComp[];
  total: number;
  /** Median asking price across the returned items, in cents (USD only). */
  medianCents?: number;
}

const EMPTY = (configured: boolean, ok = false): EbayCompsResult => ({
  configured,
  ok,
  items: [],
  total: 0,
});

/* Client-credentials token, cached in-module until shortly before expiry
 * (eBay app tokens last ~2h). */
let cachedToken: { token: string; expiresAt: number } | null = null;

async function getAppToken(): Promise<string | undefined> {
  const id = process.env.EBAY_CLIENT_ID;
  const secret = process.env.EBAY_CLIENT_SECRET;
  if (!id || !secret) return undefined;
  if (cachedToken && Date.now() < cachedToken.expiresAt - 60_000) {
    return cachedToken.token;
  }
  try {
    const res = await fetch("https://api.ebay.com/identity/v1/oauth2/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`,
      },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        scope: "https://api.ebay.com/oauth/api_scope",
      }),
      cache: "no-store",
    });
    if (!res.ok) {
      console.warn(`[ebay] token request failed: HTTP ${res.status}`);
      return undefined;
    }
    const data = (await res.json()) as {
      access_token?: string;
      expires_in?: number;
    };
    if (!data.access_token) return undefined;
    cachedToken = {
      token: data.access_token,
      expiresAt: Date.now() + (data.expires_in ?? 7200) * 1000,
    };
    return cachedToken.token;
  } catch (error) {
    console.warn("[ebay] token request failed:", error);
    return undefined;
  }
}

interface BrowseItemSummary {
  title?: string;
  price?: { value?: string; currency?: string };
  itemWebUrl?: string;
  image?: { imageUrl?: string };
  thumbnailImages?: Array<{ imageUrl?: string }>;
  condition?: string;
}

/**
 * Live eBay listings matching a free-text query ("Pearl Jam Benaroya
 * poster"). Cached ~6h per query via the Next data cache.
 */
export async function searchEbayComps(query: string): Promise<EbayCompsResult> {
  const configured = Boolean(
    process.env.EBAY_CLIENT_ID && process.env.EBAY_CLIENT_SECRET,
  );
  if (!configured) return EMPTY(false);
  const q = query.trim();
  if (q.length < 6) return EMPTY(true, true);

  const token = await getAppToken();
  if (!token) return EMPTY(true);

  try {
    const params = new URLSearchParams({ q, limit: "6" });
    const res = await fetch(
      `https://api.ebay.com/buy/browse/v1/item_summary/search?${params}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          "X-EBAY-C-MARKETPLACE-ID": "EBAY_US",
          Accept: "application/json",
        },
        next: { revalidate: 60 * 60 * 6 },
      },
    );
    if (!res.ok) {
      console.warn(`[ebay] browse search "${q}": HTTP ${res.status}`);
      return EMPTY(true);
    }
    const data = (await res.json()) as {
      itemSummaries?: BrowseItemSummary[];
      total?: number;
    };
    const items: EbayComp[] = (data.itemSummaries ?? [])
      .map((item) => {
        const value = Number(item.price?.value);
        return {
          title: (item.title ?? "eBay listing").slice(0, 120),
          priceCents: Number.isFinite(value) ? Math.round(value * 100) : 0,
          currency: item.price?.currency ?? "USD",
          url: item.itemWebUrl ?? "",
          imageUrl:
            item.image?.imageUrl ?? item.thumbnailImages?.[0]?.imageUrl,
          condition: item.condition,
        };
      })
      .filter((item) => item.url && item.priceCents > 0);

    const usd = items
      .filter((item) => item.currency === "USD")
      .map((item) => item.priceCents)
      .sort((a, b) => a - b);
    const medianCents =
      usd.length > 0
        ? usd.length % 2
          ? usd[(usd.length - 1) / 2]
          : Math.round((usd[usd.length / 2 - 1] + usd[usd.length / 2]) / 2)
        : undefined;

    return {
      configured: true,
      ok: true,
      items,
      total: data.total ?? items.length,
      medianCents,
    };
  } catch (error) {
    console.warn(`[ebay] browse search "${q}" failed:`, error);
    return EMPTY(true);
  }
}
