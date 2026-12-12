/**
 * <RefreshButton> — the one refresh control.
 *
 * Refresh buttons across the app had drifted into four behaviours: some spun
 * on a timer whether or not anything was re-read, some spun for as long as the
 * read took, some never moved, and one drew its arrow as a text glyph that
 * `animate-spin` cannot turn (a transform does not apply to an inline span).
 * None said whether the read worked. This one does a single thing:
 *
 *   - it spins while the read is in flight, and on to the end of the turn it
 *     is in, so even an instant read shows one whole loop and the glyph never
 *     snaps back mid-rotation (report 538d325d asked for one turn, then a stop);
 *   - a read that has not answered in 20 s counts as failed, so no refresh
 *     spins forever on a read with no deadline of its own (538d325d);
 *   - it is disabled for that time, so a second press cannot start a second read;
 *   - when the read settles it shows a tick, or a warning when it failed, and
 *     says the same to screen readers;
 *   - its tooltip carries the time of the last good read.
 *
 * What counts as a failed read is decided by `refreshFailed` below, so a
 * caller can hand over a react-query `refetch` or a `Promise.allSettled` of
 * several without unwrapping them first.
 *
 * The outlined look is the Figma CTA/button, Type=Secondary, Size=Large with
 * no label (10252:84144): a 32 square, 1.5 Sky Blue stroke inside, radius 8,
 * the 16px Rerun icon. The portfolio boards draw it at 36 (`size="md"`).
 */
import * as React from "react";
import { createPortal } from "react-dom";
import { FigmaCheckIcon, FigmaRegenerateIcon, FigmaWarningIcon } from "../../figma-icons";
import { cn } from "../../lib/utils";

export type RefreshStatus = "idle" | "refreshing" | "succeeded" | "failed";

/**
 * Whether a settled refresh reported a failure without throwing.
 *
 * Rejections are failures by themselves. Beyond that this reads the shapes
 * the app's refreshes actually return: `false`, a react-query result with
 * `isError`, a `PromiseSettledResult`, and arrays of any of them.
 */
export function refreshFailed(value: unknown): boolean {
  if (value === false) return true;
  if (Array.isArray(value)) return value.some(refreshFailed);
  if (value && typeof value === "object") {
    const v = value as { status?: unknown; value?: unknown; isError?: unknown };
    if (v.status === "rejected") return true;
    if (v.status === "fulfilled" && "value" in v) return refreshFailed(v.value);
    if (v.isError === true) return true;
  }
  return false;
}

/**
 * One turn of the glyph: Tailwind's `animate-spin` is `spin 1s linear infinite`.
 * The glyph stops on a whole turn of this, so it never snaps back mid-rotation.
 */
export const REFRESH_SPIN_TURN_MS = 1000;

/**
 * How long a read may run before the button stops waiting on it. A refresh
 * that waits on several reads waits on the slowest, and a read with no
 * deadline of its own that never answers used to hold the spin forever
 * (report 538d325d, HQ-522).
 */
export const REFRESH_TIMEOUT_MS = 20_000;

/** What a read that outran its deadline fails with, for `onFailed`. */
export class RefreshTimeoutError extends Error {
  constructor(ms: number) {
    super(`The read did not answer within ${ms} ms`);
    this.name = "RefreshTimeoutError";
  }
}

export interface UseRefreshActionOptions {
  /** How long the tick stays after a good read. */
  succeededMs?: number;
  /** How long the warning stays after a failed one. */
  failedMs?: number;
  /** How long a read may run before it counts as failed. */
  timeoutMs?: number;
  onFailed?: (error: unknown) => void;
}

