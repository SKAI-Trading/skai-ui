"use client";

import * as React from "react";
import { Toaster as Sonner, toast as sonnerToastOriginal } from "sonner";
import { cn } from "../../lib/utils";

type ToasterProps = React.ComponentProps<typeof Sonner>;

/**
 * Adaptive toast interface - accepts both shadcn/Radix `{title, description, variant}`
 * objects AND native sonner string/options patterns. This prevents the "Objects are not
 * valid as a React child" error when call sites use the shadcn toast API.
 */
interface ShadcnToastOptions {
  title?: string;
  description?: string;
  variant?: "default" | "destructive" | "success" | "warning" | "info";
  [key: string]: unknown;
}

function isShadcnToastObject(arg: unknown): arg is ShadcnToastOptions {
  return (
    typeof arg === "object" &&
    arg !== null &&
    !Array.isArray(arg) &&
    ("title" in arg || "description" in arg) &&
    // Ensure it's not a native sonner ExternalToast (which uses `description` but not `title`)
    "title" in arg
  );
}

/**
 * Wrapped toast that auto-converts shadcn-style `toast({title, description, variant})`
 * to proper sonner calls while preserving native sonner API for strings.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- ExternalToast options shape from sonner is structurally any
type SonnerOptions = any;

/** The kinds of toast a gate is asked about. An error is never asked: it always shows. */
export type ToastKind = "default" | "success" | "info" | "warning" | "loading";

/**
 * Decides whether a toast reaches the screen. It gets the toast's kind and the
 * options it was called with, and returns false to hold it back.
 */
export type ToastGate = (kind: ToastKind, options?: Record<string, unknown>) => boolean;

let gate: ToastGate | null = null;
let heldCount = 0;

/**
 * Lets the app decide which toasts it shows, in one place, whichever way each
 * caller raises them. Pass null to show everything again.
 */
export function setToastGate(next: ToastGate | null): void {
  gate = next;
}

/**
 * A held toast still answers with an id, so a caller that dismisses or updates
 * it later does no harm. One that names an id would have replaced the toast
 * under that id (a loading line turning into its outcome), so that toast is
 * closed rather than left spinning.
 */
function hold(kind: ToastKind, options?: SonnerOptions): string | number | undefined {
  if (!gate || gate(kind, options ?? undefined)) return undefined;
  const id = options?.id as string | number | undefined;
  if (id != null) {
    sonnerToastOriginal.dismiss(id);
    return id;
  }
  heldCount += 1;
  return `held-${heldCount}`;
}

function gated<F extends (message: SonnerOptions, options?: SonnerOptions) => string | number>(
  kind: ToastKind,
  show: F,
) {
  return (message: SonnerOptions, options?: SonnerOptions): string | number =>
    hold(kind, options) ?? show(message, options);
}

const showDefault = gated("default", sonnerToastOriginal);
const showSuccess = gated("success", sonnerToastOriginal.success);
const showInfo = gated("info", sonnerToastOriginal.info);
const showWarning = gated("warning", sonnerToastOriginal.warning);

function adaptiveToast(messageOrOptions: string | ShadcnToastOptions, options?: Record<string, unknown>) {
  if (typeof messageOrOptions === "string") {
    return showDefault(messageOrOptions, options);
  }

  if (isShadcnToastObject(messageOrOptions)) {
    const { title, description, variant, ...rest } = messageOrOptions;
    const message = title || description || "Notification";
    const desc = title && description ? description : undefined;

    switch (variant) {
      case "destructive":
        return sonnerToastOriginal.error(message, { description: desc, ...rest });
      case "success":
        return showSuccess(message, { description: desc, ...rest });
      case "warning":
        return showWarning(message, { description: desc, ...rest });
      case "info":
        return showInfo(message, { description: desc, ...rest });
      default:
        return showDefault(message, { description: desc, ...rest });
    }
  }

  // Fallback: pass through to sonner directly
  return showDefault(messageOrOptions, options);
}

type PromiseData = Parameters<typeof sonnerToastOriginal.promise>[1];

/** A held success closes the loading line when the promise settles, which
 *  Sonner does for a promise toast that names no success. */
function promiseToast<T>(promise: Promise<T> | (() => Promise<T>), data?: PromiseData) {
  const held = data?.success !== undefined && gate != null && !gate("success", data as Record<string, unknown>);
  return sonnerToastOriginal.promise(promise, held ? { ...data, success: undefined } : data);
}

