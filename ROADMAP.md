# Concert Collect — Implementation Roadmap

Concert Collect is the definitive community archive for concert posters:
poster-first, show-connected, memory-anchored. The product combines the
catalog backbone of **Discogs**, the personal-log warmth of **Letterboxd**,
the collector market intelligence of **Expresso Beans**, and the live-music
ground truth of **Setlist.fm** — around one differentiating triangle:
**the concert ↔ the artwork ↔ the personal memory**.

This roadmap was written against a full audit of the repository
(December 2026). Phases are additive, migration-backward-compatible, and
sequenced so each ships value alone.

---

## Current state (what already exists — do not rebuild)

**Stack**: Next.js 15 App Router + React 19 RSC, Tailwind v4 (amber/gold
theme tokens in `app/globals.css`), Drizzle ORM on Neon Postgres
(`lib/db/schema.ts`; idempotent SQL migrations in `drizzle/` run manually
in the Neon SQL editor — 0000–0017 all applied), Auth.js v5 (Google +
credentials), deployed on Vercel (auto-deploy from this branch).

**Catalog backbone (Discogs pillar)**
- Communal tables: artists, venues, tours, shows, show_performers
  (billing-aware lineups), poster_artists (designer entity + website).
- `poster_design` (0015): canonical design keyed by deterministic md5 of
  show|title|designer; copies link via `posters.design_id`. Backfilled.
  First consumer: cross-collector have/want counts on poster pages.
- Communal-data protection: show edits are fill-only; lineups additive;
  user-owned rows owner-scoped in every WHERE.
- Variant graph (`posters.variant_of`), poster types (show/tour/festival).
- Provenance: `source_name`/`source_url` + visible "Catalog data via …"
  credit (0016); Expresso Beans ids render credit links.

**Collection & memory (Letterboxd pillar)**
- Collection states (Have/Want/Trade/Sale) with one-click switcher.
- Copy-level fields (0014): condition, framed, acquiredOn, acquiredPrice,
  privateNotes — price/notes owner-only by structure.
- Valuation (0017): value_cents/source/valued_at; EB community value via
  human-in-the-browser paste flow; eBay asking-price comps (Browse API,
  keys pending); My Posters stats band with est. value tile.
- Memories, show photos, ephemera (tickets), media links; gallery walls
  (drag layout, aspect-true JPG export, perspective-correction tool).
- Founding Collector badge (user_badges), collection stats, public
  sharing: /u/[id], /c/[id], public show pages with setlists.

**Integrations**
- setlist.fm: search-first add-show wizard, attendance import, setlist
  resolution (SETLISTFM_API_KEY).
- Expresso Beans: *browser-powered only* — EB bot-blocks servers and its
  robots.txt opts out of AI access (see docs/eb-probe.md). "Find on EB"
  deep-link + URL paste + page-text paste parsing. Never crawl EB.
- eBay: official Browse API comps in lib/ebay.ts (asking prices; sold
  data is partner-gated at eBay).
- Bulk tooling: scripts/seed-shows.ts (setlist.fm backbone seeder),
  scripts/import-posters.ts (CSV with per-row source credit).

**SEO**: per-record metadata, JSON-LD (MusicEvent/VisualArtwork/etc.),
OG image, image sitemap, poster-first root metadata.

**Known constraints**
- Dev sandbox has no node_modules; the Vercel deploy build is the compile
  gate. Type-checks can be run in the "concerthub" cloud environment.
- Never scrape EB or eBay; keep all external reads official-API or
  human-carried. Credit every imported fact (source fields exist).
- Migrations must stay idempotent + backward-compatible; resilient
  read/write guards (cause-chain 42703 detection, legacy fallbacks) are
  the house pattern for schema lag.

---

## Phases

### Phase 1 — Design pages: the canonical catalog unit  ✅ (this commit)
The Discogs move: give every `poster_design` a public page — THE page for
that artwork, aggregating all copies across collectors.
- `/designs/[id]`: artwork hero, design facts, the show it documents
  (date/venue/lineup link), poster-artist link, community have/want
  counts, copies-in-collections grid, variant context.
- Poster (copy) pages link up to their design page; the community-count
  line becomes that link.
- No migration needed (0015 already live). Design pages with ≥2 linked
  copies join the sitemap later (avoid thin duplicates at first).

