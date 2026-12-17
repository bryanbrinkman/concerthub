/**
 * Shared schema-lag detection: Drizzle wraps Postgres errors
 * (DrizzleQueryError.cause), so walk the cause chain looking for
 * undefined-column (42703) or undefined-table (42P01) — the signals
 * that a deploy is ahead of the manually-run Neon migrations. Callers
 * retry with a legacy shape or degrade a feature, never crash.
 */
export function isUndefinedColumn(error: unknown): boolean {
  let e = error as
    | { code?: string; message?: string; cause?: unknown }
    | null
    | undefined;
  for (let depth = 0; e && depth < 5; depth++) {
    if (
      e.code === "42703" ||
      (typeof e.message === "string" &&
        /column .* does not exist/i.test(e.message))
    ) {
      return true;
    }
    e = e.cause as typeof e;
  }
  return false;
}
