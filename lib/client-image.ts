/**
 * Browser-side image preparation for poster uploads (client components
 * only — uses canvas/createImageBitmap).
 *
 * prepareUpload: re-encodes the photo through a canvas, which BY
 * CONSTRUCTION drops every byte of metadata (EXIF, GPS, serial numbers)
 * and caps dimensions — privacy + upload-size control before the file
 * ever leaves the device. In the same pass it computes a 64-bit dHash
 * (difference hash) used server-side for duplicate detection: dHash
 * compares brightness gradients, so it tolerates lighting shifts and
 * recompression better than exact hashing (frames/crops still move it —
 * that's why dup detection also uses metadata matching).
 */

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const MAX_DIMENSION = 2800;

export interface PreparedUpload {
  file: File;
  /** 16 hex chars — 64-bit perceptual dHash of the artwork. */
  hash: string;
}

/** 9×8 grayscale → 64 horizontal-gradient bits → hex string. */
function dHashFromCanvasSource(
  source: ImageBitmap | HTMLCanvasElement,
): string {
  const canvas = document.createElement("canvas");
  canvas.width = 9;
  canvas.height = 8;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  ctx.drawImage(source, 0, 0, 9, 8);
  const { data } = ctx.getImageData(0, 0, 9, 8);
  const gray: number[] = [];
  for (let i = 0; i < data.length; i += 4) {
    gray.push(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
  }
  let hex = "";
  let nibble = 0;
  let bits = 0;
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const left = gray[row * 9 + col];
      const right = gray[row * 9 + col + 1];
      nibble = (nibble << 1) | (left > right ? 1 : 0);
      bits++;
      if (bits === 4) {
        hex += nibble.toString(16);
        nibble = 0;
        bits = 0;
      }
    }
  }
  return hex;
}

/**
 * Strip metadata + downscale + hash. Falls back to the original file
 * (hash empty) for formats the browser can't decode — the upload still
 * works, it just skips the privacy re-encode and dup hashing.
 */
export async function prepareUpload(file: File): Promise<PreparedUpload> {
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error("That image is over 20MB — export a smaller copy.");
  }
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(
      1,
      MAX_DIMENSION / Math.max(bitmap.width, bitmap.height),
    );
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no 2d context");
    ctx.drawImage(bitmap, 0, 0, width, height);
    const hash = dHashFromCanvasSource(bitmap);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.9),
    );
    if (!blob) throw new Error("re-encode failed");
    return {
      file: new File(
        [blob],
        `${file.name.replace(/\.[a-z0-9]+$/i, "") || "poster"}.jpg`,
        { type: "image/jpeg" },
      ),
      hash,
    };
  } catch {
    return { file, hash: "" };
  }
}
