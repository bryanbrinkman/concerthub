/**
 * CSRF guard for cookie-authenticated JSON API routes.
 *
 * Server actions get Next's built-in origin checks; these hand-rolled
 * POST routes don't. A cross-site HTML form can't send
 * `Content-Type: application/json` without triggering a CORS preflight
 * (which these routes never approve), so requiring the JSON content
 * type closes the classic text/plain form-post rider. Same-site
 * clients (our own fetch calls) all send it already.
 */
export function isJsonRequest(request: Request): boolean {
  return Boolean(
    request.headers
      .get("content-type")
      ?.toLowerCase()
      .includes("application/json"),
  );
}

/** 415 response for a request that failed the guard. */
export function badContentType(): Response {
  return Response.json(
    { error: "Expected application/json." },
    { status: 415 },
  );
}
