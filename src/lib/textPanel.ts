// HARD RULE (Camila, 2026-12-29): words never sit directly on a background picture. Between the two there is always
// this see-through white box, the same one on every page. src/test/textOnArtwork.test.ts fails if a page skips it.
// Pages built before today write the same values out by hand; new pages use these.
import type { CSSProperties } from "react";

export const TEXT_PANEL_BACKGROUND = "hsl(0 0% 100% / 0.92)";

/** For .astro pages (a style string). */
export const TEXT_PANEL =
  `background-color:${TEXT_PANEL_BACKGROUND};border:1px solid hsl(var(--eden-gold) / 0.35);border-radius:0.5rem;padding:clamp(26px, 3.5vw, 52px);box-shadow:0 2px 18px -10px rgba(30,62,46,0.28)`;

/** The same box for React components. */
export const TEXT_PANEL_STYLE: CSSProperties = {
  backgroundColor: TEXT_PANEL_BACKGROUND,
  border: "1px solid hsl(var(--eden-gold) / 0.35)",
  borderRadius: "0.5rem",
  padding: "clamp(26px, 3.5vw, 52px)",
  boxShadow: "0 2px 18px -10px rgba(30,62,46,0.28)",
};
