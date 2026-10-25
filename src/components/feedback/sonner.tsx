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
      className={cn("toaster group", className)}
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg",
          // Important: Sonner's own description colour lands after ours in the
          // production CSS and paints grey on the red and dark toasts.
          description: "group-[.toast]:!text-inherit",
          actionButton:
            "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground",
          cancelButton:
            "group-[.toast]:bg-muted group-[.toast]:text-foreground",
          error:
            "group-[.toaster]:bg-destructive group-[.toaster]:text-destructive-foreground group-[.toaster]:border-destructive",
          success:
            "group-[.toaster]:bg-green-500 group-[.toaster]:text-white group-[.toaster]:border-green-600",
          warning:
            "group-[.toaster]:bg-yellow-500 group-[.toaster]:text-black group-[.toaster]:border-yellow-600",
          info: "group-[.toaster]:bg-blue-500 group-[.toaster]:text-white group-[.toaster]:border-blue-600",
        },
      }}
      {...props}
    />
  );
};

// Re-export toast for convenience - `toast` is the sonner toast API (toast.success, toast.error, etc.)
// `sonnerToast` is an alias for backward compatibility
export { SonnerToaster, sonnerToast, toast };
