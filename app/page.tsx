import Link from "next/link";
import {
  ArrowLeftRight,
  CalendarDays,
  Download,
  Image as ImageIcon,
  MapPin,
  Paintbrush,
  Plus,
  Search,
  Sparkles,
  UserPlus,
  Users,
} from "lucide-react";

import { seedDemoAction } from "@/app/seed-actions";
import {
  allShows,
  archiveCounts,
  getArchive,
  postersForShow,
} from "@/lib/archive";
import { getExploreData, type ExplorePoster } from "@/lib/explore";
import { getHomeData } from "@/lib/home";
import { artistPath, posterPath, showPath } from "@/lib/paths";
import { formatShortDate } from "@/lib/utils";
import { organizationJsonLd, websiteJsonLd } from "@/lib/seo";
import { Button } from "@/components/ui/button";
import { JsonLd } from "@/components/json-ld";
import { thumbUrl } from "@/lib/img";
import { siteToday } from "@/lib/dates";

/**
 * Public homepage — premium record-store editorial: a clear promise, a
 * universal search, three doors in, then rotating real-data sections
 * (each renders only when the archive can honestly back it).
 */

const BROWSE = [
  { label: "Posters", href: "/posters", icon: ImageIcon },
  { label: "Shows", href: "/shows", icon: CalendarDays },
  { label: "Performers", href: "/artists", icon: Users },
  { label: "Venues", href: "/venues", icon: MapPin },
  { label: "Poster Artists", href: "/poster-artists", icon: Paintbrush },
  { label: "Trading Post", href: "/trading", icon: ArrowLeftRight },
];

function SectionHeading({
  title,
  href,
  hrefLabel,
}: {
  title: string;
  href?: string;
  hrefLabel?: string;
}) {
  return (
    <div className="mb-4 flex items-baseline justify-between gap-4">
      <h2 className="font-serif text-2xl tracking-tight">{title}</h2>
      {href ? (
        <Link
          href={href}
          className="shrink-0 text-sm text-primary transition-colors hover:text-primary/80"
        >
          {hrefLabel ?? "See all"} →
        </Link>
      ) : null}
    </div>
  );
}

