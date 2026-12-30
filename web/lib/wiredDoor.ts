// The one way the door pages send a mom to the Wired quiz (Camila, 2026-12-29).
//
// Before the launch the button invites her to try it free as a tester ("why don't we have a CTA for her to try it
// before it launches so they can test it for free?"). On launch day it becomes the quiz itself. Both follow
// WIRED_IS_PUBLIC, the one launch switch, so nothing on these pages changes by hand on 2027-01-20.
// Internal links: no UTM. Testers are picked by grade group while there is room, so the note says we pick a
// few families, never that she is in.
import { WIRED_IS_PUBLIC } from "./wiredButtons";

export type WiredDoorPlacement = "education_page" | "free_resources" | "start_guide";
export interface WiredDoor { button: string; href: string; note: string; cta: string }

export const WIRED_TESTER_DOOR: WiredDoor = {
  button: "Be one of the first to try it free",
  href: "/wired/pilot",
  note: "Sign up to test it and tell us what you think. We pick a few families for each grade. It opens to everyone January 20.",
  cta: "wired-tester",
};
/** `placement` is saved with the quiz as where she came from, so each page passes its own. */
export const wiredOpenDoor = (placement: WiredDoorPlacement): WiredDoor => ({
  button: "Show me how my child is wired",
  href: `/wired?p=${placement}`,
  note: "Free, about 8 minutes.",
  cta: "wired",
});
export const wiredDoor = (placement: WiredDoorPlacement, isPublic: boolean = WIRED_IS_PUBLIC): WiredDoor =>
  (isPublic ? wiredOpenDoor(placement) : WIRED_TESTER_DOOR);
