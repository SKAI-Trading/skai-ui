/**
 * EmailVerificationModal - OTP verification modal for email authentication
 *
 * Features:
 * - 6-digit OTP input with auto-advance
 * - Auto-submit when complete
 * - Paste support for OTP
 * - Resend code with countdown timer
 * - Error handling and loading states
 * - SKAI brand styling
 */

import * as React from "react";
import { FigmaActionBackIcon, FigmaActionCloseIcon } from "../../figma-icons";
import { cn } from "../../lib/utils";
import { ProgressiveBlur } from "./progressive-blur";

// =============================================================================
// TYPES
// =============================================================================

export interface EmailVerificationModalProps {
  /** Whether the modal is open */
  isOpen: boolean;
  /** Callback when modal closes */
  onClose: () => void;
  /** Callback when back button is clicked */
  onBack: () => void;
  /** Email address being verified */
  email: string;
  /** Callback when OTP is submitted */
  onVerify: (code: string) => void;
  /** Callback to resend verification code */
  onResendCode?: () => void;
  /** Error message to display */
  error?: string;
  /** Whether in loading state */
  loading?: boolean;
  /** Custom class name */
  className?: string;
}

// =============================================================================
// ICONS
// =============================================================================

const SpinnerIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    className={cn("animate-spin", className)}
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    viewBox="0 0 24 24"
    aria-hidden="true"
  >
    <circle
      className="opacity-25"
      cx="12"
      cy="12"
      r="10"
      stroke="currentColor"
      strokeWidth="4"
    />
    <path
      className="opacity-75"
      fill="currentColor"
      d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
    />
  </svg>
);

// =============================================================================
// COMPONENT
// =============================================================================

/**
 * EmailVerificationModal - OTP verification modal for email authentication
 *
 * @example
 * ```tsx
 * <EmailVerificationModal
 *   isOpen={showVerification}
 *   onClose={() => setShowVerification(false)}
 *   onBack={() => goBackToEmail()}
 *   email="user@example.com"
 *   onVerify={(code) => handleVerify(code)}
 *   onResendCode={() => handleResend()}
 *   error={verificationError}
 *   loading={verifying}
 * />
 * ```
 */
