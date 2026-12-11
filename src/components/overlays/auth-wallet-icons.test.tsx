import { inflateSync } from "node:zlib";
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import {
  AUTH_WALLET_IDS,
  AUTH_WALLET_ICONS,
  AUTH_WALLET_LABELS,
  PhantomWalletIcon,
  RainbowWalletIcon,
} from "./auth-wallet-icons";

/**
 * Sum the `translate(x y)` transforms between an element and the root <svg>,
 * exclusive of the root. SVG evaluates a `clip-path` in the coordinate space of
 * the element carrying it, so the clip's real position is its own coordinates
 * plus this offset, the same way a path's is.
 */
function translateOffset(el: Element): { x: number; y: number } {
  const offset = { x: 0, y: 0 };
  for (let node: Element | null = el; node && node.tagName !== "svg"; node = node.parentElement) {
    const match = /translate\(\s*(-?[\d.]+)[\s,]+(-?[\d.]+)\s*\)/.exec(node.getAttribute("transform") ?? "");
    if (match) {
      offset.x += Number(match[1]);
      offset.y += Number(match[2]);
    }
  }
  return offset;
}

/**
 * How much of its own canvas a PNG mark covers, as fractions of the canvas:
 * the box of the pixels that are at least half opaque. It reads the 8-bit
 * palette and RGBA PNGs these marks are, and nothing else.
 */
function markBounds(dataUri: string): { left: number; right: number; top: number; bottom: number } {
  const png = Buffer.from(dataUri.slice(dataUri.indexOf(",") + 1), "base64");
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const rgba = png[25] === 6;
  let transparency: Buffer = Buffer.alloc(0);
  const data: Buffer[] = [];
  for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at)) {
    const type = png.toString("latin1", at + 4, at + 8);
    const chunk = png.subarray(at + 8, at + 8 + png.readUInt32BE(at));
    if (type === "tRNS") transparency = chunk;
    if (type === "IDAT") data.push(chunk);
  }
  // Undo the row filters: each byte is stored as its difference from its
  // left, upper and upper-left neighbours, by the filter its row names.
  const step = rgba ? 4 : 1;
  const stride = width * step;
  const packed = inflateSync(Buffer.concat(data));
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const filter = packed[y * (stride + 1)];
    for (let x = 0; x < stride; x += 1) {
      const a = x >= step ? pixels[y * stride + x - step] : 0;
      const b = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      const c = x >= step && y > 0 ? pixels[(y - 1) * stride + x - step] : 0;
      const [da, db, dc] = [Math.abs(b - c), Math.abs(a - c), Math.abs(a + b - 2 * c)];
      const paeth = da <= db && da <= dc ? a : db <= dc ? b : c;
      pixels[y * stride + x] = (packed[y * (stride + 1) + 1 + x] + [0, a, b, (a + b) >> 1, paeth][filter]) & 255;
    }
  }
  const alpha = (x: number, y: number) =>
    rgba ? pixels[(y * width + x) * 4 + 3] : (transparency[pixels[y * width + x]] ?? 255);
  const cols = Array.from({ length: width }, (_, x) => x);
  const rows = Array.from({ length: height }, (_, y) => y);
  const solidCols = cols.filter((x) => rows.some((y) => alpha(x, y) >= 128));
  const solidRows = rows.filter((y) => cols.some((x) => alpha(x, y) >= 128));
  return {
    left: solidCols[0] / width,
    right: (solidCols[solidCols.length - 1] + 1) / width,
    top: solidRows[0] / height,
    bottom: (solidRows[solidRows.length - 1] + 1) / height,
  };
}

