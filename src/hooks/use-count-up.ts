import { useState, useEffect, useRef } from "react";
import { useReducedMotion } from "framer-motion";

interface UseCountUpOptions {
  /** Animation duration in ms (default: 1000) */
  duration?: number;
  /** Decimal places (default: 0). Ignored when `format` is given. */
  decimals?: number;
  /** Easing function (default: easeOutExpo) */
  easing?: (t: number) => number;
  /** Start counting when true (default: true) */
  enabled?: boolean;
  /**
   * Count up from 0 when first shown (default: true). False shows the first
   * value as it is and counts only the changes after it, which is what a
   * live balance wants: it is already right when the page opens.
   */
  fromZero?: boolean;
  /** Turns the running number into the text shown. The last frame is always
   *  `format(target)`, so the figure ends on exactly what it was given. */
  format?: (value: number) => string;
}

export interface CountUpValue {
  /** The figure to show this frame. */
  text: string;
  /** True while it is moving towards a new value. */
  counting: boolean;
  /** Which way it is moving while it counts, for the price flash
   *  (Figma: Number & value animations); null once it has landed. */
  direction: "up" | "down" | null;
}

type Shown = { value: number; counting: boolean; direction: "up" | "down" | null };

/** Ease-out exponential — fast start, smooth deceleration */
function easeOutExpo(t: number): number {
  return t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
}

/**
 * useCountUpValue — animated number counting hook (Figma: Number & value animations)
 *
 * Counts from the figure on screen to the target. A target that moves again
 * mid-count carries on from where the figure is, not from where the last
 * count started. With reduced motion asked for, the figure changes at once.
 *
 * @example
 * ```tsx
 * const { text, counting } = useCountUpValue(points, { fromZero: false, format: formatCompact });
 * ```
 */
export function useCountUpValue(
  target: number,
  options: UseCountUpOptions = {},
): CountUpValue {
  const {
    duration = 1000,
    decimals = 0,
    easing = easeOutExpo,
    enabled = true,
    fromZero = true,
    format,
  } = options;
  const reduced = useReducedMotion() === true;

  const [shown, setShown] = useState<Shown>(() => ({
    value: fromZero && enabled && !reduced ? 0 : target,
    counting: false,
    direction: null,
  }));
  // The number on screen, for an effect that starts after the last one stopped.
  const shownRef = useRef(shown.value);
  const rafRef = useRef<number>();
  // Read through a ref: an easing written inline is a new function every
  // render, and every frame renders, so as a dependency it restarted the count
  // on each frame and the figure never moved.
  const easingRef = useRef(easing);
  easingRef.current = easing;

  useEffect(() => {
    const from = shownRef.current;
    if (!enabled || reduced || from === target || !Number.isFinite(from) || !Number.isFinite(target)) {
      shownRef.current = target;
      // Unchanged state keeps the same object, so a figure already showing its
      // value (every first render) does not render a second time.
      setShown((prev) =>
        Object.is(prev.value, target) && !prev.counting
          ? prev
          : { value: target, counting: false, direction: null },
      );
      return;
    }

    const direction = target > from ? "up" : "down";
    let startTime: number | null = null;
    const step = (timestamp: number) => {
      if (startTime === null) startTime = timestamp;
      const progress = Math.min((timestamp - startTime) / duration, 1);
      const value = progress < 1 ? from + (target - from) * easingRef.current(progress) : target;
      shownRef.current = value;
      setShown(
        progress < 1
          ? { value, counting: true, direction }
          : { value, counting: false, direction: null },
      );
      if (progress < 1) rafRef.current = requestAnimationFrame(step);
    };

    rafRef.current = requestAnimationFrame(step);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [target, duration, enabled, reduced]);

  return {
    text: format ? format(shown.value) : shown.value.toFixed(decimals),
    counting: shown.counting,
    direction: shown.direction,
  };
}

/**
 * useCountUp — the counting figure as text.
 *
 * Smoothly animates from 0 (or the figure on screen) to the target number.
 *
 * @example
 * ```tsx
 * const count = useCountUp(12345.67, { decimals: 2, duration: 1500 });
 * return <span>${count}</span>;
 * ```
 */
export function useCountUp(
  target: number,
  options: UseCountUpOptions = {},
): string {
  return useCountUpValue(target, options).text;
}
