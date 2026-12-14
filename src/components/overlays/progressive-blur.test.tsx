/**
 * The sign-in overlays' backdrop blur (round 196 Q4): Figma draws it
 * progressive, radius 40 at the top easing to radius 5 at the foot, and two
 * masked layers stand in for it, as the Earn Activity drawer's do.
 *
 * The oracle is Figma's two radii and the rule that turns one into CSS: a
 * Figma blur radius is twice the CSS value (its dev-mode output gives
 * backdrop-blur-[2.5px] for radius 5 on 13006:188667, [10px] for 20 on
 * 13006:187652 and [20px] for 40 on 13006:284164).
 *
 * jsdom draws nothing, so this pins the declarations. What they do to a page
 * was measured in Chromium over 16px stripes: the foot leaves the contrast a
 * plain blur(2.5px) leaves, the top none, and the two cross over in between.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AuthModal } from "./auth-modal";
import { EmailVerificationModal } from "./email-verification-modal";

const FIGMA_RADIUS = { top: 40, foot: 5 } as const;
const css = (figmaRadius: number) => `blur(${figmaRadius / 2}px)`;

// The same gradient reads back in two spellings: jsdom 27 keeps it as written, and jsdom 29 (the app's, which the
// cloud gate runs these tests under) drops the default "to bottom" and writes #000 as rgb(0, 0, 0).
function gradient(value: string): string {
  const s = value.replace(/\s+/g, "").replace(/rgb\(0,0,0\)/g, "#000");
  return s.startsWith("linear-gradient(to") ? s : s.replace("linear-gradient(", "linear-gradient(tobottom,");
}

function expectLayers(prefix: string) {
  const top = screen.getByTestId(`${prefix}-top`);
  const foot = screen.getByTestId(`${prefix}-foot`);
  // Read the property: jsdom keeps backdrop-filter only as a property, never in the style attribute.
  expect(top.style.backdropFilter).toBe(css(FIGMA_RADIUS.top));
  expect(foot.style.backdropFilter).toBe(css(FIGMA_RADIUS.foot));
  // The foot blurs the whole backdrop; only the top fades out down the screen.
  expect(foot.style.maskImage).toBe("");
  expect(gradient(top.style.maskImage)).toBe("linear-gradient(tobottom,#000,transparent)");
  for (const layer of [top, foot]) {
    expect(layer.getAttribute("aria-hidden")).toBe("true");
    // Under the panel, and out of the way of the scrim's click and drag guard.
    expect(layer.className.split(/\s+/)).toEqual(expect.arrayContaining(["pointer-events-none", "fixed", "inset-0", "-z-10"]));
  }
  // The foot is drawn first, so the top's blur lies over it.
  expect(foot.compareDocumentPosition(top) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  return top.parentElement as HTMLElement;
}

/** A scrim that filters its own backdrop is all its layers' filters can see: they would blur its flat fill. */
function expectUnfiltered(scrim: HTMLElement) {
  expect(scrim.style.backdropFilter ?? "").toBe("");
  expect(scrim.className.split(/\s+/).filter((c) => c.includes("backdrop-"))).toEqual([]);
}

describe("sign-in overlays: progressive backdrop blur", () => {
  it.each(["login", "signup"] as const)("auth-modal draws the two layers in an unfiltered scrim on %s", (mode) => {
    render(<AuthModal isOpen mode={mode} onClose={() => {}} onEmailSubmit={() => {}} onGoogleLogin={() => {}} onAppleLogin={() => {}} />);
    const scrim = expectLayers("auth-modal-blur");
    expect(scrim).toBe(screen.getByTestId("auth-modal-backdrop"));
    expectUnfiltered(scrim);
    // The fill the frames draw over the page stays: Green Coal 300 at 44%.
    expect(scrim.className.split(/\s+/)).toContain("bg-[rgba(0,22,21,0.44)]");
  });

  it("auth-modal keeps the scrim unfiltered when its caller moves the layer", () => {
    // The app steps the scrim under thirdweb's QR overlay during a handshake.
    render(
      <AuthModal isOpen mode="login" className="z-[9998]" onClose={() => {}} onEmailSubmit={() => {}} onWalletLogin={() => {}} busyWallet="walletConnect" />,
    );
    const scrim = expectLayers("auth-modal-blur");
    expectUnfiltered(scrim);
    expect(scrim.className.split(/\s+/)).toContain("z-[9998]");
  });

  it("email-verification-modal draws the same two layers in an unfiltered scrim", () => {
    render(
      <EmailVerificationModal isOpen email="a@b.co" onClose={() => {}} onBack={() => {}} onVerify={() => {}} onResendCode={() => {}} />,
    );
    const scrim = expectLayers("email-verification-blur");
    expectUnfiltered(scrim);
    expect(scrim.style.background).toBe("rgba(0, 22, 21, 0.44)");
  });

  it("the scrim guard can fail: an inline backdrop filter reads back through the style property", () => {
    const probe = document.createElement("div");
    probe.style.backdropFilter = "blur(4px)";
    expect(probe.style.backdropFilter).not.toBe("");
  });
});
