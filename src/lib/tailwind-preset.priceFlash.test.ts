/**
 * The price flash (Figma: Number & value animations) is drawn in
 * styles/animations.css. An app that takes the Tailwind preset and not that
 * stylesheet (the trading app) reaches it as `animate-price-flash-green` and
 * `animate-price-flash-red`, so the preset has to carry the same keyframes.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { skaiAnimations, skaiKeyframes } from "./tailwind-preset";

const css = readFileSync(path.resolve(__dirname, "../styles/animations.css"), "utf8");

function cssKeyframes(name: string): Record<string, string> {
  const body = new RegExp(`@keyframes ${name} \\{([\\s\\S]*?)\\n\\}`).exec(css)?.[1] ?? "";
  const stops: Record<string, string> = {};
  for (const m of body.matchAll(/(\d+%)\s*\{\s*background-color:\s*([^;]+);\s*\}/g)) stops[m[1]] = m[2].trim();
  return stops;
}

describe("price flash in the Tailwind preset", () => {
  for (const name of ["price-flash-green", "price-flash-red"] as const) {
    it(`${name} carries the stylesheet's keyframes and timing`, () => {
      const fromCss = cssKeyframes(name);
      expect(Object.keys(fromCss)).toEqual(["0%", "100%"]);
      const preset = skaiKeyframes[name] as Record<string, { backgroundColor: string }>;
      expect(preset["0%"].backgroundColor).toBe(fromCss["0%"]);
      expect(preset["100%"].backgroundColor).toBe(fromCss["100%"]);
      const timing = new RegExp(`\\.${name} \\{\\s*animation: ${name} ([^;]+);`).exec(css)?.[1];
      expect(skaiAnimations[name]).toBe(`${name} ${timing}`);
    });
  }
});
