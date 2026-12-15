import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { formatCountdown, useCountdown } from "./use-countdown";

describe("useCountdown", () => {
  it("counts down to zero and stops", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useCountdown(3));
    expect(result.current).toMatchObject({ remaining: 3, active: true });

    for (let i = 0; i < 3; i += 1) act(() => vi.advanceTimersByTime(1000));
    expect(result.current).toMatchObject({ remaining: 0, active: false });

    act(() => vi.advanceTimersByTime(5000));
    expect(result.current.remaining).toBe(0);
  });

  it("restarts from a new server-provided cooldown", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useCountdown(0));
    act(() => result.current.start(45));
    expect(result.current.remaining).toBe(45);
    act(() => vi.advanceTimersByTime(1000));
    expect(result.current.remaining).toBe(44);
  });

  it("formats m:ss", () => {
    expect(formatCountdown(60)).toBe("1:00");
    expect(formatCountdown(75)).toBe("1:15");
    expect(formatCountdown(9)).toBe("0:09");
  });
});
