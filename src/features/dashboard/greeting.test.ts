import { describe, expect, it } from "vitest";
import { greetingFor } from "./dashboard";

describe("greetingFor", () => {
  it.each([
    [0, "Good Morning"],
    [11, "Good Morning"],
    [12, "Good Afternoon"],
    [16, "Good Afternoon"],
    [17, "Good Evening"],
    [23, "Good Evening"],
  ])("hour %i -> %s", (hour, expected) => {
    expect(greetingFor(hour)).toBe(expected);
  });
});
