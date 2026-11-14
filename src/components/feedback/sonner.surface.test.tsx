/**
 * Every toast wears the frames' toast card, and an error the one red style
 * (reports 1a683c9c and 8805235b: "currently there is green, red and blue
 * notification pop-ups"; "normal alerts have the standard platform background
 * and errors have red").
 *
 * The one toast Figma draws is the sportsbook's placement card (file
 * 3sSzw1KewMtUbeLAv7uW0r, 4911:89072 at 588, 11130:119078 at 340, 11154:59514
 * at 343): #052D2D under a 1px Green Coal 100 stroke, radius 12, the 0/10/80
 * shadow at 25%, a white title over a body in white at 64%, set in Mulish.
 * The toaster used to paint a success Tailwind green-500, an info blue-500 and
 * a warning yellow-500.
 *
 * The rules are read the way the browser applies them: Tailwind compiles the
 * classes on the page through this preset, Sonner's own sheet is the one it
 * injects, and the winning declaration is picked by importance, specificity
 * and order, with Sonner's sheet last as it is in the app.
 *
 * The light theme is the app's (Casey, 2026-10-06: the whole app follows it,
 * Green Coal surfaces included, through the --coal-* properties; only the game
 * panel, share cards, trade replays and stream video stay dark). A toast is
 * none of those, so the stack has to be a coal-themed subtree.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { act, render, screen } from "@testing-library/react";
import postcss from "postcss";
import tailwindcss from "tailwindcss";
import skaiPreset from "../../lib/tailwind-preset";
import { SonnerToaster, toast } from "./sonner";

beforeAll(() => {
  if (!window.matchMedia) {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });
  }
  const sheet = document.createElement("style");
  sheet.setAttribute("data-app-theme", "");
  sheet.textContent = APP_LIGHT_COAL;
  document.head.appendChild(sheet);
});

afterEach(() => {
  act(() => {
    toast.dismiss();
  });
  document.documentElement.classList.remove("light");
});

/**
 * What the main app gives a coal-themed subtree in its light theme (its
 * src/index.css, `.light .coal-themed`, held to the theme tokens by the app's
 * coalThemedLightValues test). The wallet fill takes the raised surface and
 * the ink the theme's dark foreground.
 */
const APP_LIGHT_COAL = `.light .coal-themed {
  --coal-base: 255 255 255;
  --coal-raised: 243 244 246;
  --coal-fill: 224 224 224;
  --coal-line: 197 202 211;
  --coal-ink: 15 23 41;
  --coal-ink-muted: 88 94 106;
  --coal-wallet: 243 244 246;
}`;
const LIGHT = { fill: [243, 244, 246], line: [197, 202, 211], ink: [15, 23, 41] };
const WHITE = [255, 255, 255];

const BACKSLASH = String.fromCharCode(92);

interface Decl {
  selector: string;
  /** True for a Tailwind rule, whose selector jsdom cannot read as written. */
  utility: boolean;
  prop: string;
  value: string;
  important: boolean;
  order: number;
}

/** Shorthands Sonner writes, and the longhand each one sets. */
const LONGHAND: Record<string, string> = { background: "background-color", border: "border-color" };

async function cascade(): Promise<Decl[]> {
  const raw = [...document.querySelectorAll("[class]")].map((el) => el.getAttribute("class")).join(" ");
  const config = {
    presets: [skaiPreset],
    content: [{ raw, extension: "txt" }],
    corePlugins: { preflight: false },
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { css } = await postcss([tailwindcss(config as any)]).process("@tailwind utilities;", { from: undefined });
  const sonnerSheet = [...document.head.querySelectorAll("style")]
    .map((s) => s.textContent ?? "")
    .find((text) => text.includes("[data-sonner-toaster]"));
  expect(sonnerSheet, "Sonner's injected sheet").toBeTruthy();

  const out: Decl[] = [];
  const collect = (sheet: string, utility: boolean) =>
    postcss.parse(sheet).walkRules((rule) => {
      if (rule.parent?.type === "atrule" && (rule.parent as postcss.AtRule).name !== "layer") return;
      rule.walkDecls((decl) => {
        for (const selector of rule.selectors) {
          out.push({
            selector,
            utility,
            prop: LONGHAND[decl.prop] ?? decl.prop,
            value: decl.value,
            important: decl.important === true,
            order: out.length,
          });
        }
      });
    });
  collect(APP_LIGHT_COAL, false);
  collect(css, true);
  collect(sonnerSheet!, false);
  return out;
}

/**
 * A CSS escape: a backslash and up to six hex digits with the one space that
 * may end them (Tailwind writes a comma as `\2c `), or a backslash and the
 * character it stands for.
 */
const ESCAPE = new RegExp(`${BACKSLASH}${BACKSLASH}([0-9a-fA-F]{1,6}) ?|${BACKSLASH}${BACKSLASH}(.)`, "g");

const unescapeCss = (s: string) =>
  s.replace(ESCAPE, (_m, hex: string | undefined, ch: string | undefined) =>
    hex ? String.fromCodePoint(parseInt(hex, 16)) : (ch ?? ""),
  );

/** Escaped characters count as part of the name they sit in. */
function specificity(selector: string): number {
  const bare = selector.replace(ESCAPE, "_").replace(/::[a-z-]+/g, "");
  const classes = (bare.match(/\.[A-Za-z_-][\w-]*/g) ?? []).length;
  const attributes = (bare.match(/\[[^\]]*\]/g) ?? []).length;
  const pseudos = (bare.match(/:(?!:)[a-z-]+/g) ?? []).length;
  return classes + attributes + pseudos;
}

