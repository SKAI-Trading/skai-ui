/**
 * useCountUp / useCountUpValue: a figure that counts from what it showed to
 * what it now holds, and always lands on the value it was given.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";

let reduced = false;
vi.mock("framer-motion", () => ({ useReducedMotion: () => reduced }));

import { useCountUp, useCountUpValue } from "./use-count-up";

const linear = (t: number) => t;
const whole = (n: number) => Math.round(n).toLocaleString("en-US");

beforeEach(() => {
  reduced = false;
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance", "Date"] });
});

afterEach(() => {
  vi.useRealTimers();
});

function frames(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

describe("useCountUpValue", () => {
  it("shows the first value as it is when asked not to count up from zero", () => {
    const { result } = renderHook(() =>
      useCountUpValue(800, { fromZero: false, format: whole }),
    );
    expect(result.current).toEqual({ text: "800", counting: false, direction: null });
    frames(2000);
    expect(result.current).toEqual({ text: "800", counting: false, direction: null });
  });

  it("counts from the old value to the new one and lands on it exactly", () => {
    const { result, rerender } = renderHook(
      ({ value }) => useCountUpValue(value, { fromZero: false, duration: 1000, easing: linear, format: whole }),
      { initialProps: { value: 800 } },
    );
    rerender({ value: 1_000 });
    frames(500);
    const midway = Number(result.current.text.replace(/,/g, ""));
    expect(midway).toBeGreaterThan(800);
    expect(midway).toBeLessThan(1_000);
    expect(result.current.counting).toBe(true);
    frames(600);
    expect(result.current).toEqual({ text: "1,000", counting: false, direction: null });
  });

  it("says which way the figure is moving while it counts, and nothing once it lands", () => {
    const { result, rerender } = renderHook(
      ({ value }) => useCountUpValue(value, { fromZero: false, duration: 400, easing: linear, format: whole }),
      { initialProps: { value: 50 } },
    );
    expect(result.current.direction).toBeNull();
    rerender({ value: 90 });
    frames(200);
    expect(result.current.direction).toBe("up");
    frames(300);
    expect(result.current).toEqual({ text: "90", counting: false, direction: null });
    rerender({ value: 10 });
    frames(200);
    expect(result.current.direction).toBe("down");
    frames(300);
    expect(result.current.direction).toBeNull();
  });

  it("counts down as well as up", () => {
    const { result, rerender } = renderHook(
      ({ value }) => useCountUpValue(value, { fromZero: false, duration: 400, easing: linear, format: whole }),
      { initialProps: { value: 50 } },
    );
    rerender({ value: 10 });
    frames(200);
    const midway = Number(result.current.text);
    expect(midway).toBeLessThan(50);
    expect(midway).toBeGreaterThan(10);
    frames(400);
    expect(result.current.text).toBe("10");
  });

  it("carries on from the figure on screen when the value moves again mid-count", () => {
    const { result, rerender } = renderHook(
      ({ value }) => useCountUpValue(value, { fromZero: false, duration: 1000, easing: linear, format: whole }),
      { initialProps: { value: 0 } },
    );
    rerender({ value: 1_000 });
    frames(500);
    const shown = Number(result.current.text.replace(/,/g, ""));
    rerender({ value: 2_000 });
    frames(16);
    expect(Number(result.current.text.replace(/,/g, ""))).toBeGreaterThanOrEqual(shown);
    frames(1100);
    expect(result.current.text).toBe("2,000");
  });

  it("jumps straight to the new value when the reader asks for reduced motion", () => {
    reduced = true;
    const { result, rerender } = renderHook(
      ({ value }) => useCountUpValue(value, { fromZero: false, duration: 1000, format: whole }),
      { initialProps: { value: 800 } },
    );
    rerender({ value: 1_000 });
    expect(result.current).toEqual({ text: "1,000", counting: false, direction: null });
  });

  it("still moves when the easing is written inline", () => {
    const { result, rerender } = renderHook(
      ({ value }) =>
        useCountUpValue(value, { fromZero: false, duration: 1000, easing: (t) => t, format: whole }),
      { initialProps: { value: 0 } },
    );
    rerender({ value: 1_000 });
    frames(500);
    expect(Number(result.current.text.replace(/,/g, ""))).toBeGreaterThan(0);
    frames(600);
    expect(result.current.text).toBe("1,000");
  });

  it("renders once when the figure has nowhere to go, and once again for a value it only shows", () => {
    let renders = 0;
    const { rerender } = renderHook(
      ({ value }) => {
        renders += 1;
        return useCountUpValue(value, { fromZero: false, format: whole });
      },
      { initialProps: { value: Number.NaN } },
    );
    expect(renders).toBe(1);
    rerender({ value: Number.NaN });
    expect(renders).toBe(2);
    // From an unknown figure the first number shows as it is: one render for the
    // new value, and one for the figure to take it.
    rerender({ value: 800 });
    expect(renders).toBe(4);
    rerender({ value: 800 });
    expect(renders).toBe(5);
  });

  it("formats with the latest format, so a change of format shows at once", () => {
    const { result, rerender } = renderHook(
      ({ format }) => useCountUpValue(1_234, { fromZero: false, format }),
      { initialProps: { format: whole } },
    );
    rerender({ format: (n: number) => `${(n / 1000).toFixed(1)}k` });
    expect(result.current.text).toBe("1.2k");
  });
});

describe("useCountUp", () => {
  it("still counts up from zero by default", () => {
    const { result } = renderHook(() => useCountUp(100, { duration: 400, easing: linear }));
    frames(200);
    const midway = Number(result.current);
    expect(midway).toBeGreaterThan(0);
    expect(midway).toBeLessThan(100);
    frames(400);
    expect(result.current).toBe("100");
  });
});
