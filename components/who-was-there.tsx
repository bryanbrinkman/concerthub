import Link from "next/link";
import { and, eq, ne } from "drizzle-orm";

import { getDb } from "@/lib/db";
import * as t from "@/lib/db/schema";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/**
 * "Who was there" — other collectors who attended this show AND opted
 * into attendee discovery (user_pref.show_attendance, default off).
 * Attendance stays a count-only aggregate for everyone else; without
 * consent, no name ever renders here.
 */
export async function WhoWasThere({
  showId,
  viewerId,
}: {
  showId: string;
  viewerId?: string | null;
}) {
  const db = getDb();
  if (!db) return null;

  let attendees: Array<{ id: string; name: string | null }> = [];
  try {
    const rows = await db
      .select({ id: t.users.id, name: t.users.name })
      .from(t.userShows)
      .innerJoin(t.users, eq(t.userShows.userId, t.users.id))
      .innerJoin(t.userPrefs, eq(t.userPrefs.userId, t.users.id))
      .where(
        and(
          eq(t.userShows.showId, showId),
          eq(t.userPrefs.showAttendance, true),
          viewerId ? ne(t.users.id, viewerId) : undefined,
        ),
      )
      .limit(12);
    attendees = rows;
  } catch {
    return null; // show_attendance not migrated yet (0023)
  }
  if (attendees.length === 0) return null;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle>Who was there</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-sm">
          {attendees.map((attendee, i) => (
            <span key={attendee.id}>
              {i > 0 ? " · " : ""}
              <Link
                href={`/u/${attendee.id}`}
                className="text-primary hover:underline"
              >
                {attendee.name ?? "A collector"}
              </Link>
            </span>
          ))}
        </p>
        <p className="mt-2 text-xs text-muted-foreground">
          Collectors who chose to be discoverable on shows they attended
          (profile settings). Everyone else stays a number in the count.
        </p>
      </CardContent>
    </Card>
  );
}
