// In a real browser: the photo that is sent has no EXIF (GPS, device) and not the Customer's file name.
import { expect, settled, test } from "./fixtures";

/** A TIFF block with the camera make and a GPS latitude reference, as a phone writes it. */
function exifSegment(make: string) {
  const text = Buffer.from(`${make}\0`);
  const tiff = Buffer.alloc(38 + 18 + text.length);
  tiff.write("II*\0", 0, "latin1");
  tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(2, 8);
  const entry = (at: number, tag: number, type: number, count: number, value: number) => {
    tiff.writeUInt16LE(tag, at);
    tiff.writeUInt16LE(type, at + 2);
    tiff.writeUInt32LE(count, at + 4);
    tiff.writeUInt32LE(value, at + 8);
  };
  entry(10, 0x010f, 2, text.length, 56); // Make
  entry(22, 0x8825, 4, 1, 38); // GPS block
  tiff.writeUInt16LE(1, 38);
  entry(40, 1, 2, 2, "N".charCodeAt(0)); // GPSLatitudeRef
  text.copy(tiff, 56);
  const body = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]);
  const head = Buffer.from([0xff, 0xe1, 0, 0]);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([head, body]);
}

test("KYC photos lose their EXIF data and file name before upload", async ({ page, api }) => {
  await api.signIn();
  api.routes["GET /kyc/status"] = { status: "in_progress", currentStep: "identity", countryCode: "GH" };
  api.routes["POST /kyc/identity/international"] = { status: "in_progress" };
  await page.addInitScript(() => {
    const original = window.fetch;
    window.fetch = async (input, init) => {
      if (init?.body instanceof FormData) {
        const sent = [];
        for (const [field, value] of init.body) if (value instanceof File) sent.push({ field, name: value.name, type: value.type, bytes: [...new Uint8Array(await value.arrayBuffer())] });
        Object.assign(window, { sentPhotos: sent });
      }
      return original(input, init);
    };
  });
  await page.goto("/kyc");
  await settled(page);

  const plain = Buffer.from(await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 400;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "teal";
    context.fillRect(0, 0, 640, 400);
    return canvas.toDataURL("image/jpeg").split(",")[1];
  }), "base64");
  const photo = Buffer.concat([plain.subarray(0, 2), exifSegment("ExamplePhone"), plain.subarray(2)]);
  expect(photo.includes("ExamplePhone")).toBe(true);

  await page.getByRole("radio", { name: /Passport/ }).check();
  await page.locator("input[type=file]").first().setInputFiles({ name: "IMG_Lagos_home.jpg", mimeType: "image/jpeg", buffer: photo });
  await expect(page.getByRole("img", { name: /passport|photo/i }).first()).toBeVisible();
  await page.getByRole("button", { name: "Upload document" }).click();
  await expect(page.getByRole("heading", { name: "Take a quick selfie" })).toBeVisible();

  const sent = await page.evaluate(() => (window as unknown as { sentPhotos: { field: string; name: string; type: string; bytes: number[] }[] }).sentPhotos);
  expect(sent.map(({ field, name, type }) => ({ field, name, type }))).toEqual([{ field: "front", name: "front.jpg", type: "image/jpeg" }]);
  const bytes = Buffer.from(sent[0].bytes);
  expect([...bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
  expect(bytes.includes("Exif")).toBe(false);
  expect(bytes.includes("ExamplePhone")).toBe(false);
});