export interface RefreshAction {
  status: RefreshStatus;
  refreshing: boolean;
  /**
   * Whether the glyph is turning. It starts with the read and runs on past
   * it to the end of the turn it is in, at least one whole turn, so a read that
   * lands at once still shows one full loop before the tick.
   */
  spinning: boolean;
  /** Starts the read; while one is running it returns that one instead. */
  refresh: () => Promise<boolean>;
  lastSucceededAt: Date | null;
  /** True from a failed read until the next good one. */
  lastFailed: boolean;
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

type Outcome = { kind: "value"; value: unknown } | { kind: "error"; error: unknown } | { kind: "timeout" };

/** The state behind <RefreshButton>, for a control that draws itself. */
export function useRefreshAction(
  onRefresh: () => unknown,
  { succeededMs = 1500, failedMs = 4000, timeoutMs = REFRESH_TIMEOUT_MS, onFailed }: UseRefreshActionOptions = {},
): RefreshAction {
  const [status, setStatus] = React.useState<RefreshStatus>("idle");
  const [spinning, setSpinning] = React.useState(false);
  const [lastSucceededAt, setLastSucceededAt] = React.useState<Date | null>(null);
  const [lastFailed, setLastFailed] = React.useState(false);
  const running = React.useRef<Promise<boolean> | null>(null);
  const settleTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const turnTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  /** When the glyph started turning, or null while it is still. */
  const spinStartedAt = React.useRef<number | null>(null);
  /** Counts presses, so a read that lands late never speaks over a newer one. */
  const generation = React.useRef(0);
  const mounted = React.useRef(true);
  const latest = React.useRef({ onRefresh, onFailed, succeededMs, failedMs, timeoutMs });
  latest.current = { onRefresh, onFailed, succeededMs, failedMs, timeoutMs };

  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (settleTimer.current) clearTimeout(settleTimer.current);
      if (turnTimer.current) clearTimeout(turnTimer.current);
    };
  }, []);

  const refresh = React.useCallback((): Promise<boolean> => {
    if (running.current) return running.current;
    if (settleTimer.current) clearTimeout(settleTimer.current);
    // A press while the glyph is finishing the last turn keeps it turning, on
    // the same turns, rather than starting the count again.
    if (turnTimer.current) clearTimeout(turnTimer.current);
    turnTimer.current = null;
    spinStartedAt.current ??= Date.now();
    const gen = ++generation.current;
    setStatus("refreshing");
    setSpinning(true);

    // Called here, not after an await, so a press that throws is a failed read
    // and the read starts on the press itself.
    let read: Promise<unknown>;
    try {
      read = Promise.resolve(latest.current.onRefresh());
    } catch (err) {
      read = Promise.reject(err);
    }
    const settled: Promise<Outcome> = read.then(
      (value) => ({ kind: "value", value }),
      (error) => ({ kind: "error", error }),
    );

    const run = (async () => {
      let deadline: ReturnType<typeof setTimeout> | undefined;
      const ms = latest.current.timeoutMs;
      const outcome = await Promise.race<Outcome>([
        settled,
        new Promise<Outcome>((resolve) => {
          deadline = setTimeout(() => resolve({ kind: "timeout" }), ms);
        }),
      ]);
      clearTimeout(deadline);

      let ok: boolean;
      let error: unknown;
      if (outcome.kind === "value") {
        ok = !refreshFailed(outcome.value);
        if (!ok) error = outcome.value;
      } else if (outcome.kind === "error") {
        ok = false;
        error = outcome.error;
      } else {
        ok = false;
        error = new RefreshTimeoutError(ms);
        // The read is still out. If it lands and works before another press,
        // the figures on screen are from it, so the tooltip says when; the
        // warning already shown stays, since this press did not get its answer.
        void settled.then((late) => {
          if (!mounted.current || generation.current !== gen) return;
          if (late.kind === "value" && !refreshFailed(late.value)) {
            setLastFailed(false);
            setLastSucceededAt(new Date());
          }
        });
      }

      running.current = null;
      if (!ok) latest.current.onFailed?.(error);
      if (!mounted.current) return ok;
      setStatus(ok ? "succeeded" : "failed");
      setLastFailed(!ok);
      if (ok) setLastSucceededAt(new Date());

      const backToRest = () => {
        turnTimer.current = null;
        spinStartedAt.current = null;
        setSpinning(false);
        settleTimer.current = setTimeout(
          () => {
            if (mounted.current) setStatus("idle");
          },
          ok ? latest.current.succeededMs : latest.current.failedMs,
        );
      };
      // The glyph finishes the turn it is in: at least one whole turn, so a read
      // that lands at once still shows a full loop, and never a snap back
      // mid-rotation. Reduced motion draws no spin, so there is nothing to finish.
      const elapsed = Date.now() - (spinStartedAt.current ?? Date.now());
      const turns = Math.max(1, Math.ceil(elapsed / REFRESH_SPIN_TURN_MS));
      const rest = prefersReducedMotion() ? 0 : turns * REFRESH_SPIN_TURN_MS - elapsed;
      if (rest <= 0) backToRest();
      else turnTimer.current = setTimeout(() => mounted.current && backToRest(), rest);
      return ok;
    })();
    running.current = run;
    return run;
  }, []);

  return { status, refreshing: status === "refreshing", spinning, refresh, lastSucceededAt, lastFailed };
}

export interface RefreshButtonMessages {
  refreshing: string;
  succeeded: string;
  failed: string;
  /** Tooltip once a read has landed, e.g. "Updated 3:04 PM". */
  updatedAt: (time: string) => string;
}

const DEFAULT_MESSAGES: RefreshButtonMessages = {
  refreshing: "Refreshing…",
  succeeded: "Refreshed",
  failed: "Couldn't refresh. What you see is from the last read that worked.",
  updatedAt: (time) => `Updated ${time}`,
};

