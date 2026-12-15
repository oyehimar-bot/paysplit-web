/** Saves text as a file in the browser. The BOM makes Excel read ₦ and accented names correctly. */
export function downloadCsv(text: string, filename: string) {
  const url = URL.createObjectURL(new Blob(["\uFEFF", text.replace(/^\uFEFF/, "")], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  // Safari needs the URL for a moment after the click.
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
