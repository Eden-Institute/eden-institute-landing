// Wired quiz v2 (2026-12-09) screen words. DRAFT: on Camila's review page before go-live; one swappable file.
// The spec's own words are used where it gives them (Wired_Quiz_v2_Redesign.md "Build spec for Lane 2").

export const V2 = {
  mostHint: "Tap the one MOST like {name}.",
  leastHint: "Now tap the one LEAST like {name}.",
  mostHintSelf: "Tap the one MOST like you.",
  leastHintSelf: "Now tap the one LEAST like you.",
  // 2026-12-12: tester Mindy thought the questions stopped after the first one. They were waiting for the second tap.
  tapOne: "Tap 1 of 2",
  tapTwo: "Tap 2 of 2",
  sameTap: "That's your MOST. Now pick one of the others as LEAST.",
  change: "Change my first pick",
  mostTag: "Most",
  leastTag: "Least",
  tiebreakIntro: "A few quick ones to break a tie.",
  portraitIntro: "Last one. Read these three and pick the one that sounds most like {name}.",
  loading: "One moment...",
  couldNotLoad: "We could not load the next question. Please check your connection and try again.",
  tryAgain: "Try again",
  next: "Next",
} as const;
