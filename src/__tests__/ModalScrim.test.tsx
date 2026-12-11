import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { ModalScrim } from "../components/overlays/ModalScrim";

/**
 * Guards for the two behaviours 32 wallet overlays were missing, plus the one
 * that makes the naive fix dangerous.
 *
 * The middle test is the point of the component. Adding `onClick={onClose}` to a
 * backdrop WITHOUT the target guard closes the modal whenever you touch anything
 * inside it — an amount field, a token row — which on a send/swap screen is far
 * worse than the dismissal bug being fixed. Mutation-check: delete the
 * `e.target === e.currentTarget` line in ModalScrim and that test must go red.
 */
afterEach(cleanup);

/** Exact members of the class list. */
const tok = (el: Element) =>
  (el.getAttribute("class") || "").split(/\s+/).filter(Boolean);

function Fixture({ onClose, dismissible }: { onClose: () => void; dismissible?: boolean }) {
  return (
    <ModalScrim onClose={onClose} label="Test dialog" testId="scrim" dismissible={dismissible}>
      <div data-testid="panel">
        <input data-testid="field" defaultValue="0.5" />
        <button data-testid="row">A token row</button>
      </div>
    </ModalScrim>
  );
}

describe("ModalScrim", () => {
  it("closes when the backdrop itself is clicked", () => {
    const onClose = vi.fn();
    render(<Fixture onClose={onClose} />);
    fireEvent.click(screen.getByTestId("scrim"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("does NOT close when a click lands inside the panel", () => {
    // THE GUARD THAT MATTERS. A click on an input bubbles to the backdrop; a
    // bare onClick={onClose} would fire here and dismiss a half-filled send
    // form. Nothing inside the panel may dismiss.
    const onClose = vi.fn();
    render(<Fixture onClose={onClose} />);
    fireEvent.click(screen.getByTestId("panel"));
    fireEvent.click(screen.getByTestId("field"));
    fireEvent.click(screen.getByTestId("row"));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes on Escape", () => {
    // Missing from every wallet overlay before this component existed.
    const onClose = vi.fn();
    render(<Fixture onClose={onClose} />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("honours dismissible={false} for both backdrop and Escape", () => {
    const onClose = vi.fn();
    render(<Fixture onClose={onClose} dismissible={false} />);
    fireEvent.click(screen.getByTestId("scrim"));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("unbinds Escape on unmount so a closed modal cannot swallow the key", () => {
    const onClose = vi.fn();
    const { unmount } = render(<Fixture onClose={onClose} />);
    unmount();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("lets className OVERRIDE the default scrim utilities, not just append", () => {
    // The bottom-sheet overlays are items-end on mobile and some are bg-black/90.
    // tailwind-merge must drop the default items-center / bg-black/80 rather than
    // emit both — otherwise migrating them would change their layout.
    render(
      <ModalScrim onClose={vi.fn()} label="Sheet" testId="scrim" className="items-end bg-black/90">
        <div>x</div>
      </ModalScrim>,
    );
    // Compared as class-list members. A substring read of className says
    // "items-center" is still present when the merged result holds only
    // `md:items-center` — a class that does not apply at the base breakpoint
    // and so does not contradict the caller's `items-end` at all.
    const cls = tok(screen.getByTestId("scrim"));
    expect(cls).toContain("items-end");
    expect(cls).not.toContain("items-center");
    expect(cls).toContain("bg-black/90");
    expect(cls).not.toContain("bg-black/80");
  });

  it("blurs the backdrop by default and carries no blur class at all when told not to", () => {
    // A scrim whose children draw the blur must not filter its own backdrop:
    // measured in Chromium, two backdrop-filter layers inside a box with
    // `backdrop-filter: blur(0px)` leave 16px stripes behind them at full
    // contrast. So the class is left out, not overridden by another one whose
    // value would depend on the Tailwind that compiles it.
    const { unmount } = render(<Fixture onClose={vi.fn()} />);
    expect(tok(screen.getByTestId("scrim"))).toContain("backdrop-blur-sm");
    unmount();

    render(
      <ModalScrim onClose={vi.fn()} label="Own blur" testId="scrim" backdropBlur={false}>
        <div>x</div>
      </ModalScrim>,
    );
    const cls = tok(screen.getByTestId("scrim"));
    expect(cls.filter((c) => c.includes("backdrop-"))).toEqual([]);
    // Everything else the scrim is stays.
    expect(cls).toEqual(expect.arrayContaining(["fixed", "inset-0", "z-50", "flex", "items-center", "justify-center", "bg-black/80", "p-4"]));
  });

  it("carries the dialog semantics the hand-rolled overlays each re-declared", () => {
    render(<Fixture onClose={vi.fn()} />);
    const scrim = screen.getByTestId("scrim");
    expect(scrim).toHaveAttribute("role", "dialog");
    expect(scrim).toHaveAttribute("aria-modal", "true");
    expect(scrim).toHaveAttribute("aria-label", "Test dialog");
  });
});
