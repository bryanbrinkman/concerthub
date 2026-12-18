import Link from "next/link";

import type { Rewind } from "@/lib/rewind";
import { posterPath, showPath } from "@/lib/paths";
import { thumbUrl } from "@/lib/img";
import { formatShortDate } from "@/lib/utils";

/**
 * One collector's year in live music — same layout for the owner's
 * /rewind and the shared public page. Everything rendered here is
 * derived from real records and is already public-profile-safe.
 */
export function RewindView({
  rewind,
  name,
}: {
  rewind: Rewind;
  name: string;
}) {
  // Event-based counting, consistent with profile statistics: one per
  // night attended; "headliners" because Rewind attributes by the
  // event's primary act (full bills live on each show page).
  const stats: Array<[string, number]> = [
    ["concert events", rewind.shows.length],
    ["headliners seen", rewind.performerCount],
    ["venues", rewind.venueCount],
    ["cities", rewind.cityCount],
    ["posters collected", rewind.posters.length],
  ];

  return (
    <div className="space-y-8">
      {/* Hero */}
      <section className="rounded-2xl border border-primary/25 bg-primary/[0.06] px-6 py-8 text-center">
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground">
          Concert Collect Rewind
        </p>
        <h1 className="mt-2 font-serif text-5xl tracking-tight text-primary">
          {rewind.year}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {name}&apos;s year in live music
        </p>
        <div className="mx-auto mt-6 flex max-w-xl flex-wrap justify-center gap-x-8 gap-y-3">
          {stats
            .filter(([, value]) => value > 0)
            .map(([label, value]) => (
              <div key={label}>
                <p className="text-2xl font-semibold tabular-nums">{value}</p>
                <p className="text-xs text-muted-foreground">{label}</p>
              </div>
            ))}
        </div>
      </section>

      {/* The posters of the year */}
      {rewind.posters.length > 0 ? (
        <section>
          <h2 className="mb-3 text-base font-semibold">
            The prints of {rewind.year}
          </h2>
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {rewind.posters.slice(0, 12).map((poster) => (
              <Link
                key={poster.id}
                href={posterPath(poster.id, poster)}
                className="group block"
              >
                {poster.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={thumbUrl(poster.imageUrl, 420)}
                    alt={`${poster.artistName ?? poster.title} poster by ${poster.designer}`}
                    loading="lazy"
                    className="aspect-[3/4] w-full rounded-lg border border-white/10 bg-black/40 object-contain transition-transform group-hover:scale-[1.02]"
                  />
                ) : (
                  <div className="flex aspect-[3/4] items-center justify-center rounded-lg border border-border bg-secondary p-2 text-center font-mono text-[10px] uppercase text-muted-foreground">
                    {poster.title}
                  </div>
                )}
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {/* Most seen */}
      {rewind.topPerformers.length > 0 || rewind.topVenue ? (
        <section className="grid gap-3 sm:grid-cols-2">
          {rewind.topPerformers.length > 0 ? (
            <div className="rounded-xl border border-border bg-card p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Most seen
              </p>
              <ol className="mt-2 space-y-1 text-sm">
                {rewind.topPerformers.map((performer, index) => (
                  <li key={performer.name} className="flex justify-between gap-3">
                    <span className="min-w-0 truncate">
                      <span className="mr-2 text-muted-foreground">
                        {index + 1}.
                      </span>
                      {performer.name}
                    </span>
                    <span className="tabular-nums text-muted-foreground">
                      {performer.count}×
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          ) : null}
          {rewind.topVenue ? (
            <div className="rounded-xl border border-border bg-card p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Home room
              </p>
              <p className="mt-2 text-lg font-medium">{rewind.topVenue.name}</p>
              <p className="text-sm text-muted-foreground">
                {rewind.topVenue.city} · {rewind.topVenue.count} night
                {rewind.topVenue.count === 1 ? "" : "s"}
              </p>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* The nights */}
      {rewind.shows.length > 0 ? (
        <section>
          <h2 className="mb-3 text-base font-semibold">Every night out</h2>
          <ol className="grid gap-1.5 sm:grid-cols-2">
            {rewind.shows.map((show) => (
              <li key={show.id}>
                <Link
                  href={showPath(show.id, show)}
                  className="flex items-baseline justify-between gap-3 rounded-lg border border-border bg-card px-3 py-2 text-sm transition-colors hover:border-white/20"
                >
                  <span className="min-w-0 truncate">{show.label}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {formatShortDate(show.date)}
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </div>
  );
}