/**
 * Whether a resting-state rule reaches `el`. A Tailwind rule is taken apart:
 * its last compound is the utility, looked up on the element unescaped, and
 * what comes before it is the context the element must sit inside.
 */
function reaches(el: Element, decl: Decl): boolean {
  if (!decl.utility) return el.matches(decl.selector);
  const masked = decl.selector.replace(ESCAPE, (m) => "_".repeat(m.length));
  if (/:(hover|focus|active|focus-visible)\b/.test(masked)) return false;
  const cut = masked.lastIndexOf(" ");
  const utility = unescapeCss((cut < 0 ? decl.selector : decl.selector.slice(cut + 1)).slice(1));
  if (!el.classList.contains(utility)) return false;
  if (cut < 0) return true;
  // An arbitrary variant (`[&_.bar]:bg-current`) leaves its own escaped class
  // as the context, and jsdom reads the escaped `&` as a nesting selector.
  if (/^\.[\w-]+$/.test(masked.slice(0, cut)) && decl.selector.includes(BACKSLASH)) {
    const name = unescapeCss(decl.selector.slice(1, cut));
    for (let up = el.parentElement; up; up = up.parentElement) if (up.classList.contains(name)) return true;
    return false;
  }
  return el.matches(`${decl.selector.slice(0, cut)} *`);
}

/** Custom properties inherit too. */
const INHERITED = new Set(["color", "font-family"]);
const inherits = (prop: string) => INHERITED.has(prop) || prop.startsWith("--");

/** The value `prop` takes on `el`, by the cascade. */
function computed(el: Element | null, prop: string, rules: Decl[]): string | undefined {
  if (!el) return undefined;
  const winner = rules
    .filter((d) => d.prop === prop && reaches(el, d))
    .sort(
      (a, b) =>
        Number(b.important) - Number(a.important) ||
        specificity(b.selector) - specificity(a.selector) ||
        b.order - a.order,
    )[0];
  const current = winner?.value.toLowerCase() === "currentcolor";
  if (current && prop !== "color") return computed(el, "color", rules);
  if (!winner || winner.value === "inherit" || current) {
    return winner || inherits(prop) ? computed(el.parentElement, prop, rules) : undefined;
  }
  return winner.value;
}

/** `value` with each var() replaced by what that property holds on `el`. */
function resolve(el: Element, value: string, rules: Decl[]): string {
  return value.replace(/var\((--[\w-]+)(?:,\s*([^()]*))?\)/g, (_m, name: string, fallback: string | undefined) =>
    resolve(el, computed(el, name, rules) ?? fallback?.trim() ?? "", rules),
  );
}

/** The colour `prop` paints on `el`, its properties resolved. */
const paint = (el: Element | null, prop: string, rules: Decl[]) =>
  el ? resolve(el, computed(el, prop, rules) ?? "", rules) : "";

/** The red, green and blue of a resolved `rgb(...)` or hex colour. */
function channels(value: string): number[] {
  const rgb = /rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(value);
  if (rgb) return rgb.slice(1, 4).map(Number);
  const hex = /#([0-9a-f]{6}|[0-9a-f]{3})\b/i.exec(value)?.[1];
  if (!hex) return [];
  const full = hex.length === 3 ? [...hex].map((c) => c + c).join("") : hex;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
}

/**
 * Every value Tailwind's rules offer `el` for `prop`, winner or not. Between
 * two utilities of one specificity the emitted order decides, and that order
 * is Tailwind's, not the order the classes are written in: a kind's own fill
 * beside the card's can win in one build and lose in the next.
 */
function offered(el: Element, prop: string, rules: Decl[]): string[] {
  return [...new Set(rules.filter((d) => d.utility && d.prop === prop && reaches(el, d)).map((d) => d.value))];
}

const toastFor = (text: string) => {
  const li = screen.getByText(text).closest("[data-sonner-toast]");
  if (!li) throw new Error(`no toast ${text}`);
  return li;
};

const NORMAL = ["Plain", "Saved", "Note", "Careful", "Working"];

async function raiseEveryKind() {
  render(<SonnerToaster visibleToasts={10} expand closeButton />);
  act(() => {
    toast("Plain");
    toast.success("Saved");
    toast.info("Note", { description: "Note body" });
    toast.warning("Careful");
    toast.loading("Working");
    toast.error("Failed", { description: "Failed body" });
  });
  for (const text of [...NORMAL, "Failed"]) await screen.findByText(text);
  return cascade();
}