export interface RefreshButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "onClick" | "children" | "title"> {
  /** The read. A rejection, or a value `refreshFailed` reads as failed, is a failure. */
  onRefresh: () => unknown;
  /** `outline` is the boxed CTA; `ghost` is the bare glyph used inline beside text. */
  variant?: "outline" | "ghost";
  /**
   * The outlined box: `sm` is the 32 square of the design-system CTA, `md` the
   * 36 the portfolio boards draw. `none` leaves the size to `className`, for a
   * button that stretches with a label on the phone boards.
   */
  size?: "sm" | "md" | "none";
  /** Accessible name, and the tooltip before anything has been read. */
  label?: string;
  /** A visible label beside the icon (the phone boards draw one). */
  children?: React.ReactNode;
  /** When the data on screen was read, if the caller knows better than the last press. */
  updatedAt?: Date | number | null;
  messages?: Partial<RefreshButtonMessages>;
  iconClassName?: string;
  succeededMs?: number;
  failedMs?: number;
  /** How long the read may run before it counts as failed (default 20 s). */
  timeoutMs?: number;
  onRefreshFailed?: (error: unknown) => void;
}

const VARIANTS = {
  outline: "gap-2 rounded-lg border-[1.5px] border-[#56C7F3] bg-[#052D2D] text-foreground hover:bg-[#56C7F3]/10",
  ghost: "text-[#56C7F3] hover:opacity-85",
} as const;

const SIZES = { sm: "size-8", md: "size-9", none: "" } as const;

export const RefreshButton = React.forwardRef<HTMLButtonElement, RefreshButtonProps>(
  (
    {
      onRefresh,
      variant = "outline",
      size = "sm",
      label = "Refresh",
      children,
      updatedAt,
      messages,
      iconClassName,
      succeededMs,
      failedMs,
      timeoutMs,
      onRefreshFailed,
      className,
      disabled,
      ...props
    },
    ref,
  ) => {
    const text = { ...DEFAULT_MESSAGES, ...messages };
    const { status, refreshing, spinning, refresh, lastSucceededAt, lastFailed } = useRefreshAction(onRefresh, {
      succeededMs,
      failedMs,
      timeoutMs,
      onFailed: onRefreshFailed,
    });

    const readAt = updatedAt != null ? new Date(updatedAt) : lastSucceededAt;
    const title = refreshing
      ? text.refreshing
      : lastFailed
        ? text.failed
        : readAt && !Number.isNaN(readAt.getTime())
          ? text.updatedAt(readAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }))
          : label;
    const announcement =
      status === "refreshing"
        ? text.refreshing
        : status === "succeeded"
          ? text.succeeded
          : status === "failed"
            ? text.failed
            : "";

    // The glyph turns until the turn it is in is done, then shows how the read
    // went. The state, the announcement and the button itself do not wait on it.
    const shown: RefreshStatus = spinning ? "refreshing" : status;
    const Icon =
      shown === "succeeded" ? FigmaCheckIcon : shown === "failed" ? FigmaWarningIcon : FigmaRegenerateIcon;

    // The live region sits at the end of <body>, not in the button: a button's
    // children are presentational, so a status inside one is not reliably read.
    // Not beside it either, where it would become one more child of every
    // header row and toolbar the button is placed in.
    const [liveHost, setLiveHost] = React.useState<HTMLElement | null>(null);
    React.useEffect(() => setLiveHost(document.body), []);

    return (
      <>
        <button
          ref={ref}
          type="button"
          aria-label={label}
          title={title}
          aria-busy={refreshing || undefined}
          data-status={status}
          disabled={disabled || refreshing}
          onClick={() => void refresh()}
          className={cn(
            "inline-flex shrink-0 items-center justify-center transition-[background-color,opacity,transform] active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#56C7F3] focus-visible:ring-offset-2 focus-visible:ring-offset-background",
            VARIANTS[variant],
            variant === "outline" && SIZES[size],
            // The spinning glyph is the progress signal. A busy cursor sat right on
            // top of a 16px icon, hid the spin, and read as the page hanging
            // (report 243f796f), so the pointer stays as it was while the read runs.
            refreshing ? "cursor-pointer" : "disabled:cursor-not-allowed disabled:opacity-50",
            className,
          )}
          {...props}
        >
          <Icon
            aria-hidden="true"
            data-icon={shown}
            className={cn(
              "size-4 shrink-0",
              iconClassName,
              spinning && "animate-spin motion-reduce:animate-none",
              shown === "succeeded" && "text-confirm-tick",
              shown === "failed" && "text-skai-red",
            )}
          />
          {children}
        </button>
        {liveHost
          ? createPortal(
              <span role="status" aria-live="polite" className="sr-only">
                {announcement}
              </span>,
              liveHost,
            )
          : null}
      </>
    );
  },
);

RefreshButton.displayName = "RefreshButton";
