/**
 * The Temporary landing verification boards at 768: 2598:2383 (empty) and
 * 2598:3863 (with input), modals 2598:3052 and 2598:4532, read 2026-09-27.
 * The August 375 and 1440 boards (11229:188039, 11229:188072, 10734:78604)
 * set the same terms at their own sizes.
 *
 * jsdom lays nothing out, so this pins the classes that carry each term.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EmailVerificationModal } from "./email-verification-modal";

function renderModal() {
  return render(
    <EmailVerificationModal
      isOpen
      onClose={vi.fn()}
      onBack={vi.fn()}
      email="david@skai.trade"
      onVerify={vi.fn()}
      onResendCode={vi.fn()}
    />,
  );
}

const classesOf = (el: Element | null): string[] => {
  expect(el).not.toBeNull();
  return (el as HTMLElement).className.split(/\s+/);
};

const cellOf = (index: number) => screen.getByLabelText(`Digit ${index}`).parentElement;

describe("email verification modal, Temporary landing boards", () => {
  it("rounds the box 20 / 16 / 32", () => {
    renderModal();
    const box = classesOf(screen.getByRole("heading", { name: "Email verification" }).parentElement);
    expect(box).toEqual(expect.arrayContaining(["rounded-[20px]", "md:rounded-[16px]", "lg:rounded-[32px]"]));
    expect(box).not.toContain("md:rounded-[28px]");
    // 448 at 1440 is the theme's max-w-md (28rem).
    expect(box).toEqual(expect.arrayContaining(["max-w-[358px]", "md:max-w-md", "lg:max-w-md", "bg-green-coal-200"]));
  });

  it("sets the address Bold in the line's Gray 100, not white", () => {
    renderModal();
    const address = screen.getByText("david@skai.trade");
    expect(address.tagName).toBe("SPAN");
    expect(classesOf(address)).toContain("font-bold");
    expect(classesOf(address)).not.toContain("text-white");
    expect(classesOf(address.parentElement)).toContain("text-[#E0E0E0]");
  });

  it("draws only the count in Sky Blue Mulish, and ' seconds' on the Gray 100 line", () => {
    renderModal();
    const line = screen.getByText(/Resend code in/);
    expect(line.textContent?.replace(/\s+/g, " ").trim()).toBe("Resend code in 30 seconds");
    expect(classesOf(line)).toEqual(
      expect.arrayContaining(["font-manrope", "text-para-2-mobile", "text-[#E0E0E0]", "md:text-para-2-tablet", "lg:text-para-2"]),
    );
    const count = line.querySelector("span");
    expect(count?.textContent).toBe("30");
    expect(classesOf(count)).toEqual(
      expect.arrayContaining([
        "font-mulish",
        "text-sky-blue",
        "text-label-2-mobile",
        "md:text-[12px]",
        "md:leading-[16px]",
        "lg:text-number-4",
      ]),
    );
    expect(classesOf(count)).not.toContain("font-medium");
    expect(line.querySelectorAll("span")).toHaveLength(1);
  });

  it("keeps a filled cell on Green Coal 100 and strokes only the focused one Sky Blue 300", async () => {
    const user = userEvent.setup();
    renderModal();
    await user.type(screen.getByLabelText("Digit 1"), "1");
    await user.type(screen.getByLabelText("Digit 2"), "5");

    const filled = classesOf(cellOf(1));
    expect(filled).toContain("border-green-coal-100");
    expect(filled).toContain("focus-within:border-[#56C7F3]");
    expect(filled.join(" ")).not.toMatch(/skai-green/);
    expect(filled.join(" ")).not.toMatch(/2DEDAD/i);

    for (let i = 1; i <= 6; i += 1) {
      const cell = classesOf(cellOf(i));
      expect(cell).toContain("border-green-coal-100");
      expect(cell).toContain("focus-within:border-[#56C7F3]");
      expect(cell).toEqual(expect.arrayContaining(["bg-green-coal", "rounded-xl", "lg:rounded-2xl"]));
    }
    expect(document.body.innerHTML).not.toMatch(/2DEDAD/i);
  });

  it("keeps the red stroke on every cell when the code is refused", () => {
    // The page hands the error in after the modal is open; an error present
    // at open is cleared by the open reset.
    const props = {
      isOpen: true,
      onClose: vi.fn(),
      onBack: vi.fn(),
      email: "david@skai.trade",
      onVerify: vi.fn(),
    };
    const { rerender } = render(<EmailVerificationModal {...props} />);
    rerender(<EmailVerificationModal {...props} error="Invalid code" />);
    expect(screen.getByText("Invalid code")).toBeInTheDocument();
    for (let i = 1; i <= 6; i += 1) {
      const cell = classesOf(cellOf(i));
      expect(cell).toContain("border-[#FF4444]");
      expect(cell).not.toContain("border-green-coal-100");
    }
  });

  it("shows an Ash 0 in an empty cell as the placeholder, never as a digit", async () => {
    const user = userEvent.setup();
    const onVerify = vi.fn();
    render(
      <EmailVerificationModal isOpen onClose={vi.fn()} onBack={vi.fn()} email="david@skai.trade" onVerify={onVerify} />,
    );
    for (let i = 1; i <= 6; i += 1) {
      const input = screen.getByLabelText(`Digit ${i}`) as HTMLInputElement;
      expect(input).toHaveAttribute("placeholder", "0");
      expect(input.value).toBe("");
      expect(classesOf(input)).toContain("placeholder:text-ash");
    }
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    await user.type(screen.getByLabelText("Digit 1"), "7");
    expect((screen.getByLabelText("Digit 1") as HTMLInputElement).value).toBe("7");
    expect(onVerify).not.toHaveBeenCalled();
  });

  it("sets Back on the Bold cut at 375 and Regular from 768", () => {
    renderModal();
    const label = screen.getByText("Back");
    expect(classesOf(label)).toEqual(
      expect.arrayContaining([
        "text-para-1-mobile",
        "font-bold",
        "md:text-para-2-tablet",
        "md:font-normal",
        "lg:text-para-2",
        "text-[#E0E0E0]",
      ]),
    );
    expect(classesOf(label)).not.toContain("font-normal");
  });
});

/**
 * The 1440 Login > Verification board 10734:77246, whose modal 10734:77915
 * was read whole on 2026-12-11: its controls row and its six empty cells.
 */
