/**
 * icons/action Type=Back and Type=Close, the two glyphs the sign-in modals'
 * controls rows draw (round 196): the 1440 Email verification modal
 * 10734:77915 holds Back at 10734:77918 and Close at 10734:77920.
 *
 * Two oracles, neither of them the constant under test:
 *  - OPENINGS: each path's opening move, typed here by hand from the
 *    component's SVG export;
 *  - the shape: Type=Back is Type=Forward turned to point left, and
 *    Type=Close is the same drawing mirrored either way, so each is checked
 *    against a drawing that is not its own.
 */

import { render } from "@testing-library/react";
import * as React from "react";
import { describe, expect, it } from "vitest";

import { FigmaActionForwardIcon, FigmaActionLeftChevronIcon } from "../figma-icons";
import * as icons from "../icons";

const OPENINGS = {
  FigmaActionBackIcon: "M7.35352 2.35352L2.20703 7.5H15",
  FigmaActionCloseIcon: "M14.3545 2.35352L8.70703 8",
} as const;

type GlyphName = keyof typeof OPENINGS;
type Point = [number, number];

function pathOf(Icon: React.FC<React.SVGProps<SVGSVGElement>>): SVGPathElement {
  const { container } = render(<Icon />);
  const paths = container.querySelectorAll("path");
  expect(paths).toHaveLength(1);
  return paths[0];
}

/** The corners of a path drawn with absolute M, L, H and V only, which is all these exports use. */
function corners(d: string): Point[] {
  const out: Point[] = [];
  let x = 0;
  let y = 0;
  for (const [, cmd, args] of d.matchAll(/([MLHVZ])([^MLHVZ]*)/g)) {
    const n = args.trim().split(/[\s,]+/).filter(Boolean).map(Number);
    if (cmd === "M" || cmd === "L") [x, y] = n;
    else if (cmd === "H") [x] = n;
    else if (cmd === "V") [y] = n;
    else continue;
    out.push([x, y]);
  }
  // A closed path names its first corner twice.
  const seen = new Set<string>();
  return out.filter(([px, py]) => {
    const key = `${px},${py}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const sorted = (points: Point[]): Point[] => [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);

/** Same corners, to the third decimal Figma prints. */
function expectSameCorners(actual: Point[], expected: Point[]) {
  expect(actual).toHaveLength(expected.length);
  const a = sorted(actual);
  const b = sorted(expected);
  a.forEach(([x, y], i) => {
    expect(Math.abs(x - b[i][0]), `corner ${i} x`).toBeLessThan(0.002);
    expect(Math.abs(y - b[i][1]), `corner ${i} y`).toBeLessThan(0.002);
  });
}

describe("icons/action Type=Back and Type=Close", () => {
  it.each(Object.keys(OPENINGS) as GlyphName[])("%s ships from @skai/ui/icons as one filled shape on the 16 box", (name) => {
    const Icon = (icons as Record<string, unknown>)[name] as React.FC<React.SVGProps<SVGSVGElement>> | undefined;
    expect(Icon, `${name} is not exported from the icons entry`).toBeTypeOf("function");
    const { container } = render(React.createElement(Icon!, { className: "h-4 w-4" }));
    const svg = container.querySelector("svg")!;
    expect(svg.getAttribute("viewBox")).toBe("0 0 16 16");
    expect(svg.getAttribute("aria-hidden")).toBe("true");
    expect(svg.getAttribute("class")).toBe("h-4 w-4");
    const paths = svg.querySelectorAll("path");
    expect(paths).toHaveLength(1);
    expect(paths[0].getAttribute("fill")).toBe("currentColor");
    // A filled export, not a stroked drawing of the same mark.
    expect(svg.querySelector("[stroke]")).toBeNull();
    expect(paths[0].getAttribute("d")!.startsWith(OPENINGS[name])).toBe(true);
  });

  it("Type=Back is Type=Forward pointing left: an arrow with its shaft, not the Left Chevron", () => {
    const back = corners(pathOf(icons.FigmaActionBackIcon).getAttribute("d")!);
    const forward = corners(pathOf(FigmaActionForwardIcon).getAttribute("d")!);
    expectSameCorners(
      back,
      forward.map(([x, y]) => [16 - x, y]),
    );
    // The shaft runs to x=15, where the chevron stops at 11.
    expect(Math.max(...back.map(([x]) => x))).toBe(15);
    const chevron = corners(pathOf(FigmaActionLeftChevronIcon).getAttribute("d")!);
    expect(Math.max(...chevron.map(([x]) => x))).toBeLessThan(12);
    expect(back.length).not.toBe(chevron.length);
  });

  it("Type=Close is the same X mirrored left to right and top to bottom", () => {
    const close = corners(pathOf(icons.FigmaActionCloseIcon).getAttribute("d")!);
    expect(close).toHaveLength(12);
    expectSameCorners(
      close,
      close.map(([x, y]) => [16 - x, y]),
    );
    expectSameCorners(
      close,
      close.map(([x, y]) => [x, 16 - y]),
    );
  });
});
