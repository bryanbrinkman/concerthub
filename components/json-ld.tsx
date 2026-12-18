/**
 * Renders one or more Schema.org JSON-LD objects as a script tag in the
 * server-rendered HTML, so crawlers read structured data without running
 * any JavaScript.
 */
/** JSON.stringify leaves `<` intact, so a user-supplied title containing
 * `</script>` could otherwise break out of the tag. Escaping `<` as
 * \u003c is valid JSON and neutralizes it (what Next/React do for their
 * own serialized payloads). */
const safeJson = (value: unknown): string =>
  JSON.stringify(value).replace(/</g, "\\u003c");

export function JsonLd({
  data,
}: {
  data: Record<string, unknown> | Array<Record<string, unknown>>;
}) {
  const payload = Array.isArray(data) ? data : [data];
  return (
    <>
      {payload.map((item, index) => (
        <script
          key={index}
          type="application/ld+json"
          // Server-rendered; values include user-contributed record
          // fields, so they're escaped against script breakout above.
          dangerouslySetInnerHTML={{ __html: safeJson(item) }}
        />
      ))}
    </>
  );
}
