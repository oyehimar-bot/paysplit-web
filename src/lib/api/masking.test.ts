import { describe, expect, it } from "vitest";
import { maskAccountNumber, maskAccountNumbersIn } from "./normalize";

describe("account numbers in text", () => {
  it.each([
    ["Transfer to 0123456789", "Transfer to •••• 6789"],
    ["To 0123 456 789.", "To •••• 6789."],
    ["0123-456-789 (GTB)", "•••• 6789 (GTB)"],
    ["0123456789 5000", "•••• 6789 5000"],
    ["5000 0123456789", "5000 •••• 6789"],
    ["2026-12-15 0123456789", "2026-12-15 •••• 6789"],
    ["NGN 5,000.00 to 0123456789", "NGN 5,000.00 to •••• 6789"],
    ["acct0123456789/Musa", "acct•••• 6789/Musa"],
    ["0123.456.789", "•••• 6789"],
    ["0123/456/789", "•••• 6789"],
    ["0123_456_789", "•••• 6789"],
    ["0123  456  789", "•••• 6789"],
    ["0123\u00a0456\u00a0789", "•••• 6789"],
    ["0123\u2013456\u2013789", "•••• 6789"],
    ["To 0123 (456) 789", "To •••• 6789"],
    // Grouped, but not 10 digits: nobody can say where it ends.
    ["0123 456 789 5000", "••••"],
    ["Card 5399 8312 3456 7890", "Card ••••"],
    // Already masked: only digits after the mask are the real last ones.
    ["To 012****789 Musa", "To •••• Musa"],
    ["0123****89", "••••"],
    ["0123****6789", "•••• 6789"],
    ["**** **** **** 6789", "•••• 6789"],
    ["012xxxx789", "••••"],
    ["•••• 6789", "•••• 6789"],
  ])("%s -> %s", (text, masked) => {
    expect(maskAccountNumbersIn(text)).toBe(masked);
    expect(maskAccountNumbersIn(masked)).toBe(masked); // doing it twice changes nothing
  });

  it.each([
    "Rent for 2026-12-15 10:30",
    "Rent 12 2026-12-15",
    "From 2026-12-01 to 2026-12-31",
    "From 01/12/2026 - 31/12/2026",
    "Paid 15-12-2026 09 30",
    "Statement 20261215093000",
    "20261215 093000",
    "NGN 1234567890",
    "₦1,234,567,890.00",
    "1234567890.50 sent",
    "12,500,000 of 60,000,000",
    "₦5,000 + ₦12,500.50",
    "May rent, flat 12",
    "Maxx Foxxx 12",
    "****",
  ])("leaves %s alone", (text) => expect(maskAccountNumbersIn(text)).toBe(text));

  it.each([["0123456789", "•••• 6789"], ["012****789", "••••"], ["0123****89", "••••"], ["******6789", "•••• 6789"], ["0123456789*", "••••"], ["789", "••••"], [null, "••••"]])(
    "the account number field %s shows %s", (raw, masked) => expect(maskAccountNumber(raw)).toBe(masked));
});
