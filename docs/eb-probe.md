# Expresso Beans probe findings

Probe date: 2026-12-13. Reconnaissance only — 6 sequential `curl` requests, no retries.

**Headline result: the homepage and robots.txt are served to plain HTTP clients, but every
interior page tried (search results, both detail-URL forms) is behind a Cloudflare managed
JavaScript challenge and returns 403 "Just a moment…" to curl.** No search-result or
detail-page markup (edition size, dimensions, technique, prices/values) could be captured.
Additionally, robots.txt carries `Content-Signal: ai-train=no, use=reference` and disallows
`ClaudeBot`, `anthropic-ai`, and `Claude-Web` outright, so the site has explicitly opted out
of AI scraping. Working around the challenge would mean deliberately evading the site's bot
protection against its stated wishes — not recommended. If ConcertHub needs this data, the
right path is asking Expresso Beans for permission/an API, or using a licensed data source.

## URL patterns

| Purpose | Pattern | Status to curl |
|---|---|---|
| Homepage | `https://expressobeans.com/` (www 301s to apex) | 200 (both times tried) |
| Site search | `GET /public/search.php?text=<query>&class=<classId>` | **403 CF challenge** |
| Newest auctions | `/public/search.php?available=ebay` | not tried (same endpoint) |
| Newest trades | `/public/search.php?available=member` | not tried (same endpoint) |
| Item detail (canonical, used everywhere in nav) | `/art/<itemId>/<slug>` e.g. `/art/344263/foo-fighters-inglewood-26-emek` | **403 CF challenge** |
| Item detail (legacy) | `/public/detail.php/<itemId>` e.g. `/public/detail.php/331691` | **403 CF challenge** |
| Thumbnails | `/visual/IS.php?id=<imageId>&t=md` (imageId ≠ itemId) | not tried standalone |
| Image viewer | `/visual/index.php/<x>/<imageId>` | not tried |
| Artist pages | `https://expressobeans.com/wiki/index.php/Artist:<Name>` (MediaWiki; e.g. `Artist:EMEK`, `Artist:Taylor,_Ken`) | not tried |
| Trade/sell / ISO / collection | `/trader_wt.php?print=<itemId>`, `/trader_iso.php?print=<itemId>`, `/trader_collection.php?print=<itemId>` | not tried (member features) |
| Browse lists | `/public/hottoday.php`, `/public/newrelease.php`, `/public/lastadded.php`, `/public/nominated.php`, `/public/aoy.php`, `/public/registered.php`, `/public/winners.php`, `/public/parade.php` | not tried |

Search is a plain **GET** form — no POST, no CSRF token in the form itself. Parameters:
`text` (free text) and `class` (integer class id; `0` = Any Class — full list in the form
snippet below). The exact URL that *would* work in a browser:
`https://expressobeans.com/public/search.php?text=Pearl+Jam&class=0` — but to curl it
returned only the Cloudflare challenge page (snippet in the bot-detection section).

## Verbatim HTML: homepage search form

```html
<form method="get" action="/public/search.php"> <p class="top-prompt">Search</p> <p> <input type="text" style="width:50%" name="text" value=""/> <select name="class" title="Select a class!"> <option value="0">Any Class</option> <option value="1">Poster</option> <option value="21">Art Print</option> <option value="23">Cinema</option> <option value="2">Handbill</option> <option value="3">Original Art</option> <option value="14">Backstage Pass</option> <option value="15">Blotter</option> <option value="11">Book</option> <option value="19">Comic</option> <option value="8">Button</option> <option value="13">Cel</option> <option value="22">Magazine</option> <option value="5">Photo</option> <option value="10">Postcard</option> <option value="20">Production Materials</option> <option value="12">Record/CD Art</option> <option value="4">Sculpture</option> <option value="16">Skate Deck</option> <option value="7">Sticker</option> <option value="18">T-Shirt</option> <option value="6">Ticket</option> <option value="9">Toy</option> <option value="25">Magnet</option> <option value="17">Other Apparel</option> <option value="255">Other</option> <option value="24">Set</option> </select> <input type="submit" value="Search"/> </p> </form>
```

## Verbatim HTML: item rows (from homepage "Hot Today" portlet)

Search results could not be fetched (challenge), but the homepage's portlets render item
rows with the same `itemOutside` structure, captured verbatim below. Each row: a thumbnail
(`/visual/IS.php?id=<imageId>&t=md`), an options overlay whose "View item" anchor carries
the canonical detail URL `/art/<itemId>/<slug>`, then an `itemInfo` block with title,
year, and artist (artist link goes to the wiki).

```html
<div class="itemOutside"><div class="itemImage"><a href="javascript://" onclick="toggleItemInfo(1)"><img src="/visual/IS.php?id=431464&amp;t=md" alt="Foo Fighters Inglewood 26 EMEK"/></a></div><div id="itemO1" class="itemOptions"><dl><dt><a href="/art/344263/foo-fighters-inglewood-26-emek">View item</a></dt><dt><a href="/trader_wt.php?print=344263">Trade or sell</a></dt><dt><a href="/trader_iso.php?print=344263">Add to ISO</a></dt><dt><a href="/trader_collection.php?print=344263">Add to collection</a></dt></dl></div><div id="itemI1" class="itemInfo"><div class="itemTitle"><b><a href="/art/344263/foo-fighters-inglewood-26-emek" title="Viewed 19 times today">Foo Fighters Inglewood 26 EMEK</a></b></div><div class="itemArtist">2026&nbsp;<a class="itemInfo" href="https://expressobeans.com/wiki/index.php/Artist:EMEK">EMEK</a></div></div></div>
```