export function EmailVerificationModal({
  isOpen,
  onClose,
  onBack,
  email,
  onVerify,
  onResendCode,
  error,
  loading = false,
  className,
}: EmailVerificationModalProps) {
  const [code, setCode] = React.useState(["", "", "", "", "", ""]);
  const [timer, setTimer] = React.useState(30);
  const [canResend, setCanResend] = React.useState(false);
  const [localError, setLocalError] = React.useState<string>("");
  const inputRefs = React.useRef<(HTMLInputElement | null)[]>([]);

  // Update local error when error prop changes
  React.useEffect(() => {
    setLocalError(error || "");
  }, [error]);

  React.useEffect(() => {
    if (isOpen) {
      // Focus first input when modal opens
      inputRefs.current[0]?.focus();
      setCode(["", "", "", "", "", ""]);
      setTimer(30);
      setCanResend(false);
      setLocalError("");
    }
  }, [isOpen]);

  // Timer countdown effect
  React.useEffect(() => {
    if (!isOpen || canResend) return;

    const interval = setInterval(() => {
      setTimer((prev) => {
        if (prev <= 1) {
          setCanResend(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [isOpen, canResend]);

  const handleResend = () => {
    if (!canResend || !onResendCode) return;
    onResendCode();
    setTimer(30);
    setCanResend(false);
  };

  const handleChange = (index: number, value: string) => {
    // Don't allow changes while loading
    if (loading) return;

    // Only allow digits
    if (value && !/^\d$/.test(value)) return;

    // Clear error when user starts typing
    if (localError) {
      setLocalError("");
    }

    const newCode = [...code];
    newCode[index] = value;
    setCode(newCode);

    // Auto-focus next input
    if (value && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }

    // Auto-submit when all 6 digits are filled
    if (newCode.every((digit) => digit !== "") && index === 5) {
      onVerify(newCode.join(""));
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    // Handle backspace
    if (e.key === "Backspace" && !code[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
    // Handle paste
    if ((e.ctrlKey || e.metaKey) && e.key === "v") {
      if (loading) {
        e.preventDefault();
        return;
      }
      e.preventDefault();
      navigator.clipboard.readText().then((text) => {
        const digits = text.replace(/\D/g, "").slice(0, 6).split("");
        const newCode = [...code];
        digits.forEach((digit, i) => {
          if (index + i < 6) {
            newCode[index + i] = digit;
          }
        });
        setCode(newCode);
        const nextIndex = Math.min(index + digits.length, 5);
        inputRefs.current[nextIndex]?.focus();
        if (newCode.every((digit) => digit !== "")) {
          onVerify(newCode.join(""));
        }
      }).catch(() => {
        // Clipboard read permission denied - silently ignore
      });
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    // Don't allow paste while loading
    if (loading) return;

    // Clear error when user pastes
    if (localError) {
      setLocalError("");
    }
    const text = e.clipboardData.getData("text");
    const digits = text.replace(/\D/g, "").slice(0, 6).split("");
    const newCode = [...code];
    digits.forEach((digit, i) => {
      if (i < 6) {
        newCode[i] = digit;
      }
    });
    setCode(newCode);
    const nextIndex = Math.min(digits.length, 5);
    inputRefs.current[nextIndex]?.focus();
    // Auto-submit when all 6 digits are filled
    if (newCode.every((digit) => digit !== "")) {
      onVerify(newCode.join(""));
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className={cn(
        /* 8px scrim inset below sm — Figma 2005:30112 puts the 358px modal at
           x=8 in a 375 frame. p-4 capped it at 343 and every child inherited
           the 15px shortfall (the OTP boxes rendered 43.5 wide against the
           frame's 50.33). */
        "fixed inset-0 z-[10000] flex items-center justify-center p-2 sm:p-6",
        className
      )}
      style={{ background: "rgba(0, 22, 21, 0.44)" }}
      onClick={onClose}
    >
      <ProgressiveBlur testIdPrefix="email-verification-blur" />
      {/* Modal Container */}
      <div
        /* Horizontal inset 8 / 16 / 24, so the six OTP boxes get the modal's
           full content width at every rung. The vertical inset is not a pair:
           the August boards put the controls row at y=24 and end the resend
           line 24 off the floor at 375 (11229:188072, 358x342 at x=8). At 768
           the newer Collectables board governs: 12 all round in a 448 box
           (modal 15805:48501 on 15805:50484, 448x329), 16 between the blocks,
           where the August 768 boards drew 16 over 24, 468 wide. The May set this file was first built from had a flat 16 at 375, and
           Casey's ruling of 2026-09-19 takes August.

           The hairline is an inset ring rather than a border, as in
           auth-modal: the boards lay the 342 column out inside the stroke,
           and a 1px border took 2 off it (340 across six cells) and stood the
           box 344 where 11229:188072 draws 342.

           Corners are 20 / 16 / 32, the 16 from 15805:48501. */
        className="relative w-full max-w-[358px] rounded-[20px] bg-green-coal-200 px-2 pb-6 pt-6 shadow-[inset_0_0_0_1px_#123f3c,0px_10px_80px_0px_rgba(0,0,0,0.25)] md:max-w-md md:rounded-[16px] md:px-3 md:pb-3 md:pt-3 lg:max-w-md lg:rounded-[32px] lg:px-6 lg:pb-6 lg:pt-6"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Back and Close Buttons — the frame's `controls` row carries its own
            8px inset at 375 (2005:30113), which is what keeps Back and close
            16px off the modal edge once the modal itself drops to 8.

            Both glyphs are the filled icons/action vectors at 16: Type=Back,
            the arrow with its shaft (10734:77918 on the 1440 modal
            10734:77915), and Type=Close (10734:77920). The arrow is white
            like the close. The board draws it dimmed while the label beside
            it and the control stay live, which round 196 rules a board slip. */}
        <div className="mb-5 flex items-center justify-between px-2 md:mb-4 md:px-0 lg:mb-6">
          <button
            onClick={onBack}
            disabled={loading}
            className="flex items-center gap-2 text-white transition-opacity hover:opacity-70 disabled:cursor-not-allowed disabled:opacity-50"
            aria-label="Back"
          >
            <FigmaActionBackIcon className="h-4 w-4" />
            {/* The label steps DOWN a size as the modal grows: 14/16 on the
                Bold cut at 375 (11229:188039 and 11229:188072 set it in
                Manrope Bold), Md/Paragraph 2 300 at 768 (12/16 Regular, 26
                wide on 11225:181610 and 2598:3052) and 14/18 Regular at 1440
                (10734:78604). Gray 100, not white; only the glyph beside it
                is white. The colour stays a literal: skai-landing, which
                compiles this file, maps `skai-gray-100` to Ash. */}
            <span className="font-manrope text-para-1-mobile font-bold text-[#E0E0E0] md:text-para-2-tablet md:font-normal lg:text-para-2">
              Back
            </span>
          </button>
          <button
            onClick={onClose}
            disabled={loading}
            className="flex h-4 w-4 items-center justify-center text-white transition-opacity hover:opacity-70 disabled:cursor-not-allowed disabled:opacity-50"
            aria-label="Close modal"
          >
            <FigmaActionCloseIcon className="h-4 w-4" />
          </button>
        </div>

        {/* Title — Super-headline 4 300: 20/24 at 375 (11229:188079) and 24/28
            at 768 (11225:181613), over an 8 / 16 gap to the line below. */}
        <h2 className="font-manrope mb-2 text-center text-[20px] font-light leading-[24px] tracking-[-0.8px] text-white md:mb-4 md:text-[24px] md:leading-[28px] md:tracking-[-0.96px] lg:text-[32px] lg:leading-[36px] lg:tracking-[-1.28px]">
          Email verification
        </h2>

        {/* Description — Sub-headline 2 300, Manrope Regular 14 at -0.56 with
            the address on the Bold cut. Its leading is the face's own: a flat
            18 at 375 and Manrope's natural 18.048 at 768, which is why the
            frame's two-line box reads 36 at one width and 37 at the other.
            The address keeps the line's Gray 100: every board sets it Bold
            but not white (2598:3052, 11229:188039, 10734:78604).

            The -4% holds at 1440 too, so the 18 there tracks -0.72, not the
            -0.56 of the 14: both runs of 15455:42242 on the Collectables
            verification board (kaUn) are Manrope 18/24 at -4%. */}
        <p className="font-manrope mb-5 text-center text-[14px] font-normal leading-[18px] tracking-[-0.56px] text-[#E0E0E0] md:mb-4 md:leading-[18.05px] lg:mb-6 lg:text-[18px] lg:leading-[24px] lg:tracking-[-0.72px]">
          Enter the verification code sent to <br />
          <span className="font-bold">{email}</span>
        </p>

        {/* Code Input */}
        <div className="mb-5 md:mb-4 lg:mb-6">
          {/* Figma 2005:20664 — the six inputs are `flex-[1_0_0]`, i.e. they
              split the modal's full content width evenly (8px gutter), not a
              narrow centred cluster of fixed 44/52/56px boxes. That fixed-width
              layout was the "pop up size do not match" report (8658d6a4). */}
          <div className="mb-5 flex justify-center gap-2 md:mb-4 lg:mb-6">
            {code.map((digit, index) => (
              <div
                key={index}
                /* Box height is the frame's, not a square: Figma 2005:30127
                   draws 50.33x72 at 375, 15805:48513 64x78 at 768 and
                   2005:11472 60x78 at 1440 — px-16/py-24, px-16/py-24 and
                   px-16/py-20 around a single centred digit. The old
                   48/56/60 heights ran 18-24px short at every width while the
                   x-grid already matched. Radius is 12/12/16 per those nodes.
                   The `px-1` that used to sit on this row is gone — the frame
                   gives the six inputs the modal's full content width.

                   The stroke does not change when a digit lands. On
                   2598:4532, 11225:180028 and 11229:188907 the five filled
                   cells keep Green Coal 100 and only the focused sixth one
                   gets a stroke. The three OTP boards draw it App/Green 300;
                   it is Sky Blue 300 (#56C7F3) here, as the login field's is,
                   so every focused input on the sign-in path shares one
                   colour (HQ-320). Filled cells used to go #2DEDAD, the
                   retired Alien Green that no board draws.

                   At 1440 that focused cell is input/primary-inputs
                   State=Active (15455:45216 on the Collectables board
                   15455:44118): the stroke is 1.5 inside, not 1, with the
                   Input hint (dark) shadow, 0 4 12 black at 24%, under it,
                   the same state the Sign up field draws (auth-modal.tsx).
                   The cell keeps its 1px border and the extra half pixel is
                   a 0.5px inset box-shadow drawn inside it, because a 1.5px
                   border is floored to 1 on a 1x screen. (auth-modal's field
                   has no border at all: its whole stroke is an inset ring,
                   1px at rest and 1.5px focused.) No 768 or 375 board
                   records that state's width or shadow, so those keep the
                   1px. The border colour and the shadow share one
                   transition, so the ring and its shadow arrive with the
                   blue stroke rather than ahead of it. */
                className={cn(
                  "flex h-[72px] flex-1 min-w-0 items-center justify-center rounded-xl border bg-green-coal transition-[border-color,box-shadow] md:h-[78px] lg:h-[78px] lg:rounded-2xl",
                  localError
                    ? "border-[#FF4444]"
                    : "border-green-coal-100 focus-within:border-[#56C7F3] lg:focus-within:shadow-[inset_0_0_0_0.5px_#56C7F3,0px_4px_12px_rgba(0,0,0,0.24)]"
                )}
              >
                <input
                  ref={(el) => {
                    inputRefs.current[index] = el;
                  }}
                  type="text"
                  inputMode="numeric"
                  maxLength={1}
                  value={digit}
                  onChange={(e) => handleChange(index, e.target.value)}
                  onKeyDown={(e) => handleKeyDown(index, e)}
                  onPaste={index === 0 ? handlePaste : undefined}
                  disabled={loading}
                  /* An empty cell shows a "0" in Ash on the same Mulish Light
                     face at 375 (11229:188072). It is the input's
                     placeholder, so it never counts as a digit.

                     At 768 and 1440 an empty cell is empty: the cells of
                     15805:50484 hide their placeholder, and those of the
                     onboarding modal 10734:77915 hold nothing. Round 196 Q2
                     rules that the newest board governs at its own width, so
                     from md the placeholder is transparent. */
                  placeholder="0"
                  /* Figma 2005:20667 — the OTP digits are the "Numbers" ramp
                     (Mulish Light), not Manrope. Manrope rendered the code in
                     the body face, which was the "text font do not match"
                     half of report 8658d6a4. Sizes are 20 / 24 / 32 at -4%
                     tracking (2005:30129, 2005:19937, 2005:11474); the desktop
                     step was rendering 28. */
                  className="font-mulish h-full w-full border-none bg-transparent text-center text-[20px] font-light leading-none tracking-[-0.8px] text-white placeholder:text-ash focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 md:text-[24px] md:tracking-[-0.96px] lg:text-[32px] md:placeholder:text-transparent lg:tracking-[-1.28px]"
                  aria-label={`Digit ${index + 1}`}
                />
              </div>
            ))}
          </div>

          {/* Error Message */}
          {localError && (
            <p className="font-manrope mb-8 text-center text-[14px] font-medium leading-[18px] tracking-[-0.56px] text-[#FF4444]">
              {localError}
            </p>
          )}

          {/* Continue Button */}
          <button
            type="button"
            onClick={() => {
              if (code.every((digit) => digit !== "") && !loading) {
                onVerify(code.join(""));
              }
            }}
            disabled={!code.every((digit) => digit !== "") || loading}
            /* 342x44 at 375 and 436x50 at 768 (11229:188102, 11225:181636).
               The 768 instance is cta/button Medium Primary read off its own
               node: Sky Blue 300, px 24, py 16, radius 12 and Md/Paragraph 1
               300 at 14/18/-0.56, so 16+18+16 lands the 50. It had been
               rendering 54 on a 16/22 face at radius 14, neither of which any
               instance draws. */
            className="font-manrope flex w-full items-center justify-center gap-2 rounded-[12px] bg-[#56C7F3] px-6 py-[14px] text-center text-[14px] font-normal leading-[16px] tracking-[-0.56px] text-[#001615] transition-all hover:bg-[#56C7F3]/90 disabled:cursor-not-allowed disabled:opacity-50 md:py-4 md:leading-[18px] lg:rounded-[16px] lg:px-10 lg:py-5 lg:text-[16px] lg:leading-[22px] lg:tracking-[-0.64px]"
          >
            {loading ? (
              <>
                <SpinnerIcon className="h-4 w-4 text-[#001615]" />
                <span>Verifying...</span>
              </>
            ) : (
              "Continue"
            )}
          </button>
        </div>

        {/* Resend Code Timer */}
        <div className="text-center">
          {canResend ? (
            onResendCode && (
              <button
                onClick={handleResend}
                disabled={loading}
                className="font-manrope text-[12px] font-normal leading-[14px] tracking-[-0.48px] text-[#56C7F3] underline transition-colors hover:text-[#56C7F3]/80 disabled:cursor-not-allowed disabled:opacity-50 md:leading-[16px] lg:text-[14px] lg:leading-[18px] lg:tracking-[-0.56px]"
              >
                Resend code
              </button>
            )
          ) : (
            /* Paragraph 2 300: 12/14 at 375 (the 14-tall 11229:188103), 12/16
               at 768 (the 16-tall 11225:181637) and 14/18 at 1440. Only the
               count is Sky Blue, and it is set in Mulish, the numbers face:
               10/14 at 375, 12/16 at 768 and 14/18 at 1440 (2598:3052,
               11229:188039, 10734:78604). " seconds" stays in the line's
               Gray 100 Manrope. At 768 the newer 15805:48520 sets the count in
               Manrope 12/16 like the rest of the line. */
            <p className="font-manrope text-para-2-mobile text-[#E0E0E0] md:text-para-2-tablet lg:text-para-2">
              Resend code in{" "}
              <span className="font-mulish text-label-2-mobile text-sky-blue md:font-manrope md:text-[12px] md:leading-[16px] lg:font-mulish lg:text-number-4">
                {timer}
              </span>{" "}
              seconds
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export default EmailVerificationModal;
