# Security audit — December 2026

Scope: authentication, authorization, ownership, admin, uploads, rate
limiting, input validation, XSS/CSRF, secrets, image access. Findings
were fixed in the same change set unless listed under "Accepted risks /
manual configuration".

## Fixed in this audit

| Area | Finding | Fix |
| --- | --- | --- |
| XSS | JSON-LD `<script>` payloads were serialized with plain `JSON.stringify`, so a user-contributed title containing `</script>` could break out of the tag | `components/json-ld.tsx` escapes `<` as `\u003c` before injection |
| CSRF | Cookie-authenticated JSON API routes (`/api/add-show`, `/api/import`, `/api/ai-analyze`, `/api/track`, `/api/eb-lookup`, `/api/enrich`, `/api/setlist-lookup`) parsed bodies without checking `Content-Type`, leaving the classic `text/plain` cross-site form-post rider open | All POST routes now require `application/json` (`lib/request-guard.ts`); cross-origin JSON triggers a CORS preflight these routes never approve. Server actions keep Next's built-in origin checks |
| Admin | Admin cookie compared with `===` (not timing-safe) | `isAdmin()` uses `crypto.timingSafeEqual` on equal-length buffers |
| Abuse | New `/api/track` endpoint | Allowlisted event names only, signed-in only, 50 events/user/day cap, no payload accepted |

## Verified sound (no change needed)

- **Authentication**: Auth.js v5; JWT sessions; credentials provider
  verifies scrypt-hashed passwords (`lib/password.ts`); Google OAuth via
  adapter. Auth failures in the layout degrade to signed-out rendering.
- **Authorization / ownership**: every user-data write in every server
  action carries `eq(<table>.userId, ctx.userId)` (or
  `followerId`/`claimedBy` equivalents) in its WHERE — spot-audited
  across `manage-actions`, `collection-actions`, `memory-actions`,
  `gallery-actions`, `show-actions`, `add/actions`, `trading/actions`,
  `poster-artists/actions`. Users cannot modify another user's
  collection, preferences, walls, memories, or claims.
- **Communal records** (shows): editable by any signed-in user BY
  DESIGN (wiki model), with provenance (`created_by`), full revision
  log (`record_revision`), community flags, and admin-only merges.
- **Admin permissions**: every admin action goes through
  `requireAdminDb()`; merges/deletes/badge grants/claim approvals are
  unreachable without the admin cookie. Admin pages are `noindex` and
  robots-disallowed.
- **Private fields by structure**: public queries never select
  `acquired_price`, `private_notes`, value fields, ephemera seat data,
  or emails; CSV export only serves the signed-in owner's own rows;
  digest unsubscribe links are HMAC-signed (AUTH_SECRET).
- **SSRF**: server fetches go only to fixed hosts (setlist.fm, EB base
  URL by parsed numeric id, api.ebay.com, api.anthropic.com);
  `/api/ai-analyze` accepts only `res.cloudinary.com` image URLs.
- **Input validation**: numeric/enum fields parsed and allowlisted
  (`POSTER_STATES`, flag entities/reasons, digest values, poster
  statuses); URLs normalized to `https://` before storage; uploaded
  images are canvas re-encoded client-side (strips EXIF/GPS) and capped.
- **Rate limiting**: AI analysis capped at 25/user/day + 300/day
  global (DB-backed, survives serverless restarts); trading interest
  capped 20/day; track endpoint 50/day.
- **Secrets**: all keys are server-side env vars; the only
  `NEXT_PUBLIC_*` values are the Cloudinary cloud name + unsigned
  preset (public by design, see below). `.env.local` is gitignored; no
  secrets in the repository.

## Accepted risks / manual configuration

1. **Cloudinary unsigned preset** (`NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET`):
   unsigned presets are usable by anyone who reads the page source.
   Mitigate in the Cloudinary console: restrict the preset to image
   types, set a max file size, enable moderation, and cap transformations.
   A signed-upload route is the long-term fix (ROADMAP).
2. **Login throttling**: no rate limit on `/login` credential attempts
   (serverless memory is per-instance, so an in-process limiter would be
   decorative). Mitigate with Vercel WAF / Attack Challenge Mode, or add
   a DB-backed attempt counter if abuse appears.
3. **Image access**: Cloudinary delivery URLs are public (standard for
   this product class — poster art is public content). Private-note
   photos are not a feature; nothing sensitive is uploaded by design.
4. **Admin model** is a single shared password (owner-operated site).
   Rotating `ADMIN_PASSWORD` or `AUTH_SECRET` invalidates sessions. Move
   to role-based accounts before adding a second administrator.
5. **Dependency audit**: `npm audit` should run in CI once the project
   has one; dependencies are few and current (Next 15 / React 19 /
   drizzle / next-auth beta — pin before GA upgrades).