describe("auth wallet ids", () => {
  it("lists the four wallets the frames draw, in frame order", () => {
    expect(AUTH_WALLET_IDS).toEqual(["io.metamask", "app.phantom", "me.rainbow", "walletConnect"]);
  });

  it("has a label and an icon for every id", () => {
    for (const id of AUTH_WALLET_IDS) {
      expect(AUTH_WALLET_LABELS[id]).toBeTruthy();
      const Icon = AUTH_WALLET_ICONS[id];
      const { container } = render(<Icon />);
      expect(container.firstElementChild).toHaveAttribute("aria-hidden", "true");
    }
  });

  it("centres the Phantom clip circle on the 20px square it clips (report 956fb9ad)", () => {
    const { container } = render(<PhantomWalletIcon />);

    const clipped = container.querySelector("[clip-path]");
    expect(clipped).not.toBeNull();
    const clipId = /url\(#(.+)\)/.exec(clipped!.getAttribute("clip-path")!)![1];
    const circle = container.querySelector(`clipPath[id="${clipId}"] circle`);
    expect(circle).not.toBeNull();

    const square = container.querySelector('path[d="M20 0H0V20H20V0Z"]');
    expect(square).not.toBeNull();

    // Both centres in the root box. The circle inherits the offset of the
    // element that references it; the square inherits its own ancestors'.
    const clipOffset = translateOffset(clipped!);
    const circleCentre = {
      x: clipOffset.x + Number(circle!.getAttribute("cx")),
      y: clipOffset.y + Number(circle!.getAttribute("cy")),
    };
    const squareOffset = translateOffset(square!);
    const squareCentre = { x: squareOffset.x + 10, y: squareOffset.y + 10 };

    expect(circleCentre).toEqual(squareCentre);
    expect(squareCentre).toEqual({ x: 12, y: 12 });
    // r=10 on a 20px square: the disc is the square's inscribed circle, so no
    // edge of it is cut by the square and none of the square shows outside it.
    expect(Number(circle!.getAttribute("r"))).toBe(10);
  });

  // jsdom lays nothing out, so this reads what decides the drawn shape instead:
  // an <svg> is neither capped at its container's width nor stretched to its
  // box while it has a viewBox and the default preserveAspectRatio. An <img>
  // is both, which is how the two PNG marks once drew 14 x 24 in a 94 pill.
  it("lets no mark be drawn at another aspect ratio than its own (report 24b031c0)", () => {
    for (const id of AUTH_WALLET_IDS) {
      const Icon = AUTH_WALLET_ICONS[id];
      const { container, unmount } = render(<Icon className="h-6 w-6 shrink-0" />);
      const mark = container.firstElementChild!;
      const classes = (mark.getAttribute("class") ?? "").split(/\s+/);

      // The caller's box survives whatever the mark adds to it.
      expect(classes, id).toEqual(expect.arrayContaining(["h-6", "w-6", "shrink-0"]));

      expect(mark.tagName, id).toBe("svg");
      expect(mark.getAttribute("viewBox"), id).toBe("0 0 24 24");
      expect(mark.hasAttribute("preserveAspectRatio"), id).toBe(false);
      expect(container.querySelector("img"), id).toBeNull();
      unmount();
    }
  });

  /**
   * The 1440 wallet row 10734:74708, read 2026-12-11. Each raster mark is its
   * `icon` layer inside the 24 logos/others box, not that layer drawn across
   * the whole box: MetaMask is 18.82 x 18 with its centre 0.31 left of the
   * box's (2692:4529), WalletConnect 20 x 20 with its centre 0.22 left. The
   * component keeps those proportions at its other sizes: 12.547 x 12 in the
   * 16 box (2692:4543) and 56.46 x 54 in the 72 one (11229:192100).
   *
   * The oracle is those numbers against the PNG's own pixels: where the <image>
   * puts its canvas, and how much of that canvas the mark covers.
   */
  const FIGMA_ICON = {
    "io.metamask": { width: 18.82, height: 18, centreX: 12 - 0.31 },
    walletConnect: { width: 20, height: 20, centreX: 12 - 0.22 },
  } as const;
  // One pixel of a 48px PNG is 0.4 of the box, so half of that is the finest edge it can state.
  const HALF_A_PIXEL = 0.2;

  it.each(Object.keys(FIGMA_ICON) as (keyof typeof FIGMA_ICON)[])(
    "draws the %s icon layer at its own size and place in the 24 box",
    (id) => {
      const Icon = AUTH_WALLET_ICONS[id];
      const { container } = render(<Icon />);
      const images = container.querySelectorAll("svg > image");
      expect(images).toHaveLength(1);
      const image = images[0];
      const href = image.getAttribute("href")!;
      expect(href.startsWith("data:image/png;base64,")).toBe(true);

      const at = (name: string) => Number(image.getAttribute(name));
      const covered = markBounds(href);
      const left = at("x") + covered.left * at("width");
      const right = at("x") + covered.right * at("width");
      const top = at("y") + covered.top * at("height");
      const bottom = at("y") + covered.bottom * at("height");

      const figma = FIGMA_ICON[id];
      expect(Math.abs(right - left - figma.width), "width").toBeLessThan(HALF_A_PIXEL);
      expect(Math.abs(bottom - top - figma.height), "height").toBeLessThan(HALF_A_PIXEL);
      expect(Math.abs((left + right) / 2 - figma.centreX), "centre x").toBeLessThan(HALF_A_PIXEL);
      expect(Math.abs((top + bottom) / 2 - 12), "centre y").toBeLessThan(HALF_A_PIXEL);
      // The canvas is square, so the box it is drawn in is too: nothing stretches it.
      expect(at("width")).toBe(at("height"));
    },
  );

  it("stands the two raster marks no larger than the two vector ones beside them", () => {
    // Phantom and Rainbow are 20 discs in the 24 box. Across the whole box the
    // fox stood 24 wide and the WalletConnect disc 24, a fifth larger.
    for (const id of ["io.metamask", "walletConnect"] as const) {
      const Icon = AUTH_WALLET_ICONS[id];
      const { container, unmount } = render(<Icon />);
      const image = container.querySelector("svg > image")!;
      expect(Number(image.getAttribute("width")), id).toBeLessThanOrEqual(20);
      unmount();
    }
  });

  it("gives two Rainbow marks on one page distinct gradient ids", () => {
    const { container } = render(
      <>
        <RainbowWalletIcon />
        <RainbowWalletIcon />
      </>,
    );
    const ids = Array.from(container.querySelectorAll("[id]")).map((el) => el.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
