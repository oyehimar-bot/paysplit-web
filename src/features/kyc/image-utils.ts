/** OpenAPI: front/back/selfie are PNG/JPG, max 2MB each. */
export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
export const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png"] as const;
/** PUT /users/me/profile-image: PNG/JPG/WebP, max 5MB. */
export const MAX_PROFILE_IMAGE_BYTES = 5 * 1024 * 1024;
export const PROFILE_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
const MAX_SIDE = 1600;

export class ImageError extends Error {}

/** Rounds up, so a file just over a limit never reads as exactly the limit. */
export function formatBytes(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(Math.ceil((bytes / (1024 * 1024)) * 10) / 10).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function toBlob(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
}

function drawScaled(source: CanvasImageSource, width: number, height: number, scale: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new ImageError("Your browser can't process photos here. Upload a JPG or PNG under 2 MB instead.");
  // JPEG has no transparency: without this, see-through areas turn black.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/**
 * Re-encodes an image as JPEG until it fits: first lowers quality, then shrinks dimensions.
 * Starts at max 1600px on the long side, which is plenty for ID and liveness checks.
 */
export async function encodeJpegUnder(
  source: CanvasImageSource,
  width: number,
  height: number,
  maxBytes = MAX_UPLOAD_BYTES,
): Promise<Blob> {
  let scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  let quality = 0.9;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const blob = await toBlob(drawScaled(source, width, height, scale), quality);
    if (blob && blob.size <= maxBytes) return blob;
    if (quality > 0.6) quality -= 0.15;
    else scale *= 0.75;
  }
  throw new ImageError("We couldn't make this photo small enough. Try a different photo under 2 MB.");
}

/** Reads the first bytes: a renamed PDF or HEIC must not pass as a JPG because of its `type`. */
export async function sniffImageType(file: Blob): Promise<"image/jpeg" | "image/png" | "image/webp" | null> {
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  if ([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, i) => head[i] === byte)) return "image/png";
  const text = String.fromCharCode(...head);
  if (text.startsWith("RIFF") && text.slice(8, 12) === "WEBP") return "image/webp";
  return null;
}

/** Profile photo: JPG, PNG or WebP up to 5 MB, re-encoded to JPEG like every other photo. */
export async function prepareProfileImage(file: File): Promise<Blob> {
  if (file.size > MAX_PROFILE_IMAGE_BYTES) {
    throw new ImageError(`This photo is ${formatBytes(file.size)}. Choose one up to 5 MB.`);
  }
  const sniffed = await sniffImageType(file).catch(() => null);
  if (!sniffed) throw new ImageError("Use a JPG, PNG or WebP photo.");
  return reencode(file);
}

/**
 * Accepts a PNG/JPG File and always re-encodes it to JPEG ≤ 2MB on a canvas.
 * Re-encoding drops EXIF (GPS, device model) whatever the size.
 * Throws ImageError with Customer-facing copy.
 */
export async function prepareImageUpload(file: File): Promise<Blob> {
  const sniffed = await sniffImageType(file).catch(() => null);
  if (!sniffed || !(ACCEPTED_IMAGE_TYPES as readonly string[]).includes(sniffed)) {
    throw new ImageError("Use a JPG or PNG photo.");
  }
  return reencode(file);
}

async function reencode(file: File): Promise<Blob> {
  if (typeof createImageBitmap !== "function") {
    throw new ImageError(
      `This browser can't prepare photos${file.size > MAX_UPLOAD_BYTES ? ` (this one is ${formatBytes(file.size)})` : ""}. Try an up-to-date Chrome, Safari, Firefox or Edge.`,
    );
  }
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new ImageError("We couldn't read this photo. Try another one.");
  });
  try {
    return await encodeJpegUnder(bitmap, bitmap.width, bitmap.height);
  } finally {
    bitmap.close();
  }
}
