import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AuthModal } from "./auth-modal";
import { EmailVerificationModal } from "./email-verification-modal";

const CLOSE_PATH_START = "M14.3545 2.35352";
const BACK_PATH_START = "M11.0605 2.35352";

describe("sign-in overlays: Figma glyphs and progressive blur", () => {
  it("auth-modal draws two blur layers, 40 masked over 5, and the filled Close vector", () => {
    render(<AuthModal isOpen mode="login" onClose={() => {}} onEmailSubmit={() => {}} onGoogleLogin={() => {}} onAppleLogin={() => {}} />);
    const top = screen.getByTestId("auth-modal-blur-top");
    const foot = screen.getByTestId("auth-modal-blur-foot");
    expect(top.style.backdropFilter).toBe("blur(40px)");
    expect(foot.style.backdropFilter).toBe("blur(5px)");
    expect(top.style.maskImage).toContain("linear-gradient");
    // A scrim with its own backdrop filter would hide the two layers' blur from them in Chromium.
    expect(screen.getByTestId("auth-modal-backdrop").className).not.toMatch(/backdrop-blur-(?!none)/);
    expect(screen.getByTestId("auth-modal-backdrop").className).toContain("backdrop-blur-none");
    expect(screen.getByLabelText("Close").querySelector("path")?.getAttribute("d")).toContain(CLOSE_PATH_START);
  });

  it("email-verification-modal draws the same layers and filled Close and Back vectors", () => {
    render(
      <EmailVerificationModal isOpen email="a@b.co" onClose={() => {}} onBack={() => {}} onVerify={() => {}} onResendCode={() => {}} />,
    );
    expect(screen.getByTestId("email-verification-blur-top").style.backdropFilter).toBe("blur(40px)");
    expect(screen.getByTestId("email-verification-blur-foot").style.backdropFilter).toBe("blur(5px)");
    // The scrim holding the layers must not filter its backdrop itself, or the layers would blur only its flat fill.
    const scrim = screen.getByTestId("email-verification-blur-top").parentElement as HTMLElement;
    // Read the property: jsdom keeps backdrop-filter only as a property, never in the style attribute, so an attribute match could never fail.
    expect(scrim.style.backdropFilter ?? "").toBe("");
    expect(scrim.className).not.toMatch(/backdrop-blur/);
    expect(screen.getByLabelText("Close modal").querySelector("path")?.getAttribute("d")).toContain(CLOSE_PATH_START);
    expect(screen.getByLabelText("Back").querySelector("path")?.getAttribute("d")).toContain(BACK_PATH_START);
  });

  it("the scrim guard can fail: an inline backdrop filter reads back through the style property", () => {
    const probe = document.createElement("div");
    probe.style.backdropFilter = "blur(4px)";
    expect(probe.style.backdropFilter).not.toBe("");
  });
});