### Phase 1.5 — Data integrity  ✅ (shipped; migration 0018)
Five workstreams from the integrity brief, all additive:
- **Concert dedup**: candidate detection (setlist.fm ids, normalized
  performer/venue names, local dates) in `lib/integrity.ts`; human
  review in `/admin/integrity` + dry-run `npm run db:audit`; merge
  machinery (`lib/merge.ts`) re-points every poster/attendance/memory/
  photo/ephemera/collection row before deleting the duplicate — nothing
  auto-merges, and early/late-show + festival groups are labeled as
  possibly legitimate.
- **Performer cleanup**: `classifyPerformerName` (days, dates, stages,
  schedule labels, combined strings) blocks hard junk at every lineup
  entry point, surfaces the rest for admin review (merge / remove /
  delete-if-unused). Collabs, co-headliners and festivals stay legal.
- **Venue normalization**: `venue_alias` table + normalized match keys;
  merges record the dropped spelling as an alias so future adds resolve
  canonically. Same-name-different-city venues are never flagged.
- **Poster metadata**: `printer` on editions; `verification` status on
  copies (badge renders when verified); `posterDisplayTitle` helper;
  canonical design / variant / copy separation already live (0013/0015).
- **Provenance**: `created_by`/`created_at`/`updated_at` on shows and
  posters; `record_revision` edit log (owner-private fields scrubbed);
  `record_flag` community reports → admin moderation queue; "Report an
  issue" on show/poster/design pages; Explore no longer labels
  posterographies "complete".
Follow-ups: artist alias table (a-ka names), design-level dedup/merge
(Phase 3), verification workflow UI (who verifies, evidence links).

### Phase 1.75 — Homepage & visual system  ✅ (shipped)
- Hero promise ("Every show. Every poster. Every memory."), universal
  search, three primary actions (Start Collecting / Explore Posters /
  Import Concert History).
- Dynamic real-data sections, each hidden until the archive can back it
  honestly: Recently Added Posters, On This Day, Featured Poster Artist
  + Featured Collection (deterministic daily rotation), Most Wanted
  (real distinct-collector want counts), Most Documented Performers,
  Recently Documented Shows, real 7-day contribution counts. Nothing
  fabricated; "popular" is labeled "most documented".
- Theme: warm archival neutrals (artwork carries the color), editorial
  system-serif display headlines (no build-time font downloads), amber
  selection color, slightly reduced radii, flat primary CTAs (gradient
  CTA removed).
- Poster display: masonry layout option on /posters (true aspect
  ratios, no crop), lightbox 1:1 zoom toggle in PosterGallery,
  decoding=async + lazy loading on grids.
- Accessibility: skip-to-content link, main landmark, prefers-reduced-
  motion global guard, labeled search input, named image-only links,
  aria-hidden decorative icons. (Icon buttons were already labeled.)
Follow-ups: live-breakpoint audit in a running browser (not possible in
this sandbox), bottom mobile tab bar, next/image migration.

### Phase 2 — The memory loop (the differentiator)  ✅ (shipped; migration 0019)
Letterboxd's trick: the log entry is personal, the catalog communal.
- Memories get opt-in sharing (0019: `public` boolean, default false —
  private by structure; public surfaces only ever query public=true).
- "The night this is from": the poster page's show card now carries the
  owner's memory — always visible to the owner (with a private marker
  and edit link), visible to others only when opted public; owners with
  no memory get the "What do you remember about this night?" prompt.
