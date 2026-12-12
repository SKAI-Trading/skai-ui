import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { REFRESH_SPIN_TURN_MS, RefreshButton, refreshFailed } from "./refresh-button";

function deferred<T = unknown>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const button = () => screen.getByRole("button", { name: "Refresh" });
const icon = () => button().querySelector("[data-icon]") as Element;
const status = () => screen.getByRole("status");

afterEach(() => {
  vi.useRealTimers();
});

describe("RefreshButton", () => {
  it("spins and is disabled for exactly as long as the read is in flight", async () => {
    vi.useFakeTimers();
    const read = deferred();
    render(<RefreshButton onRefresh={() => read.promise} />);

    expect(button()).not.toBeDisabled();
    expect(icon()).not.toHaveClass("animate-spin");

    fireEvent.click(button());
    expect(button()).toBeDisabled();
    expect(button()).toHaveAttribute("aria-busy", "true");
    expect(icon()).toHaveClass("animate-spin");
    // The spin has to land on something a transform can turn. The vault's
    // text glyph sat in an inline <span>, where animate-spin does nothing.
    expect(icon().tagName.toLowerCase()).toBe("svg");

    await act(async () => {
      read.resolve(undefined);
    });
    expect(button()).not.toBeDisabled();
    expect(button()).not.toHaveAttribute("aria-busy");
    // The glyph finishes the turn it was in (HQ-522), and no more.
    await act(async () => {
      vi.advanceTimersByTime(REFRESH_SPIN_TURN_MS);
    });
    expect(icon()).not.toHaveClass("animate-spin");
  });

  it("leaves the cursor alone while the read runs; the glyph is what spins", async () => {
    // Report 243f796f: pressing the vault's refresh turned the pointer into the
    // system's busy cursor, which covered the spinning glyph underneath it.
    const read = deferred();
    render(<RefreshButton variant="ghost" onRefresh={() => read.promise} />);

    fireEvent.click(button());
    expect(icon()).toHaveClass("animate-spin");
    const classes = button().className.split(/\s+/);
    expect(classes.filter((c) => /cursor-(progress|wait)$/.test(c))).toEqual([]);
    expect(classes).toContain("cursor-pointer");
    // Disabled for the read, but not drawn as a dead control.
    expect(classes).not.toContain("disabled:opacity-50");

    await act(async () => {
      read.resolve(undefined);
    });
  });

  it("starts one read however many times it is pressed while that read runs", async () => {
    const read = deferred();
    const onRefresh = vi.fn(() => read.promise);
    render(<RefreshButton onRefresh={onRefresh} />);

    fireEvent.click(button());
    fireEvent.click(button());
    fireEvent.click(button());
    expect(onRefresh).toHaveBeenCalledTimes(1);

    await act(async () => {
      read.resolve(undefined);
    });
    fireEvent.click(button());
    expect(onRefresh).toHaveBeenCalledTimes(2);
  });

  it("says the read worked, then goes back to rest", async () => {
    vi.useFakeTimers();
    render(<RefreshButton onRefresh={() => Promise.resolve()} succeededMs={1500} />);

    await act(async () => {
      fireEvent.click(button());
    });
    expect(button()).toHaveAttribute("data-status", "succeeded");
    expect(status()).toHaveTextContent("Refreshed");
    expect(button().getAttribute("title")).toMatch(/^Updated /);
    await act(async () => {
      vi.advanceTimersByTime(REFRESH_SPIN_TURN_MS);
    });
    expect(icon()).toHaveAttribute("data-icon", "succeeded");

    await act(async () => {
      vi.advanceTimersByTime(1500);
    });
    expect(button()).toHaveAttribute("data-status", "idle");
    expect(status()).toHaveTextContent("");
    // The time of the good read stays in the tooltip.
    expect(button().getAttribute("title")).toMatch(/^Updated /);
  });

  it("says the read failed when it rejects, and keeps saying so until one works", async () => {
    vi.useFakeTimers();
    const onRefreshFailed = vi.fn();
    let fail = true;
    render(
      <RefreshButton
        onRefresh={() => (fail ? Promise.reject(new Error("rpc down")) : Promise.resolve())}
        onRefreshFailed={onRefreshFailed}
        failedMs={4000}
      />,
    );

    await act(async () => {
      fireEvent.click(button());
    });
    expect(button()).toHaveAttribute("data-status", "failed");
    expect(status()).toHaveTextContent("Couldn't refresh");
    expect(onRefreshFailed).toHaveBeenCalledWith(expect.objectContaining({ message: "rpc down" }));
    await act(async () => {
      vi.advanceTimersByTime(REFRESH_SPIN_TURN_MS);
    });
    expect(icon()).toHaveAttribute("data-icon", "failed");
    expect(icon()).toHaveClass("text-skai-red");

    await act(async () => {
      vi.advanceTimersByTime(4000);
    });
    expect(button()).toHaveAttribute("data-status", "idle");
    expect(button().getAttribute("title")).toMatch(/^Couldn't refresh/);

    fail = false;
    await act(async () => {
      fireEvent.click(button());
    });
    expect(button()).toHaveAttribute("data-status", "succeeded");
    expect(button().getAttribute("title")).toMatch(/^Updated /);
  });

  it("counts a react-query refetch that came back with an error as a failure", async () => {
    render(<RefreshButton onRefresh={() => Promise.resolve({ isError: true, error: new Error("500") })} />);
    await act(async () => {
      fireEvent.click(button());
    });
    expect(button()).toHaveAttribute("data-status", "failed");
  });

  it("counts a throw before any promise as a failure", async () => {
    render(
      <RefreshButton
        onRefresh={() => {
          throw new Error("no client");
        }}
      />,
    );
    await act(async () => {
      fireEvent.click(button());
    });
    expect(button()).toHaveAttribute("data-status", "failed");
  });

  it("puts the caller's own read time in the tooltip", () => {
    const at = new Date(2026, 9, 6, 15, 4);
    render(<RefreshButton onRefresh={() => undefined} updatedAt={at} messages={{ updatedAt: (t) => `Read ${t}` }} />);
    expect(button().getAttribute("title")).toBe(`Read ${at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`);
  });

  it("draws the design-system square unless told otherwise", () => {
    const { rerender } = render(<RefreshButton onRefresh={() => undefined} />);
    expect(button()).toHaveClass("size-8", "rounded-lg", "border-[1.5px]", "border-[#56C7F3]");
    rerender(<RefreshButton onRefresh={() => undefined} size="md" />);
    expect(button()).toHaveClass("size-9");
    rerender(<RefreshButton onRefresh={() => undefined} size="none" className="h-9 flex-1" />);
    expect(button()).not.toHaveClass("size-8");
    expect(button()).toHaveClass("h-9", "flex-1");
    rerender(<RefreshButton onRefresh={() => undefined} variant="ghost" />);
    expect(button()).not.toHaveClass("size-8");
    expect(button()).not.toHaveClass("border-[1.5px]");
  });

  it("adds nothing beside itself in the row it sits in", () => {
    const { container } = render(
      <div data-testid="row">
        <RefreshButton onRefresh={() => undefined} />
        <span>next</span>
      </div>,
    );
    const row = container.querySelector("[data-testid=row]")!;
    expect(Array.from(row.children).map((el) => el.tagName.toLowerCase())).toEqual(["button", "span"]);
    expect(row.querySelector("[role=status]")).toBeNull();
    expect(status().parentElement).toBe(document.body);
  });

  it("does not trip over a read that settles after it unmounts", async () => {
    const read = deferred();
    const { unmount } = render(<RefreshButton onRefresh={() => read.promise} />);
    fireEvent.click(button());
    unmount();
    await act(async () => {
      read.resolve(undefined);
    });
  });
});

// Report 538d325d (HQ-522): the portfolio's refresh "just keeps spinning and
// does not confirm with a white checkmark", and the reporter asked for one
// turn, then a stop. The Holdings read waits on five reads, some with no
// deadline of their own, so one that never answers held the spin forever.
describe("RefreshButton turns once, then confirms", () => {
  it("finishes the turn it is in before the tick shows, however fast the read", async () => {
    vi.useFakeTimers();
    render(<RefreshButton onRefresh={() => Promise.resolve()} />);

    await act(async () => {
      fireEvent.click(button());
    });
    // The read is in: the state says so at once, and the button is free.
    expect(button()).toHaveAttribute("data-status", "succeeded");
    expect(button()).not.toBeDisabled();
    expect(status()).toHaveTextContent("Refreshed");
    // The glyph is still in its first turn and finishes it.
    expect(icon()).toHaveClass("animate-spin");
    expect(icon()).toHaveAttribute("data-icon", "refreshing");

    await act(async () => {
      vi.advanceTimersByTime(REFRESH_SPIN_TURN_MS - 1);
    });
    expect(icon()).toHaveClass("animate-spin");

    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(icon()).not.toHaveClass("animate-spin");
    expect(icon()).toHaveAttribute("data-icon", "succeeded");
    expect(icon()).toHaveClass("text-confirm-tick");
  });

  it("keeps turning while a slow read is out and stops on a whole turn", async () => {
    vi.useFakeTimers();
    const read = deferred();
    render(<RefreshButton onRefresh={() => read.promise} />);

    fireEvent.click(button());
    await act(async () => {
      vi.advanceTimersByTime(2_400);
    });
    expect(icon()).toHaveClass("animate-spin");
    expect(button()).toHaveAttribute("data-status", "refreshing");

    await act(async () => {
      read.resolve(undefined);
    });
    // 2.4 turns in: it lands on the third.
    expect(icon()).toHaveClass("animate-spin");
    await act(async () => {
      vi.advanceTimersByTime(3 * REFRESH_SPIN_TURN_MS - 2_400);
    });
    expect(icon()).toHaveAttribute("data-icon", "succeeded");
  });

  it("stops at once on a read that lands on a whole turn", async () => {
    vi.useFakeTimers();
    const read = deferred();
    render(<RefreshButton onRefresh={() => read.promise} />);

    fireEvent.click(button());
    await act(async () => {
      vi.advanceTimersByTime(2 * REFRESH_SPIN_TURN_MS);
    });
    await act(async () => {
      read.resolve(undefined);
    });
    expect(icon()).not.toHaveClass("animate-spin");
    expect(icon()).toHaveAttribute("data-icon", "succeeded");
  });

  it("shows the tick for its full time once the turn is done", async () => {
    vi.useFakeTimers();
    render(<RefreshButton onRefresh={() => Promise.resolve()} succeededMs={1500} />);

    await act(async () => {
      fireEvent.click(button());
    });
    await act(async () => {
      vi.advanceTimersByTime(REFRESH_SPIN_TURN_MS + 1499);
    });
    expect(icon()).toHaveAttribute("data-icon", "succeeded");
    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(button()).toHaveAttribute("data-status", "idle");
  });

  it("finishes its turn into the warning when the read fails", async () => {
    vi.useFakeTimers();
    render(<RefreshButton onRefresh={() => Promise.reject(new Error("rpc down"))} />);

    await act(async () => {
      fireEvent.click(button());
    });
    expect(button()).toHaveAttribute("data-status", "failed");
    await act(async () => {
      vi.advanceTimersByTime(REFRESH_SPIN_TURN_MS);
    });
    expect(icon()).toHaveAttribute("data-icon", "failed");
    expect(icon()).toHaveClass("text-skai-red");
  });

  it("gives up on a read that never answers, and says it could not refresh", async () => {
    vi.useFakeTimers();
    const onRefreshFailed = vi.fn();
    const never = new Promise(() => {});
    render(<RefreshButton onRefresh={() => never} timeoutMs={20_000} onRefreshFailed={onRefreshFailed} />);

    fireEvent.click(button());
    await act(async () => {
      vi.advanceTimersByTime(19_999);
    });
    expect(button()).toHaveAttribute("data-status", "refreshing");
    expect(icon()).toHaveClass("animate-spin");

    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(button()).toHaveAttribute("data-status", "failed");
    expect(button()).not.toBeDisabled();
    expect(status()).toHaveTextContent("Couldn't refresh");
    expect(onRefreshFailed).toHaveBeenCalledWith(expect.objectContaining({ name: "RefreshTimeoutError" }));
    // 20 s is a whole number of turns, so the warning shows straight away.
    expect(icon()).not.toHaveClass("animate-spin");
    expect(icon()).toHaveAttribute("data-icon", "failed");
  });

  it("lets a press after the deadline start a new read", async () => {
    vi.useFakeTimers();
    const onRefresh = vi.fn(() => new Promise(() => {}));
    render(<RefreshButton onRefresh={onRefresh} timeoutMs={5_000} />);

    fireEvent.click(button());
    await act(async () => {
      vi.advanceTimersByTime(5_000);
    });
    fireEvent.click(button());
    expect(onRefresh).toHaveBeenCalledTimes(2);
    expect(button()).toHaveAttribute("data-status", "refreshing");
  });

  it("records a read that lands after the deadline in the tooltip, without a tick it did not earn", async () => {
    vi.useFakeTimers();
    const read = deferred();
    render(<RefreshButton onRefresh={() => read.promise} timeoutMs={5_000} />);

    fireEvent.click(button());
    await act(async () => {
      vi.advanceTimersByTime(5_000);
    });
    expect(button().getAttribute("title")).toMatch(/^Couldn't refresh/);

    await act(async () => {
      read.resolve(undefined);
    });
    expect(button().getAttribute("title")).toMatch(/^Updated /);
    expect(button()).toHaveAttribute("data-status", "failed");
  });

  it("ignores a late read once a newer press has started its own", async () => {
    vi.useFakeTimers();
    const first = deferred();
    const second = deferred();
    const reads = [first, second];
    render(<RefreshButton onRefresh={() => reads.shift()!.promise} timeoutMs={5_000} />);

    fireEvent.click(button());
    await act(async () => {
      vi.advanceTimersByTime(5_000);
    });
    fireEvent.click(button());
    await act(async () => {
      first.resolve(undefined);
    });
    // The second read is still out; the first landing late does not end it.
    expect(button()).toHaveAttribute("data-status", "refreshing");
    expect(button().getAttribute("title")).toBe("Refreshing…");
    await act(async () => {
      second.resolve(undefined);
    });
    expect(button()).toHaveAttribute("data-status", "succeeded");
  });

  it("does not hold the glyph for a turn when motion is reduced", async () => {
    vi.useFakeTimers();
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    try {
      render(<RefreshButton onRefresh={() => Promise.resolve()} />);
      await act(async () => {
        fireEvent.click(button());
      });
      expect(icon()).toHaveAttribute("data-icon", "succeeded");
    } finally {
      window.matchMedia = original;
    }
  });
});

describe("refreshFailed", () => {
  it("reads every shape the app's refreshes return", () => {
    expect(refreshFailed(undefined)).toBe(false);
    expect(refreshFailed(true)).toBe(false);
    expect(refreshFailed(false)).toBe(true);
    expect(refreshFailed({ isError: false, data: 1 })).toBe(false);
    expect(refreshFailed({ isError: true })).toBe(true);
    expect(refreshFailed([{ status: "fulfilled", value: 1 }, { status: "fulfilled", value: undefined }])).toBe(false);
    expect(refreshFailed([{ status: "fulfilled", value: 1 }, { status: "rejected", reason: new Error() }])).toBe(true);
    expect(refreshFailed([{ status: "fulfilled", value: { isError: true } }])).toBe(true);
    expect(refreshFailed([undefined, { isError: true }])).toBe(true);
  });
});
