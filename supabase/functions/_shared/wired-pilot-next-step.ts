// supabase/functions/_shared/wired-pilot-next-step.ts
//
// "Next step to Survey 1" (Wired_Quiz_Pilot_Pieces.md section 8, APPROVED by Camila 2026-11-30 18:48 CT,
// both cards "Use this one", no notes). Why: a tester who finished the quiz was never told where Survey 1 is.
// The quiz goes to /wired/results, em-1 linked only there, and the surveys live only on /wired/pilot.
// One home for the words, read by the results page box (WiredPilotNextStep.tsx) and the tester em-1
// (wired-email-one.ts). Paying families see none of it: both show it only to a SELECTED tester whose next
// step is Survey 1 ('ux').

const SITE = "https://edeninstitute.health";

export const PILOT_NEXT_STEP = {
  /** Results page box, testers only, while her next step is Survey 1. */
  box: "Thank you for testing the quiz! Your next step is Survey 1, about 2 minutes. Finishing it unlocks [Nickname]'s Learner Blueprint.",
  /** The box's button and the email's plain link. */
  button: "Answer Survey 1",
  /** em-1 tester version: right under the "See [Nickname]'s results" button, followed by the plain link. */
  emailLine: "Your next step as a tester is Survey 1, about 2 minutes. Finishing it unlocks [Nickname]'s Learner Blueprint:",
  /** The approved pilot footer sentence; replaces "You're getting this because you took the ... quiz." */
  footerSentence: "You're getting this because you're testing the Fearfully & Wonderfully Wired quiz.",
} as const;

/** Her tester page, which shows Survey 1 and her gifts. ?t= is her results token (the page keeps it on the device). */
export function pilotPageUrl(resultsToken: string): string {
  return `${SITE}/wired/pilot?t=${encodeURIComponent(resultsToken)}`;
}

export function fillNickname(s: string, nickname: string): string {
  return s.replace(/\[Nickname\]/g, nickname);
}