export default async function HomePage() {
  const archive = await getArchive();
  const counts = archiveCounts(archive);
  const [explore, home] = await Promise.all([getExploreData(), getHomeData()]);

  // Poster strip imagery: recently-added (real created_at order) when the
  // migration is live, else the shared archive wall, else the viewer's own.
  const recentBacked = home.recentPosters.length > 0;
  const wall: ExplorePoster[] = recentBacked
    ? home.recentPosters.map((p) => ({
        id: p.id,
        imageUrl: p.imageUrl,
        artistName: p.artistName,
        venueName: undefined,
        showDate: undefined,
        year: p.year,
        designer: p.designer,
        state: "own" as const,
      }))
    : explore && explore.featured.length > 0
      ? explore.featured
      : allShows(archive).flatMap((show) => {
          const poster = postersForShow(archive, show.id).find(
            (p) => p.imageUrl,
          );
          if (!poster) return [];
          const artist = archive.artists.find((a) => a.id === show.artistId);
          const venue = archive.venues.find((v) => v.id === show.venueId);
          return [
            {
              id: poster.id,
              imageUrl: poster.imageUrl as string,
              artistName: artist?.name,
              venueName: venue?.name,
              showDate: show.date,
              year: poster.year,
              designer: poster.designer,
              state: "own" as const,
            },
          ];
        });

  const signedIn = !archive.demo;
  const hasArchive = signedIn && archive.shows.length > 0;

  // Personal "on this day": shows YOU attended on today's date in past
  // years — the strongest reason to stop by between concerts.
  const { monthDay, year } = siteToday();
  const thisYear = String(year);
  const myOnThisDay = signedIn
    ? archive.shows
        .filter(
          (show) =>
            show.date.slice(5, 10) === monthDay &&
            show.date.slice(0, 4) !== thisYear,
        )
        .slice(0, 3)
        .map((show) => ({
          id: show.id,
          date: show.date,
          label:
            show.name ??
            archive.artists.find((a) => a.id === show.artistId)?.name ??
            "A show",
          posterImage: postersForShow(archive, show.id).find((p) => p.imageUrl)
            ?.imageUrl,
          yearsAgo: Number(thisYear) - Number(show.date.slice(0, 4)),
        }))
    : [];

  return (
    <div className="space-y-16 pb-8">
      <JsonLd data={[websiteJsonLd(), organizationJsonLd()]} />

      {/* ---- Hero: the promise + universal search ---- */}
      <section className="mx-auto max-w-3xl space-y-6 pt-10 text-center sm:pt-16">
        <h1 className="font-serif text-4xl leading-tight tracking-tight sm:text-6xl">
          Every show. Every poster. Every&nbsp;memory.
        </h1>
        <p className="mx-auto max-w-xl text-muted-foreground sm:text-lg">
          Discover concert posters, catalog your collection, and preserve
          your live music history.
        </p>

        <form
          action="/posters"
          method="get"
          role="search"
          className="mx-auto flex max-w-2xl gap-2 pt-2"
        >
          <div className="relative min-w-0 flex-1">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground"
            />
            <label htmlFor="home-search" className="sr-only">
              Search the archive
            </label>
            <input
              id="home-search"
              type="search"
              name="q"
              placeholder="Search performers, shows, venues, poster artists…"
              className="h-13 w-full rounded-lg border border-border bg-secondary pl-11 pr-4 text-base placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-14"
            />
          </div>
          <Button type="submit" size="lg" className="h-13 px-6 sm:h-14">
            Search
          </Button>
        </form>
        <p className="text-xs text-muted-foreground">
          Browse directly:{" "}
          {BROWSE.slice(0, 5).map((item, i) => (
            <span key={item.href}>
              {i > 0 ? " · " : ""}
              <Link href={item.href} className="hover:text-foreground">
                {item.label}
              </Link>
            </span>
          ))}
        </p>

        {/* Three doors in */}
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <Button size="lg" asChild>
            <Link href={signedIn ? "/add" : "/login?mode=signup"}>
              <Plus />
              Start Collecting
            </Link>
          </Button>
          <Button size="lg" variant="secondary" asChild>
            <Link href="/posters">
              <ImageIcon />
              Explore Posters
            </Link>
          </Button>
          <Button size="lg" variant="outline" asChild>
            <Link href="/import">
              <Download />
              Import Concert History
            </Link>
          </Button>
        </div>
      </section>

      {/* First-run: signed in with an empty archive — one clear next step */}
      {signedIn && !hasArchive ? (
        <section className="mx-auto max-w-3xl rounded-xl border border-primary/30 bg-primary/[0.06] px-6 py-6 text-center">
          <h2 className="text-lg font-semibold tracking-tight">
            Your archive is empty — let&apos;s fix that
          </h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            Add the first concert you remember. Search it, pick your night,
            and we&apos;ll attach the real setlist automatically.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Button asChild>
              <Link href="/add/show">
                <CalendarDays />
                Add your first show
              </Link>
            </Button>
            <Button variant="secondary" asChild>
              <Link href="/import">
                <Download />
                Import from setlist.fm
              </Link>
            </Button>
          </div>
        </section>
      ) : null}

      {/* ---- Poster strip ---- */}
      {wall.length > 0 ? (
        <section aria-label="Poster artwork from the archive">
          <SectionHeading
            title={recentBacked ? "Recently added posters" : "From the archive"}
            href="/posters"
            hrefLabel="Browse all posters"
          />
          <div className="-mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-3 scrollbar-none sm:-mx-5 sm:px-5 lg:-mx-6 lg:px-6">
            {wall.map((poster, index) => (
              <Link
                key={poster.id}
                href={posterPath(poster.id, poster)}
                className="group relative block h-56 shrink-0 snap-start overflow-hidden rounded-md border border-white/[0.06] sm:h-64 lg:h-72"
              >
                {/* First few are the homepage LCP — load them eagerly. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={thumbUrl(poster.imageUrl, 640)}
                  alt={`${poster.artistName ?? "Concert poster"} — art by ${poster.designer}`}
                  loading={index < 4 ? "eager" : "lazy"}
                  decoding="async"
                  fetchPriority={index < 2 ? "high" : "auto"}
                  className="h-full w-auto max-w-none transition-transform duration-500 group-hover:scale-[1.03]"
                />
                <div className="pointer-events-none absolute inset-0 flex flex-col justify-end bg-gradient-to-t from-black/90 via-black/25 to-transparent p-3 opacity-0 transition-opacity duration-300 group-hover:opacity-100 group-focus-visible:opacity-100">
                  {poster.artistName ? (
                    <p className="truncate text-sm font-medium text-white">
                      {poster.artistName}
                    </p>
                  ) : null}
                  <p className="truncate text-xs text-white/75">
                    {[
                      poster.venueName,
                      poster.showDate
                        ? formatShortDate(poster.showDate)
                        : String(poster.year),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  {poster.designer && poster.designer !== "Unknown" ? (
                    <p className="truncate text-xs text-white/60">
                      Art by {poster.designer}
                    </p>
                  ) : null}
                </div>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {/* ---- You were there (personal on-this-day) ---- */}
      {myOnThisDay.length > 0 ? (
        <section
          aria-label="Shows you attended on this day"
          className="rounded-xl border border-primary/30 bg-primary/[0.05] px-4 py-3"
        >
          <p className="text-sm">
            <span className="font-medium">You were there:</span>{" "}
            {myOnThisDay.map((entry, i) => (
              <span key={entry.id}>
                {i > 0 ? " · " : ""}
                <Link
                  href={`/shows/${entry.id}`}
                  className="text-primary hover:underline"
                >
                  {entry.label}
                </Link>{" "}
                <span className="text-muted-foreground">
                  {entry.yearsAgo} year{entry.yearsAgo === 1 ? "" : "s"} ago
                  today
                </span>
              </span>
            ))}{" "}
            —{" "}
            <Link href="/activity" className="text-primary hover:underline">
              relive it →
            </Link>
          </p>
        </section>
      ) : null}

      {/* ---- On this day ---- */}
      {home.onThisDay.length > 0 ? (
        <section aria-label="On this day in live music">
          <SectionHeading title="On this day" />
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {home.onThisDay.map((show) => (
              <Link
                key={show.id}
                href={showPath(show.id, {
                  name: show.label,
                  venueName: show.venueName,
                  date: show.date,
                })}
                className="rounded-lg border border-border bg-card px-4 py-3 transition-colors hover:border-white/20"
              >
                <p className="truncate text-sm font-medium">{show.label}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {show.venueName}
                  {show.venueCity ? ` · ${show.venueCity}` : ""}
                </p>
                <p className="mt-1 text-xs text-primary">
                  {formatShortDate(show.date)} — {show.yearsAgo} year
                  {show.yearsAgo === 1 ? "" : "s"} ago today
                </p>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {/* ---- Featured poster artist + featured collector ---- */}
      {home.featuredPosterArtist || home.featuredCollector ? (
        <section
          aria-label="Featured from the community"
          className="grid gap-4 lg:grid-cols-2"
        >
          {home.featuredPosterArtist ? (
            <div className="rounded-xl border border-border bg-card p-5">
              <p className="font-mono text-xs uppercase tracking-wide text-muted-foreground">
                Featured poster artist
              </p>
              <h2 className="mt-1 font-serif text-2xl">
                <Link
                  href={`/poster-artists/${home.featuredPosterArtist.slug}`}
                  className="hover:text-primary"
                >
                  {home.featuredPosterArtist.name}
                </Link>
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {home.featuredPosterArtist.posterCount} print
                {home.featuredPosterArtist.posterCount === 1 ? "" : "s"} in the
                archive
              </p>
              <div className="mt-3 flex gap-2">
                {home.featuredPosterArtist.thumbs.map((thumb) => (
                  <Link
                    key={thumb.id}
                    href={`/posters/${thumb.id}`}
                    aria-label={`View a poster by ${home.featuredPosterArtist?.name}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={thumbUrl(thumb.imageUrl, 220)}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="h-24 w-18 rounded-md border border-white/10 bg-black/40 object-contain transition-transform hover:scale-[1.03]"
                    />
                  </Link>
                ))}
              </div>
            </div>
          ) : null}
          {home.featuredCollector ? (
            <div className="rounded-xl border border-border bg-card p-5">
              <p className="font-mono text-xs uppercase tracking-wide text-muted-foreground">
                Featured collection
              </p>
              <h2 className="mt-1 font-serif text-2xl">
                <Link
                  href={`/u/${home.featuredCollector.id}`}
                  className="hover:text-primary"
                >
                  {home.featuredCollector.name}
                </Link>
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {home.featuredCollector.posterCount} print
                {home.featuredCollector.posterCount === 1 ? "" : "s"} cataloged
              </p>
              <div className="mt-3 flex gap-2">
                {home.featuredCollector.thumbs.map((thumb) => (
                  <Link
                    key={thumb.id}
                    href={`/posters/${thumb.id}`}
                    aria-label={`View a poster from ${home.featuredCollector?.name}'s collection`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={thumbUrl(thumb.imageUrl, 220)}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="h-24 w-18 rounded-md border border-white/10 bg-black/40 object-contain transition-transform hover:scale-[1.03]"
                    />
                  </Link>
                ))}
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* ---- Most wanted ---- */}
      {home.mostWanted.length > 0 ? (
        <section aria-label="Most wanted posters">
          <SectionHeading title="Most wanted" />
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {home.mostWanted.map((design) => (
              <Link
                key={design.id}
                href={`/designs/${design.id}`}
                className="group block"
              >
                {design.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={design.imageUrl}
                    alt={design.title}
                    loading="lazy"
                    decoding="async"
                    className="aspect-[3/4] w-full rounded-lg border border-white/10 bg-black/40 object-contain transition-transform group-hover:scale-[1.02]"
                  />
                ) : (
                  <div className="flex aspect-[3/4] items-center justify-center rounded-lg border border-border bg-secondary p-2 text-center font-mono text-[10px] uppercase text-muted-foreground">
                    {design.title}
                  </div>
                )}
                <p className="mt-1.5 truncate text-xs text-muted-foreground">
                  {design.wantCount} collector{design.wantCount === 1 ? " wants" : "s want"} this
                </p>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {/* ---- Most documented performers + recently documented shows ---- */}
      {home.popularPerformers.length > 0 || home.recentShows.length > 0 ? (
        <section
          aria-label="Performers and shows"
          className="grid gap-8 lg:grid-cols-2"
        >
          {home.popularPerformers.length > 0 ? (
            <div>
              <SectionHeading title="Most documented performers" href="/artists" />
              <div className="flex flex-wrap gap-2">
                {home.popularPerformers.map((performer) => (
                  <Link
                    key={performer.id}
                    href={artistPath(performer.id, performer.name)}
                    className="rounded-full border border-border bg-card px-3.5 py-2 text-sm transition-colors hover:border-white/25"
                  >
                    {performer.name}
                    <span className="ml-1.5 text-xs text-muted-foreground">
                      {performer.posterCount}
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          ) : null}
          {home.recentShows.length > 0 ? (
            <div>
              <SectionHeading title="Recently documented shows" href="/shows" />
              <ol className="space-y-1.5">
                {home.recentShows.map((show) => (
                  <li key={show.id}>
                    <Link
                      href={showPath(show.id, {
                        name: show.label,
                        venueName: show.venueName,
                        date: show.date,
                      })}
                      className="flex items-baseline justify-between gap-3 rounded-lg border border-border bg-card px-3 py-2 transition-colors hover:border-white/20"
                    >
                      <span className="min-w-0 truncate text-sm font-medium">
                        {show.label}
                        <span className="ml-2 font-normal text-muted-foreground">
                          {show.venueName}
                        </span>
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {formatShortDate(show.date)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ol>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* ---- Community contributions (real 7-day counts) ---- */}
      {home.contributions ? (
        <p className="text-center text-sm text-muted-foreground">
          This week the community added{" "}
          <span className="text-foreground">
            {home.contributions.posters} poster
            {home.contributions.posters === 1 ? "" : "s"}
          </span>{" "}
          and{" "}
          <span className="text-foreground">
            {home.contributions.shows} show
            {home.contributions.shows === 1 ? "" : "s"}
          </span>
          {home.contributions.contributors > 1
            ? ` across ${home.contributions.contributors} collectors`
            : ""}
          .
        </p>
      ) : null}

      {/* ---- Browse the archive ---- */}
      <section aria-label="Browse the archive">
        <SectionHeading title="Browse the archive" />
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {BROWSE.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="flex items-center gap-2.5 rounded-lg border border-border bg-card px-3 py-2.5 text-sm font-medium transition-colors hover:border-white/20 hover:bg-white/[0.03]"
            >
              <item.icon aria-hidden="true" className="h-4 w-4 shrink-0 text-primary" />
              <span className="truncate">{item.label}</span>
            </Link>
          ))}
        </div>
      </section>

      {/* ---- Build your archive ---- */}
      {hasArchive || !signedIn ? (
        <section
          id="build"
          className="rounded-xl border border-border bg-card px-6 py-10 text-center sm:px-10 sm:py-14"
        >
          {hasArchive ? (
            <>
              <h2 className="font-serif text-2xl tracking-tight sm:text-3xl">
                Your archive is growing.
              </h2>
              <p className="mx-auto mt-3 max-w-md text-muted-foreground">
                {counts.shows} show{counts.shows === 1 ? "" : "s"} ·{" "}
                {counts.posters} poster{counts.posters === 1 ? "" : "s"} ·{" "}
                {counts.tickets} ticket stub{counts.tickets === 1 ? "" : "s"} —
                keep the history coming.
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-2">
                <Button asChild>
                  <Link href="/my-shows">
                    <CalendarDays />
                    My Shows
                  </Link>
                </Button>
                <Button variant="secondary" asChild>
                  <Link href="/import">
                    <Download />
                    Import more from setlist.fm
                  </Link>
                </Button>
              </div>
            </>
          ) : (
            <>
              <h2 className="font-serif text-2xl tracking-tight sm:text-3xl">
                Your concert history is already out there.
              </h2>
              <p className="mx-auto mt-3 max-w-md text-muted-foreground">
                Import your setlist.fm history and start building your live
                music archive.
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-2">
                <Button asChild>
                  <Link href="/import">
                    <Download />
                    Import from setlist.fm
                  </Link>
                </Button>
                {signedIn ? (
                  <>
                    <Button variant="secondary" asChild>
                      <Link href="/add/show">
                        <CalendarDays />
                        Add a show by hand
                      </Link>
                    </Button>
                    <form action={seedDemoAction}>
                      <Button variant="outline" type="submit">
                        <Sparkles />
                        Copy the demo shows
                      </Button>
                    </form>
                  </>
                ) : (
                  <Button variant="secondary" asChild>
                    <Link href="/login?mode=signup">
                      <UserPlus />
                      Create an account
                    </Link>
                  </Button>
                )}
              </div>
            </>
          )}
        </section>
      ) : null}
    </div>
  );
}
