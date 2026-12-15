import { vi } from "vitest";

/** First bytes of a real JPEG / PNG, so the magic-byte check passes. */
export const JPEG_MAGIC = [0xff, 0xd8, 0xff, 0xe0];
export const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export const WEBP_MAGIC = [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50];

/** A File whose bytes start like a JPEG (or PNG), padded to `bytes`. */
export function imageFile(name: string, bytes = 1000, magic = JPEG_MAGIC, type = "image/jpeg") {
  const data = new Uint8Array(Math.max(bytes, magic.length));
  data.set(magic);
  return new File([data], name, { type });
}

/**
 * jsdom has no canvas or createImageBitmap. This fakes both so the always
 * re-encode path runs: every photo comes out as a small "re-encoded" JPEG.
 * Returns the encoded blobs so tests can check what was sent.
 */
export function stubImageEncoding() {
  const encoded: Blob[] = [];
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => ({ width: 2000, height: 1500, close: () => undefined })),
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () => ({ drawImage: () => undefined, fillRect: () => undefined }) as unknown as CanvasRenderingContext2D,
  );
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (callback: BlobCallback) {
    const blob = new Blob([new Uint8Array([...JPEG_MAGIC, 0, 0, 0, 0])], { type: "image/jpeg" });
    encoded.push(blob);
    callback(blob);
  });
  return { encoded };
}
