import * as React from "react";

/**
 * The sign-in overlays' progressive backdrop blur: 40px at the top easing to
 * 5px at the foot. CSS has no progressive backdrop filter, so this is an
 * approximation of Figma's progressive background blur, built from two masked
 * layers: a flat 5px blur over the whole viewport, and a 40px blur whose mask
 * fades from opaque at the top to clear at the foot. Between the two the
 * blur steps down smoothly instead of in bands.
 *
 * Both layers sit at -z-10 inside the scrim, below the panel, and take no
 * pointer events, so the scrim's own click and drag guard is untouched.
 */
const FOOT_BLUR = "blur(5px)";
const TOP_BLUR = "blur(40px)";
const TOP_MASK = "linear-gradient(to bottom, #000 0%, rgba(0,0,0,0.6) 35%, rgba(0,0,0,0.2) 70%, transparent 100%)";

export const ProgressiveBlur: React.FC = () => (
  <>
    <div
      aria-hidden="true"
      data-testid="progressive-blur-foot"
      className="pointer-events-none fixed inset-0 -z-10"
      style={{ backdropFilter: FOOT_BLUR, WebkitBackdropFilter: FOOT_BLUR }}
    />
    <div
      aria-hidden="true"
      data-testid="progressive-blur-top"
      className="pointer-events-none fixed inset-0 -z-10"
      style={{
        backdropFilter: TOP_BLUR,
        WebkitBackdropFilter: TOP_BLUR,
        maskImage: TOP_MASK,
        WebkitMaskImage: TOP_MASK,
      }}
    />
  </>
);
