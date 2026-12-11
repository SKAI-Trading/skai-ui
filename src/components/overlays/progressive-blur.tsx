import * as React from "react";

/**
 * The sign-in overlays' backdrop blur. Figma draws it progressive: radius 40
 * along the top edge easing to radius 5 at the foot. CSS has no progressive
 * backdrop filter, so this is an approximation of it in two layers, the one
 * the Earn Activity drawer's panel uses: the foot's blur across the whole
 * viewport, then the top's blur over it behind a mask that runs from opaque at
 * the top to clear at the foot, so the page goes from the heavy blur to the
 * light one down the screen.
 *
 * A Figma blur radius is twice the CSS value, so 40 and 5 are 20px and 2.5px
 * here. Figma's own dev-mode output says so at three radii: radius 5 on
 * 13006:188667 gives backdrop-blur-[2.5px], 20 on 13006:187652 gives [10px]
 * and 40 on 13006:284164 gives [20px].
 *
 * The top layer's backdrop already holds the foot layer's blur, so the very
 * top is blurred by about the root of 20 squared plus 2.5 squared, a hair over
 * 20. That is inside the approximation, not a second value to correct for.
 *
 * Both layers sit at -z-10 inside the scrim, under the panel, and take no
 * pointer events, so the scrim's own click and drag guard is untouched. The
 * scrim that holds them must not filter its backdrop itself: a filtered
 * backdrop is all its children's filters can see, and they would blur its
 * flat fill and nothing of the page.
 */
const FOOT_BLUR = "blur(2.5px)";
const TOP_BLUR = "blur(20px)";
const TOP_MASK = "linear-gradient(to bottom, #000, transparent)";

/**
 * testIdPrefix keeps the ids unique when two overlays share a tree (a test or
 * a story mounting both); each modal passes its own.
 */
export const ProgressiveBlur: React.FC<{ testIdPrefix?: string }> = ({ testIdPrefix = "progressive-blur" }) => (
  <>
    <div
      aria-hidden="true"
      data-testid={`${testIdPrefix}-foot`}
      className="pointer-events-none fixed inset-0 -z-10"
      style={{ backdropFilter: FOOT_BLUR, WebkitBackdropFilter: FOOT_BLUR }}
    />
    <div
      aria-hidden="true"
      data-testid={`${testIdPrefix}-top`}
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