describe("email verification modal, the 1440 onboarding board", () => {
  const glyphOf = (name: string) => screen.getByRole("button", { name }).querySelector("svg path");

  it("draws Back as the Type=Back arrow with its shaft and close as Type=Close, both filled and white", () => {
    renderModal();
    const back = glyphOf("Back");
    const close = glyphOf("Close modal");
    // The shaft runs out to x=15. The Left Chevron opens M11.0605 and has none.
    expect(back?.getAttribute("d")).toMatch(/^M7\.35352 2\.35352L2\.20703 7\.5H15V8\.5/);
    expect(close?.getAttribute("d")).toMatch(/^M14\.3545 2\.35352L8\.70703 8/);
    for (const path of [back, close]) {
      const svg = path!.closest("svg")!;
      expect(svg.getAttribute("viewBox")).toBe("0 0 16 16");
      expect(svg.querySelectorAll("path")).toHaveLength(1);
      expect(path?.getAttribute("fill")).toBe("currentColor");
      expect(svg.querySelector("[stroke]")).toBeNull();
      // White and live: the board's dimmed arrow is a slip (round 196 Q3).
      expect(classesOf(svg.closest("button"))).toContain("text-white");
    }
  });

  // Each of the cells 10734:77927 to 10734:77932 holds an empty content row:
  // this board draws no glyph in an empty cell, where the 768 and 375 boards
  // draw the Ash 0. The newest board governs at its own width (round 196 Q2).
  it("draws no glyph in an empty cell from md, and keeps the Ash 0 below it", () => {
    renderModal();
    for (let i = 1; i <= 6; i += 1) {
      const input = screen.getByLabelText(`Digit ${i}`);
      const classes = classesOf(input);
      expect(input).toHaveAttribute("placeholder", "0");
      expect(classes).toContain("placeholder:text-ash");
      expect(classes).toContain("md:placeholder:text-transparent");
      // Only the placeholder goes: a typed digit stays white at every width.
      expect(classes).toContain("text-white");
      expect(classes.filter((c) => /(^|:)text-transparent$/.test(c))).toEqual(["md:placeholder:text-transparent"]);
    }
  });
});

/**
 * The Collectables sign-in boards at 1440 (Skai-Web-App-3, kaUn): 15455:41152
 * (modal 15455:42233) and 15455:44118 with the code typed, read by L247
 * (wave 90). Everything else on them matches the terms above; these are the
 * two the onboarding boards left unrecorded.
 */