```html
<div class="itemOutside"><div class="itemImage"><a href="javascript://" onclick="toggleItemInfo(2)"><img src="/visual/IS.php?id=431402&amp;t=md" alt="Once Upon a Time in America 26 Durieux"/></a></div><div id="itemO2" class="itemOptions"><dl><dt><a href="/art/344224/once-upon-a-time-in-america-26-durieux">View item</a></dt><dt><a href="/trader_wt.php?print=344224">Trade or sell</a></dt><dt><a href="/trader_iso.php?print=344224">Add to ISO</a></dt><dt><a href="/trader_collection.php?print=344224">Add to collection</a></dt></dl></div><div id="itemI2" class="itemInfo"><div class="itemTitle"><b><a href="/art/344224/once-upon-a-time-in-america-26-durieux" title="Viewed 16 times today">Once Upon a Time in America 26 Durieux</a></b></div><div class="itemArtist">2026&nbsp;<a class="itemInfo" href="https://expressobeans.com/wiki/index.php/Artist:Durieux,_Laurent">Durieux, Laurent</a></div></div></div>
```

```html
<div class="itemOutside"><div class="itemImage"><a href="javascript://" onclick="toggleItemInfo(3)"><img src="/visual/IS.php?id=431460&amp;t=md" alt="The Possibles 26 Maggiori"/></a></div><div id="itemO3" class="itemOptions"><dl><dt><a href="/art/344257/the-possibles-26-maggiori">View item</a></dt><dt><a href="/trader_wt.php?print=344257">Trade or sell</a></dt><dt><a href="/trader_iso.php?print=344257">Add to ISO</a></dt><dt><a href="/trader_collection.php?print=344257">Add to collection</a></dt></dl></div><div id="itemI3" class="itemInfo"><div class="itemTitle"><b><a href="/art/344257/the-possibles-26-maggiori" title="Viewed 11 times today">The Possibles 26 Maggiori</a></b></div><div class="itemArtist">2026&nbsp;Maggiori, Mark</div></div></div>
```

## Detail pages: NOT CAPTURED

Both `https://www.expressobeans.com/public/detail.php/331691` (www 301s to
`https://expressobeans.com/public/detail.php/331691`, then 403) and
`https://expressobeans.com/art/344263/foo-fighters-inglewood-26-emek` (with homepage
cookies and a Referer) returned the Cloudflare challenge page instead of content. So
**no verbatim markup exists for edition size, print dimensions, technique, artist credit,
or any price/value/sales-history labels, and the detail-page og:image tag is unverified.**
The homepage og:image is just the site logo:

```html
<meta property="og:image" content="https://expressobeans.com/eb-logo_180x.png"/>
```

The homepage meta description does confirm the site positions itself as a "price guide
from real sales", so price statistics presumably exist on detail pages — behind the
challenge (and most likely some of it behind member login).

## Bot detection / access-control behavior

1. **Cloudflare managed challenge (`cType: 'managed'`) on interior pages.** Response is
   HTTP 403 with a "Just a moment…" page requiring JS + cookies. Observed on
   `/public/search.php`, `/public/detail.php/<id>`, and `/art/<id>/<slug>`. Representative
   start of the challenge body:

   ```html
   <!DOCTYPE html><html lang="en-US"><head><title>Just a moment...</title><meta http-equiv="Content-Type" content="text/html; charset=UTF-8">...<noscript><div class="h2"><span id="challenge-error-text">Enable JavaScript and cookies to continue</span></div></noscript>...window._cf_chl_opt = {...cType: 'managed',...cZone: 'expressobeans.com',...}
   ```

2. **Homepage and robots.txt are not challenged** (200 on both homepage fetches, minutes
   apart, same IP/UA), so the block looks path-based rather than purely reputation-based.
   Homepage cookies did not help on interior pages.

3. **Hidden honeypot link** in the homepage body (`/cdn-cgi/content?id=…`, styled
   `display:none`, `rel="nofollow"`) — a Cloudflare bot-detection trap; a crawler that
   follows it flags itself.

4. **robots.txt explicitly opts out of AI use.** The global rule is
   `Content-Signal: search=yes,ai-train=no,use=reference` with `Allow: /`, followed by a
   long per-agent blocklist that includes:

   ```
   User-agent: ClaudeBot
   Disallow: /

   User-agent: anthropic-ai
   Disallow: /

   User-agent: Claude-Web
   Disallow: /
   ```

   (also GPTBot, CCBot, Google-Extended, Bytespider, meta-externalagent, etc.)

5. No CAPTCHA images, no rate-limit (429) responses were observed in these 6 requests;
   the managed challenge fires on the first interior-page request.

## Conclusion for ConcertHub

- Search **is** GET-able in form (`/public/search.php?text=…&class=…`) but **not fetchable
  by a plain HTTP client** — Cloudflare's managed challenge blocks it.
- **No price labels could be observed** ("Value", "Avg Price", "Last Sale", etc. are all
  unconfirmed) because detail pages are unreachable without executing the challenge.
- Given the robots.txt content signals and explicit Claude/AI-crawler disallows, scraping
  this site's interior pages would require circumventing bot protection the operator has
  deliberately put up. Recommend not building a scraper against it; contact the site for
  API/permission or use a different data source.
