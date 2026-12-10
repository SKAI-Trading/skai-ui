import * as React from "react";

/**
 * The sign-in overlays' two action glyphs, drawn once so auth-modal and
 * email-verification-modal cannot drift apart. Both are the filled 16px
 * vectors of Figma's icons/action set (Type=Close, Type=Back), not stroked
 * paths.
 */
type GlyphProps = { className?: string };

/** icons/action Type=Close, 16px (Figma 11364:23267): a filled glyph, not a stroked X. */
export const AuthCloseIcon: React.FC<GlyphProps> = ({ className }) => (
  <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
    <path d="M14.3545 2.35352L8.70703 8L14.3545 13.6465L13.6465 14.3535L8 8.70703L2.35352 14.3535L1.64648 13.6465L7.29297 8L1.64648 2.35352L2.35352 1.64648L8 7.29199L13.6465 1.64648L14.3545 2.35352Z" />
  </svg>
);

/**
 * icons/action Back, 16px: the filled glyph auth-modal's handshake sheet
 * already drew (asset bc7eb). Login ALT 10734:74595 places Back as the
 * icons/action instance 10734:74597 (16x16, left of the title; Close is
 * 10734:74599 at the right). Its vector asset could not be downloaded in the
 * run that read that node, so the path below is the bc7eb one, not a path
 * diffed against 74597.
 */
export const AuthBackIcon: React.FC<GlyphProps> = ({ className }) => (
  <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
    <path d="M11.0605 2.35352L5.41406 8L11.0605 13.6465L10.3535 14.3535L4 8L10.3535 1.64648L11.0605 2.35352Z" />
  </svg>
);
