# Changelog

## 2026-12-18 — Production-readiness audit fixes (migration 0027)

Targeted fixes for confirmed public-facing issues; no redesigns.

- **Public collections showed zero posters** while the activity feed
  claimed several: the feed trusted the stored (seeded, unmaintained)
  `item_count` column. Counts now derive live from the
  `collection_poster` join everywhere, and 0027 realigns the column.
- **Merged-record redirects** (`record_redirect`, 0027): admin merges
  of duplicate shows/venues/performers now retire the duplicate's URL
  with a permanent redirect to the canonical record — posters,
  artifacts, attendance, and setlist links all survive (merges already
  re-pointed children; nothing merges without admin review). Duplicate
  detection also now flags same-night/same-room pairs with SIMILAR
  performer names ("Jeff Lynne's ELO" vs "ELO") as likely duplicates.
- **Counting semantics**: profiles now distinguish concert events
  attended, individual artist sets witnessed (bill-aware), unique
  performers, and festival days; Rewind labels clarified to match.
- **"You were there" leaks**: show heroes and show cards claimed
  attendance to signed-out visitors (seeded demo-archive flags). All
  attendance claims are now strictly gated on the authenticated
  viewer's own records; decorative fake attendee avatars removed.
- **"More by Unknown" removed**: a missing artist credit is absent
  data, never a shared identity — no recommendations group on it.
- **Generic poster titles** ("Untitled", "Poster") now display a title
  derived from verified performer/venue/tour/year; the user-entered
  title is preserved and shown alongside.
- **Fabricated activity timestamps**: `ADD COLUMN created_at DEFAULT
  now()` had stamped every pre-existing row with the migration time,
  making the whole archive read as "added this week". 0027 nulls
  timestamp clusters (>5 identical) that only backfills/bulk inserts
  produce; weekly stats and the feed already skip unknown times.
- **Anniversary dates** now use the site timezone (SITE_TIMEZONE,
  default America/New_York) instead of UTC, so "on this day" no longer
  flips a day early in US evenings.
- Copy: setlists can never double-number (manual numbering with list
  markers suppressed), trading uses one vocabulary (For Trade / For
  Sale), "wishlist" → "wantlist", pluralization fixes.
- **Signed-out smoke suite** (`npm run smoke`): boots the production
  build with no database and asserts every public route plus the
  regression invariants above; new unit tests cover display titles and
  timezone boundaries.

All notable changes to Concert Collect. Dates are deploy dates; every
entry ships with idempotent, additive SQL in `drizzle/` (run them in
order in the Neon SQL editor — the app degrades gracefully until each
runs).

## 2026-12-18 — Growth & hardening (migration 0026)

### Added
- **Rewind** (`/rewind` + shareable `/u/[id]/rewind/[year]`): a
  collector's year in live music from their real records — shows,
  posters, most-seen performers, home venue. Respects the profile's
  timeline visibility; never shows prices or private notes.
- **"I have this print" / "I want it"** on other collectors' poster
  records: one click starts your own copy of the design (catalog facts
  only — never the other collector's copy details or private fields),
  then lands on the edit form.
- **Product analytics** (privacy-conscious, server-side only): milestone
  and activity events in `product_event` — account created, first
  concert/poster/wantlist/contribution, setlist.fm import, poster
  upload, profile/rewind shared, 7/30-day returns. No IP, user agent,
  referrer, or payload columns exist; rows cascade with the account.
- **Admin growth dashboard**: registered users, active collectors (30d),
  public posters, unique concerts, verified poster artists, catalog
  contributions, pending moderation, potential duplicates, recent
  reports, missing metadata, AI usage/cost — plus an activation &
  retention funnel.
- **Automated tests** (`npm test`): slugs/paths, search parsing + fuzzy
  matching, SEO builders, performer/venue normalization, image sizing.

### Security
- JSON-LD output escapes `<` (script-breakout via user-contributed
  titles); admin cookie check is timing-safe; cookie-authenticated JSON
  APIs require `application/json` (CSRF rider closed); new `/api/track`
  is allowlisted + capped. Full audit: `docs/security-audit.md`.

### Performance
- Indexes for the hottest joins (poster↔show/user/designer,
  show↔artist/venue/date, user_show↔show, revisions, follows).
- Cloudinary grid images now request sized, auto-format renditions
  (`f_auto,q_auto,w_*`) instead of full uploads; detail views keep
  originals.
- `/posters` browse is paginated (60/page) after filters.

## 2026-12-18 — Technical SEO & search (migration 0025)

- Human-readable canonical URLs (`/posters/<id>/<artist-venue-year>`,
  same for shows/artists/venues) with permanent redirects from every
  pre-slug URL; sitemap/canonicals/JSON-LD all emit the slugged form.
- Share-link pages (`/c/`, `/walls/`) removed from the sitemap, noindexed,
  robots-disallowed; filtered list views canonicalize to their base path.
- CollectionPage JSON-LD on browse pages; unique titles/descriptions.
- `/search`: typo-tolerant, alias-aware (venues + new performer aliases),
  date-aware archive search grouped by entity, relevance-ranked.

## 2026-12-18 — Community contribution system (migration 0024)

- `/contribute` dashboard (your completable records, poster-availability
  research queue, archive-wide open work, recently completed).
- Poster availability per show with evidence-required definitive claims.
- Enamel-pin badges: auto milestones; Founding Collector admin-assigned;
  Verified Poster Artist via identity-reviewed page claims.

## Earlier phases (same release train)

- 0023 Between-concerts engagement: On This Day, following, live-derived
  activity feed, opt-in "who was there", off-by-default email digests.
- 0022 Collector profiles: sectioned archives, styled virtual walls with
  shareable arrangements, concert timeline, per-section privacy.
- 0021 AI-assisted cataloging (flagged on `ANTHROPIC_API_KEY`): photo →
  review → save with provenance + confidence, EXIF stripping, perceptual
  duplicate detection, batch queue, DB-backed rate limits.
- 0020 Collecting core: Own/Want/Was-There, wantlist with priorities and
  variants, Trading Post v1 (no payments; block/report; no contact
  details exposed), collection sort/filter/CSV export.
- 0018–0019 Data integrity: venue aliases, revision history, community
  flags, admin merge tools, provenance, public memory opt-in.
- 0016–0017 Valuation: EB-credited values, eBay asking-price comps
  (flagged on eBay keys), collection valuation.