- After-add nudge: saving a poster from a show lands at the show's
  memory panel with a fresh-poster prompt (?saved=poster#memory).
- Collector profiles (/u/[id]): "Nights remembered" — up to six shared
  memory excerpts linking back to their shows.
Follow-ups: shared memories on /c/ collection pages; show photos on
poster pages; memory excerpts in the Explore feed.

### Phase 2.5 — Collecting as the core loop  ✅ (shipped; migration 0020)
- Three independent relationships: Own (copies with full private copy
  details — now including acquired-from source), Want (its own record),
  I Was There (attendance; public show pages show the aggregate count +
  one-tap "I was there"). Aggregates: design pages count have/want,
  show pages count attendance — counts only, never who, never details.
- Wantlist: dedicated /wantlist — filters (performer, poster artist,
  venue, year), grail priority, desired-variant notes, "Got it!"
  promotion, opt-in public sharing at /u/[id]/wantlist (default
  private via user_pref; prefs live OFF the user table so auth never
  sees migration lag), and in-app match alerts.
- Trading Post v1 replaces "coming soon": existing one-click states map
  to Available for trade / Open to offers / Not available; design-level
  matching both directions (your wants ↔ their availables); raise-a-
  hand interest (unique per print, 20/day cap, note ≤300 chars);
  blocking (both ways, clears standing interest), per-collector
  reporting into the admin queue; names + profile links only — contact
  details never shared; no payments/escrow/shipping (deliberate).
- Collection management: My Posters sorting (date acquired, concert
  date, performer, poster artist, venue, year, printing method, edition
  size, framing) + framed/technique filters + CSV export of the whole
  collection (own data, private fields included) at
  /api/export/collection.
Notifications stay in-app (match banners) by owner preference — no
emails.

### Phase 2.75 — AI-assisted cataloging  ✅ (shipped; migration 0021)
Photograph a poster → high-quality entry with minimal typing.
- Provider abstraction in lib/ai.ts (Anthropic implementation, plain
  fetch, key server-side only); feature-flagged on ANTHROPIC_API_KEY —
  the manual form never depends on it, and basic collection management
  needs no paid API.
- Upload pipeline: canvas re-encode on-device strips ALL metadata
  (EXIF/GPS) before upload, caps dimensions, enforces the 20MB limit,
  and computes a 64-bit perceptual dHash in the same pass.
- /api/ai-analyze: signed-in only, Cloudinary-URL-validated (no
  arbitrary external fetching), rate-limited (25/user/day, 300/day
  global), usage + estimated cost logged to ai_usage (admin readout).
- Honesty contract: every extracted field carries source (printed on
  the poster w/ evidence quote vs. inferred) + confidence; the model is
  instructed to NEVER invent attributions/editions/dates/venues;
  output is schema-validated, sanitized, junk-performer-filtered, and
  only ever PREFILLS the form the collector reviews. DB matches and
  duplicates are labeled separately. Nothing becomes verified data.
- Duplicate detection: dHash Hamming distance (≤10) + metadata match
  (performer/year), surfaced as warnings with links.
- Batch mode: /add/batch review queue — drop up to 20 photos, per-row
  analyze/edit/save via quickAddPosterAction; works fully manually too.
Follow-ups: hash backfill for pre-0021 images; show-linking from
analysis matches; per-field accept-all.

### Phase 2.9 — Collector profiles & virtual walls  ✅ (shipped; migration 0022)
- /u/[id] rebuilt as a personal music archive: Overview (name, badge,
  span), Poster Wall, Statistics, Concert Timeline, Favorite
  Performers, Wantlist link (existing opt-in), Contributions — with
  anchor navigation and per-section owner visibility controls
  (user_pref.profile_sections; default all visible; prices/private
  notes/photos/ephemera details still never render).
- Statistics all computed from real rows: concerts, unique performers
  (bill-aware), venues, cities, posters, poster artists, first concert,
  most-seen performer, most-visited venue, attendance span, year-by-
  year bars. No invented "coverage" ratios.
- Virtual poster wall: wall style settings (6 backgrounds, 3 textures,
  4 frame styles, 3 spacing presets) applied live + saved; multiple
  named arrangements (wall_arrangement) each shareable at /walls/<id>;
  aspect ratios + relative physical sizing preserved (existing);
  JPG social export now uses the chosen wall color.
- Concert timeline: date, performer, venue, the collector's poster
  artwork, opted-in memory excerpts, setlist.fm links, favorites.
- TicketArt fix: generated stubs NO LONGER fabricate seat/row/section
  numbers — real ticket-ephemera data renders them; otherwise the stub
  reads "COMMEMORATIVE STUB · NOT AN ORIGINAL TICKET".

### Phase 2.95 — Between-concerts engagement  ✅ (shipped; migration 0023)
- On This Day: personal strip on the homepage + rich cards on /activity
  (your shows on today's date with posters, memories, photo counts);
  the public historical section from real records stays on the home.
- Following (follow table): performers, poster artists, venues,
  collectors — Follow buttons on all four page types; 500-follow cap.
- Activity feed (/activity, in main nav): derived LIVE from real rows
  (no event table → nothing to dedupe, nothing private can leak):
  newly archived posters, new variants, newly credited poster artists,
  new public collections, communal show records completed. Signed-in
  extras: "From who you follow" and "Wants of yours, available now".
- Other people who were there: OPT-IN (user_pref.show_attendance,
  default off; checkbox in profile visibility) — "Who was there" card
  on show pages lists only consenting attendees; counts stay aggregate
  for everyone else.
- Related discovery on poster pages: same designer / same performer /
  variant family (existing) + same tour + same venue — all from actual
  entity relationships.
- Notifications: in-app activity always on; optional email digest
  (off | daily | weekly, default off) built per-user from live data,
  skipped entirely when empty (no engagement nags), HMAC one-click
  unsubscribe, Vercel crons in vercel.json (needs CRON_SECRET env;
  email itself flagged on RESEND_API_KEY).

### Phase 2.97 — Community contribution system  ✅ (shipped; migration 0024)
- /contribute dashboard (under More in the nav): your own completable
  records (missing credit / edition / image, deep-linked to the fix),
  the "did this show have a poster?" research queue (follows-aware:
  defaults to your performers + venues, toggle to everything),
  archive-wide open work (honest counts: uncredited, un-editioned,
  unverified, open reports, possible duplicates), and recently
  completed metadata from the live activity derivation.
- Poster availability per show (show.poster_status, 0024): unknown |
  none_known | confirmed_none, recorded on show pages (card renders
  only when NO poster is cataloged by anyone — a cataloged print IS
  the confirmation). The definitive "confirmed none" REQUIRES cited
  evidence (≥10 chars) and records who set it + a revision log entry.
- Enamel-pin badge system (lib/badges.ts + BadgePin): 14 pins in the
  site palette (pure CSS enamel look). AUTO pins sync idempotently
  from real milestones/accepted contributions (first show/poster,
  10/25/50 posters, 100/250 concerts, archivist, artist/venue
  historian, metadata detective, variant collector) — insert-only,
  never revoked, never volume-for-volume's-sake. REVIEWED pins are
  excluded from auto-award: Founding Collector is ADMIN-ASSIGNED
  (award/revoke per account on /admin; the old auto-award at 10
  posters and the progress bar are REMOVED, profile fallback too) and
  Verified Poster Artist requires identity review.
- Artist profile claiming (artist_claim, 0024): signed-in collectors
  claim a poster-artist page with written evidence (one open claim per
  user+page; blocked once a page is verified); admin reviews on
  /admin/integrity (approve → page linked via claimed_by + badge
  granted; reject keeps the record + reason). Verified artists get a
  chip on their page + can edit their website; posterography records
  stay community-editable and moderated.

### Phase 2.98 — Technical SEO + archive search  ✅ (shipped; migration 0025)
- Human-readable canonical URLs (lib/paths.ts): /posters|shows|artists|
  venues/<id>/<slug> — slug from real record fields (performer-venue-
  year / -date, name-city). Every pre-slug URL keeps working: bare-id
  and stale-slug requests 308-redirect to the canonical, canonical tags
  + JSON-LD + sitemap all emit the slugged URL, and the main public
  surfaces (home, browse pages, public views, show/artist/poster pages)
  link sluged directly. Poster-artist pages were already slugged.
- Sitemap: slugged URLs with image entries; share-link collections
  REMOVED per "no private collections in sitemaps" (/c/ and /walls/ are
  now noindex + robots-disallowed but stay shareable); shows still
  gated on having a poster so thin pages stay out.
- robots.txt: added /search, /c/, /walls/, /wantlist, /activity,
  /contribute to the personal/thin disallow list.
- Filtered list views: /posters, /shows, /artists, /venues,
  /poster-artists all carry a static canonical to their base path, so
  ?q=/&year=/&layout= combinations never index as duplicates; the
  browse pages gained unique titles/descriptions + CollectionPage
  JSON-LD (counts only where the real total is known).
- Search (/search, ⌘K palette hands off to it, SearchAction JSON-LD
  points at it, noindex): lib/search.ts — typo-tolerant trigram
  scoring in-process over bounded selects (no extension required),
  venue aliases (0018) + NEW performer aliases (artist_alias, 0025,
  auto-recorded on admin merges), partial matches, year/month/exact-
  date parsing, combined queries ("Cursive 2012 Bowery Ballroom" →
  the night where performer + venue + year line up), results grouped
  Shows / Posters / Performers / Venues / Poster artists, ranked by
  term coverage only — no popularity weighting.
- Scale-up path (not needed at current size): pg_trgm GIN indexes and
  SQL-side similarity once tables outgrow in-process scoring.

### Phase 2.99 — Admin, analytics, security & performance  ✅ (shipped; migration 0026)
- Admin growth dashboard: users / active-30d / posters / concerts /
  verified artists / contributions / pending moderation / duplicates /
  reports / missing metadata / AI cost, + activation & retention funnel.
- Privacy-conscious product analytics (product_event, 0026): milestone
  events once per user, repeatable events, 7/30-day returns via
  user_pref.last_seen_at — no IP/UA/referrer/payload columns by design.
- Security audit (docs/security-audit.md): JSON-LD escaping, timing-safe
  admin check, JSON content-type CSRF guard on cookie-authed APIs,
  allowlisted+capped /api/track; ownership predicates verified across
  every action file.
- Performance: hot-join indexes (0026), Cloudinary sized renditions on
  all grids, /posters pagination (60/page after filters).
- Rewind: /rewind (own, year picker, share) + /u/[id]/rewind/[year]
  (public, timeline-visibility-gated) from real records only.
- "I have this print / I want it" on others' records → own copy with
  catalog facts only → edit form.
- Tests: npm test (node:test + tsx) for paths/search/seo/normalize/img.
- Docs: CHANGELOG.md, security audit, README deploy instructions,
  .env.example now covers ANTHROPIC_API_KEY + CRON_SECRET.
- Known follow-ups: signed Cloudinary uploads (unsigned preset is an
  accepted, console-mitigated risk), login throttling via WAF or a
  DB-backed counter, role-based admin before a second administrator,
  npm audit in CI.

### Phase 2.995 — Production-readiness audit  ✅ (shipped; migration 0027)
- See CHANGELOG 2026-12-18 "Production-readiness audit fixes": live
  collection counts, merged-record redirects + similar-name duplicate
  flagging, event/performance/performer/festival-day counting,
  attendance-claim gating, no "More by Unknown", derived display titles
  for generic poster names, fabricated-timestamp repair, site-timezone
  anniversaries, vocabulary cleanup, signed-out smoke suite.
- The ELO/MSG duplicate pair surfaces in /admin/integrity for review;
  merging it there now leaves a permanent redirect from the retired URL.

### Phase 3 — Design-first browse & dedup
- /posters browse groups copies under designs (toggle, then default).
- Merge tool for duplicate designs (owner-safe: re-points design_id,
  never deletes copies); admin-only at first.
- Design pages with ≥2 copies enter the sitemap; VisualArtwork JSON-LD
  moves design-canonical.

### Phase 4 — Community & profiles (Letterboxd social)
- Follow collectors (new `follows` table, additive); activity feed on
  Explore (new poster/memory/show events, aggregated, no emails).
- Collector profiles: top designs, recent memories, badges; richer
  /u/[id] without exposing private fields (structural privacy stays).

### Phase 5 — Trading Post v1 (EB market pillar)
- Replace "coming soon": browse For Trade/For Sale states (already
  tracked per copy), express interest via poster_interests (table
  exists), in-app only — no payments, no DMs beyond interest + reply.
- Valuation context on trade cards (est. value, EB/eBay credit lines).

### Phase 6 — Data growth
- CSV import UI wrapping scripts/import-posters.ts (file upload, dry-run
  preview, per-row source credit required).
- Artist partnership flow: poster-artist claim (verify via website),
  artist-submitted posterographies.
- Show backbone seeding runs (scripts/seed-shows.ts) per genre/scene.
- EB partnership outreach (API/permission), eBay dev-account appeal.

---

## Working rules (hold for every phase)
1. Inspect before building; improve in place; no duplicate systems.
2. Preserve data, URLs, accounts, collections. Additive migrations only;
   destructive ops never run from the app.
3. No invented historical data; no demo data in production paths.
4. No new dependencies without a named reason.
5. Verify per phase: grep-level self-review here + type-check in the
   concerthub cloud environment + Vercel deploy build as the final gate.
6. Stop and hand off at anything needing production credentials, paid
   services, or irreversible changes.
