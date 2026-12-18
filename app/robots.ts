import type { MetadataRoute } from "next";

const BASE = "https://concertcollect.com";

/**
 * Crawlers may index the public archive; personal, auth, and write
 * routes are kept out. The public archive IS the SEO strategy, so the
 * detail routes (shows, posters, artists, venues) are deliberately open.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/admin",
          "/api/",
          "/my-shows",
          "/my-posters",
          "/my-gallery",
          "/collections",
          "/tickets",
          "/merch",
          "/memories",
          "/add/",
          "/edit/",
          "/import",
          "/login",
          "/trading", // Trading Post — personal interest actions
          "/search", // internal search results — no thin SERP-in-SERP pages
          "/c/", // share-link collection views — reachable, not advertised
          "/walls/", // share-link wall arrangements
          "/wantlist", // personal
          "/rewind", // personal (shared rewinds live under /u/, noindexed)
          "/activity", // personalized feed
          "/contribute", // signed-in work queue
        ],
      },
    ],
    sitemap: `${BASE}/sitemap.xml`,
    host: BASE,
  };
}
