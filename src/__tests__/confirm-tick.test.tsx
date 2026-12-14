/**
 * One colour for the tick a copy or a refresh shows once it worked (reports
 * a56400fe and e8fbb54f): the copy tick was green in the wallet and white in
 * the AI chat, and the portfolio's refresh ticked green. RefreshButton's tick
 * now takes `confirm-tick`, the foreground ink, which is white on the dark
 * theme; CopyButton adds no colour and draws in the button's own ink.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { skaiSemanticColors } from "../lib/tailwind-preset";
import { CopyButton } from "../components/utility/copy-button";
import { REFRESH_SPIN_TURN_MS, RefreshButton } from "../components/utility/refresh-button";

const GREEN = /\b(?:text-(?:green-\d+|emerald-\d+|skai-green|alien-green(?:-bright)?|\[#(?:2DEDAD|17F9B4)\]))\b/i;

// The refresh case runs on fake timers. Should it fail part-way, they must not
// stay on for the cases after it, whose waitFor would then never be woken.
afterEach(() => {
  vi.useRealTimers();
});

describe("confirm-tick", () => {
  it("is the foreground ink, so it reads white on the dark theme and dark on the light one", () => {
    expect(skaiSemanticColors["confirm-tick"]).toBe("hsl(var(--foreground))");
  });

  it("is what RefreshButton's tick wears once a read worked", async () => {
    vi.useFakeTimers();
    render(<RefreshButton onRefresh={() => Promise.resolve()} />);
    const button = screen.getByRole("button", { name: "Refresh" });
    await act(async () => {
      fireEvent.click(button);
    });
    // The glyph finishes its turn before the tick shows (HQ-522).
    await act(async () => {
      vi.advanceTimersByTime(REFRESH_SPIN_TURN_MS);
    });
    vi.useRealTimers();
    const tick = button.querySelector("[data-icon='succeeded']") as Element;
    expect(tick).not.toBeNull();
    expect(tick.getAttribute("class")).toContain("text-confirm-tick");
    expect(tick.getAttribute("class")).not.toMatch(GREEN);
  });

  it("leaves CopyButton in the button's own ink once the text reached the clipboard, never green", async () => {
    Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
    render(<CopyButton value="0xabc" />);
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByRole("button")).toHaveAttribute("aria-label", "Copied!"));
    expect(screen.getByRole("button").className).not.toMatch(GREEN);
  });

  // The library's own copy and refresh controls. The landing cards under
  // components/landing follow skai.trade's boards and are left to them.
  // The walk reads every component file from disk in one go, which on a busy
  // disk has taken 44 s, so its limit is the last argument, not the 5 s default.
  it("is the only colour any copy or refresh tick in the library is given", () => {
    const root = join(__dirname, "..", "components");
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) {
          if (name !== "landing" && name !== "__tests__") walk(p);
        } else if (/\.tsx$/.test(name) && !/\.(test|stories)\.tsx$/.test(name)) files.push(p);
      }
    };
    walk(root);
    const offenders = files.flatMap((f) =>
      readFileSync(f, "utf8")
        .split("\n")
        .map((line, i) => ({ line, at: `${relative(root, f)}:${i + 1}` }))
        .filter(({ line }) => /\b(copied|isCopied|succeeded)\b/.test(line) && GREEN.test(line))
        .map(({ at }) => at),
    );
    expect(offenders).toEqual([]);
  }, 120_000);
});
