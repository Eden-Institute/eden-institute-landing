// The one way the door pages send a mom to the Wired quiz (Camila, 2026-12-29).
//
// Before the launch the button invites her to try it free as a tester ("why don't we have a CTA for her to try it
// before it launches so they can test it for free?"). On launch day it becomes the quiz itself. Both follow
// WIRED_IS_PUBLIC, the one launch switch, so nothing on these pages changes by hand on 2027-01-20.
// Internal links: no UTM. Testers are picked by grade group while there is room, so the copy says "sign up",
// never that she is in.
import { WIRED_IS_PUBLIC } from "./wiredButtons";

export interface WiredDoor { button: string; href: string; note: string; cta: string }

export const WIRED_TESTER_DOOR: WiredDoor = {
  button: "Be one of the first to try it free",
  href: "/wired/pilot",
  note: "Opens to everyone January 20. Early families try it free and tell us what they think.",
  cta: "wired-tester",
};
export const WIRED_OPEN_DOOR: WiredDoor = {
  button: "Show me how my child is wired",
  href: "/wired?p=education_page",
  note: "Free, about 8 minutes.",
  cta: "wired",
};
export const wiredDoor = (isPublic: boolean = WIRED_IS_PUBLIC): WiredDoor => (isPublic ? WIRED_OPEN_DOOR : WIRED_TESTER_DOOR);
