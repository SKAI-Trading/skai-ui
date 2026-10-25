/**
 * The toast gate: a host app decides which toasts reach the screen.
 *
 * Every toast goes through `toast` here, whichever way it is called (a string,
 * a `{ title, variant }` object, `.success()`, `.promise()`), so this is the one
 * place an app can hold back a kind of toast without touching each caller. An
 * error is never asked about: it always shows.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { SonnerToaster, setToastGate, toast } from "./sonner";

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
});

afterEach(() => {
  setToastGate(null);
  act(() => {
    toast.dismiss();
  });
});

/** Holds back a success toast unless it offers the user something to do. */
const quietSuccess = (kind: string, options?: Record<string, unknown>) =>
  kind !== "success" || options?.action != null;

function mount() {
  render(<SonnerToaster />);
}

describe("toast gate", () => {
  it("shows every toast while no gate is set", async () => {
    mount();
    act(() => {
      toast.success("Saved");
    });
    expect(await screen.findByText("Saved")).toBeInTheDocument();
  });

  it("holds back what the gate refuses, however the toast is called", async () => {
    setToastGate(quietSuccess);
    mount();
    act(() => {
      toast.success("Saved by method");
      toast({ title: "Saved by object", variant: "success" });
      toast.error("Could not save");
    });
    expect(await screen.findByText("Could not save")).toBeInTheDocument();
    expect(screen.queryByText("Saved by method")).toBeNull();
    expect(screen.queryByText("Saved by object")).toBeNull();
  });

  it("asks with the toast's own options, so one carrying an action still shows", async () => {
    setToastGate(quietSuccess);
    mount();
    act(() => {
      toast.success("Added to your watchlist", { action: { label: "View", onClick: () => {} } });
    });
    expect(await screen.findByText("Added to your watchlist")).toBeInTheDocument();
  });

  it("never asks about an error", async () => {
    setToastGate(() => false);
    mount();
    act(() => {
      toast.error("Order refused");
      toast({ title: "Spin not placed", variant: "destructive" });
      toast.success("Order placed");
    });
    expect(await screen.findByText("Order refused")).toBeInTheDocument();
    expect(await screen.findByText("Spin not placed")).toBeInTheDocument();
    expect(screen.queryByText("Order placed")).toBeNull();
  });

  it("closes the toast a held one would have replaced", async () => {
    setToastGate(quietSuccess);
    mount();
    let id: string | number = "";
    act(() => {
      id = toast.loading("Placing order");
    });
    expect(await screen.findByText("Placing order")).toBeInTheDocument();
    act(() => {
      toast.success("Order placed", { id });
    });
    await waitFor(() => expect(screen.queryByText("Placing order")).toBeNull());
    expect(screen.queryByText("Order placed")).toBeNull();
  });

  it("closes a promise toast's loading line when its success is held back", async () => {
    setToastGate(quietSuccess);
    mount();
    let settle!: () => void;
    act(() => {
      toast.promise(new Promise<void>((resolve) => (settle = resolve)), {
        loading: "Saving",
        success: "Saved",
        error: "Could not save",
      });
    });
    expect(await screen.findByText("Saving")).toBeInTheDocument();
    await act(async () => {
      settle();
    });
    await waitFor(() => expect(screen.queryByText("Saving")).toBeNull());
    expect(screen.queryByText("Saved")).toBeNull();
  });

  it("hands back an id for a held toast, which dismiss accepts", () => {
    setToastGate(quietSuccess);
    const id = toast.success("Copied");
    expect(id === "" || id == null).toBe(false);
    expect(() => toast.dismiss(id)).not.toThrow();
  });
});