describe("email verification modal, Collectables boards at 1440", () => {
  const ACTIVE_RING = "lg:focus-within:shadow-[inset_0_0_0_0.5px_#56C7F3,0px_4px_12px_rgba(0,0,0,0.24)]";

  it("tracks the 18/24 description at -4% of 18 from lg, and keeps -0.56 on the 14 below it", () => {
    renderModal();
    const line = classesOf(screen.getByText("david@skai.trade").parentElement);
    expect(line).toEqual(
      expect.arrayContaining(["tracking-[-0.56px]", "lg:text-[18px]", "lg:leading-[24px]", "lg:tracking-[-0.72px]"]),
    );
  });

  it("gives the focused cell the State=Active 1.5 stroke and Input hint shadow from lg, on every cell and only there", async () => {
    const user = userEvent.setup();
    renderModal();
    for (const [i, d] of ["1", "5", "7", "4", "1", "9"].entries()) {
      await user.type(screen.getByLabelText(`Digit ${i + 1}`), d);
    }
    // The sixth digit leaves focus on the sixth cell, which is the one the
    // board draws Active.
    expect(document.activeElement).toBe(screen.getByLabelText("Digit 6"));
    for (let i = 1; i <= 6; i += 1) {
      const cell = classesOf(cellOf(i));
      expect(cell).toContain(ACTIVE_RING);
      expect(cell).toContain("border");
      expect(cell.filter((c) => /^(focus-within:)?shadow-/.test(c))).toEqual([]);
    }
  });

  it("moves the border colour and the Active ring on one transition", () => {
    renderModal();
    for (let i = 1; i <= 6; i += 1) {
      const cell = classesOf(cellOf(i));
      expect(cell).toContain("transition-[border-color,box-shadow]");
      expect(cell.filter((c) => /^transition(-colors|-shadow)?$/.test(c))).toEqual([]);
    }
  });

  it("drops the Active ring with the rest of the focus styling when the code is refused", () => {
    const props = { isOpen: true, onClose: vi.fn(), onBack: vi.fn(), email: "david@skai.trade", onVerify: vi.fn() };
    const { rerender } = render(<EmailVerificationModal {...props} />);
    rerender(<EmailVerificationModal {...props} error="Invalid code" />);
    for (let i = 1; i <= 6; i += 1) {
      expect(classesOf(cellOf(i))).not.toContain(ACTIVE_RING);
    }
  });
});

/**
 * The Collectables 768 board 15805:50484, read from the design store: modal
 * 15805:48501 is 448 x 329 with 12 padding, 16 radius and 16 between blocks.
 * jsdom lays nothing out, so this pins the class that carries each term, and
 * the lg class that keeps the 1440 value from inheriting the 768 one.
 */
describe("email verification modal, Collectables board at 768", () => {
  it("pads 12 inside a 448 box and keeps 24 at 1440", () => {
    renderModal();
    const box = classesOf(screen.getByRole("heading", { name: "Email verification" }).parentElement);
    expect(box).toEqual(
      expect.arrayContaining(["md:px-3", "md:pt-3", "md:pb-3", "lg:px-6", "lg:pt-6", "lg:pb-6"]),
    );
  });

  it("spaces controls, code row, Continue and resend line by 16", () => {
    renderModal();
    const controls = classesOf(screen.getByRole("button", { name: "Back" }).parentElement);
    const description = classesOf(screen.getByText("david@skai.trade").parentElement);
    const row = cellOf(1)!.parentElement;
    for (const classes of [controls, description, classesOf(row), classesOf(row!.parentElement)]) {
      expect(classes).toEqual(expect.arrayContaining(["md:mb-4", "lg:mb-6"]));
    }
  });

  it("stands each cell 78 tall", () => {
    renderModal();
    for (let i = 1; i <= 6; i += 1) {
      expect(classesOf(cellOf(i))).toContain("md:h-[78px]");
    }
  });

  it("sets the count in Manrope 12/16 at 768 and Mulish at the other widths", () => {
    renderModal();
    const count = classesOf(screen.getByText("30"));
    expect(count).toEqual(
      expect.arrayContaining(["font-mulish", "md:font-manrope", "lg:font-mulish", "md:text-[12px]", "md:leading-[16px]"]),
    );
  });
});
