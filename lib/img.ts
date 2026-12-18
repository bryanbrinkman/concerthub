/**
 * Image delivery sizing. Poster uploads land on Cloudinary, whose
 * delivery URLs take inline transformations — so grids request a
 * right-sized, auto-format (AVIF/WebP), auto-quality rendition instead
 * of the full upload. Non-Cloudinary URLs (external links, EB images)
 * pass through untouched. Detail/lightbox views keep the original.
 */

const CLOUDINARY_RE =
  /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.+)$/;

export function thumbUrl(
  url: string | null | undefined,
  width: number,
): string | undefined {
  if (!url) return undefined;
  const match = url.match(CLOUDINARY_RE);
  if (!match) return url;
  // Already carries a transformation segment (e.g. "w_600,…/") — leave it.
  if (/^[a-z]+_[^/]*[,/]/.test(match[2])) return url;
  return `${match[1]}f_auto,q_auto,c_limit,w_${width}/${match[2]}`;
}