describe("toast surfaces (1a683c9c, 8805235b)", () => {
  it("puts every toast that is not an error on the frames' card, whatever its kind", async () => {
    const rules = await raiseEveryKind();
    for (const text of NORMAL) {
      const li = toastFor(text);
      expect(computed(li, "background-color", rules), text).toContain("--coal-wallet, 5 45 45");
      expect(computed(li, "border-color", rules), text).toContain("--coal-line, 18 63 60");
      expect(computed(li, "color", rules), text).toContain("--coal-ink, 255 255 255");
      expect(computed(li, "border-radius", rules), text).toBe("12px");
      expect(computed(li, "box-shadow", rules), text).toContain("var(--tw-shadow)");
      expect(computed(li, "--tw-shadow", rules), text).toBe("0px 10px 80px rgba(0,0,0,0.25)");
      expect(computed(li, "font-family", rules), text).toMatch(/^Mulish\b/);
      // No kind brings a fill or stroke of its own to race the card's.
      expect(offered(li, "background-color", rules), text).toHaveLength(1);
      expect(offered(li, "border-color", rules), text).toHaveLength(1);
      expect(offered(li, "color", rules), text).toHaveLength(1);
    }
  });

  it("writes a toast's body in white at 64%, as the card's grey runs", async () => {
    const rules = await raiseEveryKind();
    const body = screen.getByText("Note body");
    const ink = computed(body, "color", rules) ?? "";
    expect(ink).toContain("255 255 255");
    expect(ink).toContain("0.64");
  });

  /*
   * White on red, the error toast the reporters describe and asked to keep.
   * Its ink used to come from whichever of text-foreground and
   * text-destructive-foreground Tailwind happened to emit last; the body takes
   * the full white, since white at 64% on the red reads at under 2:1.
   */
  it("keeps an error in the one red style, written in white", async () => {
    const rules = await raiseEveryKind();
    const li = toastFor("Failed");
    expect(computed(li, "background-color", rules)).toContain("--destructive");
    expect(computed(li, "border-color", rules)).toContain("--destructive");
    expect(channels(paint(li, "color", rules))).toEqual(WHITE);
    const body = paint(screen.getByText("Failed body"), "color", rules);
    expect(channels(body)).toEqual(WHITE);
    expect(body).not.toContain("0.64");
  });

  it("puts every toast that is not an error on the light theme's card when the app is light", async () => {
    document.documentElement.classList.add("light");
    const rules = await raiseEveryKind();
    for (const text of NORMAL) {
      const li = toastFor(text);
      expect(channels(paint(li, "background-color", rules)), text).toEqual(LIGHT.fill);
      expect(channels(paint(li, "border-color", rules)), text).toEqual(LIGHT.line);
      expect(channels(paint(li, "color", rules)), text).toEqual(LIGHT.ink);
    }
    const body = paint(screen.getByText("Note body"), "color", rules);
    expect(channels(body)).toEqual(LIGHT.ink);
    expect(body).toContain("0.64");
  });

  /*
   * `text-white` reads --coal-ink, which the light theme turns dark, so the
   * red keeps its white only if the ink is a fixed one.
   */
  it("keeps an error white on red when the app is light", async () => {
    document.documentElement.classList.add("light");
    const rules = await raiseEveryKind();
    const li = toastFor("Failed");
    expect(computed(li, "background-color", rules)).toContain("--destructive");
    expect(channels(paint(li, "color", rules))).toEqual(WHITE);
    expect(channels(paint(screen.getByText("Failed body"), "color", rules))).toEqual(WHITE);
  });

  it.each([
    ["dark", [5, 45, 45], WHITE],
    ["light", LIGHT.fill, LIGHT.ink],
  ])("draws the close button on its own toast's surface, not Sonner's white disc (%s)", async (theme, fill, ink) => {
    if (theme === "light") document.documentElement.classList.add("light");
    const rules = await raiseEveryKind();
    const close = (text: string) => {
      const button = toastFor(text).querySelector("[data-close-button]");
      if (!button) throw new Error(`no close button on ${text}`);
      return button;
    };
    // Sonner draws no close button on a loading toast.
    for (const text of NORMAL.filter((t) => t !== "Working")) {
      expect(channels(paint(close(text), "background-color", rules)), text).toEqual(fill);
      expect(channels(paint(close(text), "color", rules)), text).toEqual(ink);
    }
    expect(computed(close("Failed"), "background-color", rules)).toContain("--destructive");
    expect(channels(paint(close("Failed"), "color", rules))).toEqual(WHITE);
  });

  /*
   * Sonner paints its spinner in its own grey (--gray11, 43.5%), about 2.9:1 on
   * the dark card. The sportsbook's "sent, not placed until it confirms" toast
   * is a loading toast, so the bars take the toast's own ink.
   */
  it.each([
    ["dark", WHITE],
    ["light", LIGHT.ink],
  ])("spins the loading bars in the toast's own ink (%s)", async (theme, ink) => {
    if (theme === "light") document.documentElement.classList.add("light");
    const rules = await raiseEveryKind();
    const bars = toastFor("Working").querySelectorAll(".sonner-loading-bar");
    expect(bars.length).toBeGreaterThan(0);
    for (const bar of bars) expect(channels(paint(bar, "background-color", rules))).toEqual(ink);
  });
});