// Copy all sonner methods onto the adaptive wrapper
adaptiveToast.success = showSuccess;
adaptiveToast.error = sonnerToastOriginal.error;
adaptiveToast.warning = showWarning;
adaptiveToast.info = showInfo;
adaptiveToast.loading = gated("loading", sonnerToastOriginal.loading);
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- PromiseIExtendedResult is private in sonner
adaptiveToast.promise = promiseToast as any;
adaptiveToast.dismiss = sonnerToastOriginal.dismiss;
adaptiveToast.message = gated("default", sonnerToastOriginal.message);
adaptiveToast.custom = sonnerToastOriginal.custom;

// Alias for backward compatibility
const sonnerToast = adaptiveToast;
const toast = adaptiveToast;

/**
 * Sonner Toaster - Modern toast notifications with promise support
 *
 * @example
 * // Sonner native API
 * toast("Event has been created")
 * toast.success("Success!")
 * toast.error("Error!")
 *
 * // shadcn/Radix compatible API (auto-converted)
 * toast({ title: "Success", description: "It worked!", variant: "success" })
 * toast({ title: "Error", variant: "destructive" })
 *
 * // Promise toast
 * toast.promise(saveData(), {
 *   loading: 'Saving...',
 *   success: 'Data saved!',
 *   error: 'Error saving data',
 * })
 */
const SonnerToaster = ({ className, ...props }: ToasterProps) => {
  return (
    <Sonner
      theme="system"
      // coal-themed: the card's Green Coal and white follow an app's light
      // theme, as the rest of the app's chrome does (see skaiThemedCoal).
      className={cn("toaster group coal-themed", className)}
      toastOptions={{
        /*
         * One card for every toast: the sportsbook placement card, the only
         * toast the frames draw (3sSzw1KewMtUbeLAv7uW0r 4911:89072,
         * 11130:119078, 11154:59514). #052D2D under a 1px Green Coal 100
         * stroke, radius 12, the 0/10/80 shadow at 25%, a white title over a
         * body in white at 64%, in Mulish. Success, info and warning used to
         * paint green-500, blue-500 and yellow-500 (1a683c9c); Sonner's own
         * icon still tells them apart.
         *
         * An error stays the one red toast, written in white. Its fill and
         * stroke are important because they share the base's specificity, and
         * Tailwind emits the two in its own order, not the order written here;
         * that is how the old error ink lost to text-foreground. Its white is
         * a fixed one, since text-white turns dark in a light coal-themed
         * subtree.
         */
        classNames: {
          toast:
            "group toast group-[.toaster]:rounded-xl group-[.toaster]:border-green-coal-100 group-[.toaster]:bg-wallet group-[.toaster]:font-mulish group-[.toaster]:text-white group-[.toaster]:shadow-[0px_10px_80px_rgba(0,0,0,0.25)]",
          // Important: Sonner's own description colour lands after ours in the
          // production CSS and paints grey on the red and dark toasts. White
          // at 64% on the red would read at under 2:1, so an error's body
          // keeps the toast's own ink.
          description:
            "group-[.toast]:!text-white/64 group-[.toast[data-type=error]]:!text-inherit",
          // Sonner draws a white disc in a light system theme; the button
          // takes its toast's own fill and stroke instead.
          closeButton:
            "group-[.toast]:!border-green-coal-100 group-[.toast]:!bg-wallet group-[.toast]:!text-white group-[.toast[data-type=error]]:!border-destructive group-[.toast[data-type=error]]:!bg-destructive group-[.toast[data-type=error]]:!text-[#fff]",
          // Sonner spins its bars in its own mid grey, faint on the card in
          // either theme; they take the toast's ink.
          loader: "[&_.sonner-loading-bar]:bg-current",
          actionButton:
            "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground",
          cancelButton:
            "group-[.toast]:bg-muted group-[.toast]:text-foreground",
          error:
            "group-[.toaster]:!border-destructive group-[.toaster]:!bg-destructive group-[.toaster]:!text-[#fff]",
        },
      }}
      {...props}
    />
  );
};

// Re-export toast for convenience - `toast` is the sonner toast API (toast.success, toast.error, etc.)
// `sonnerToast` is an alias for backward compatibility
export { SonnerToaster, sonnerToast, toast };
