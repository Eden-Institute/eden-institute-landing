// Wired quiz v2 (2026-12-09): the deeper results copy, ONE swappable file (Wired_Quiz_v2_Redesign.md "Deeper results
// copy" + "What they see"). APPROVED 12/9 19:12 CT (review page 2, 1XDfJ5yoRxDS8TwWgNspFB), word for word from
// docs/wired-copy/Wired_Quiz_v2_Results_Copy.md. [Nickname] is written {name}. Section headings are the spec's own words.
// Approved already (12/9 6:55 PM, review page WpKtCjUribNRUcXSAyAFJR): the three group names and their members.

import type { Domain } from "../../supabase/functions/_shared/wired-engine";
import { WIRED_IS_PUBLIC } from "../../supabase/functions/_shared/wired-launch";
import { V2_HEADLINE, V2_HEADLINE_BLEND, WIRED_GROUPS } from "../../supabase/functions/_shared/wired-v2-copy";

/** Presentation only, never measured (spec "Three groups"); one source with the PDFs. */
export const GROUPS = WIRED_GROUPS;

export const V2_RESULTS = {
  // One source with the PDFs (supabase/functions/_shared/wired-v2-copy.ts).
  headline: V2_HEADLINE,
  headlineBlend: V2_HEADLINE_BLEND,
  isThisHeading: "Is this {name}?",
  sideLine: "A {wiring} with a {side} side",
  askingHeading: "What {name} is quietly asking",
  needsHeading: "What {name} needs to hear from you",
  hardDayHeading: "On a hard day",
  wiredLikeHeading: "Wired like {name}",
} as const;

export const DEEPER: Record<Domain, { isThis: string; asking: string; hardDay: string; needs: string; wiredLike: string }> = {
  storyteller: {
    isThis: "{name} narrates life. You hear about the dream, the bug on the porch and the plot of the book, all before breakfast. Tell them a story once and they tell it back better, with voices. Hand them a pencil and you get a comic. Quiet house? They're probably reading somewhere they shouldn't be.",
    asking: "\"Will you listen to my story?\"",
    hardDay: "Too many worksheets and no one to tell. A Storyteller with no listener can get louder, argue every point, or go flat. Usually what they need is an audience, not a lecture.",
    needs: "\"I love hearing how you see things. Tell me more.\"",
    wiredLike: "Louisa May Alcott was taught at home, and her parents read the journal she kept as a girl. She grew up to write Little Women.",
  },
  organizer: {
    isThis: "{name} wants to know the rules, and then the reason for the rules. They notice when the schedule changes, count the steps, and catch the mistake in your math. Give them a mess and they'll find the pattern. Give them a puzzle and you won't see them for an hour.",
    asking: "\"Does this make sense, and can I count on it?\"",
    hardDay: "Unclear plans, changed rules, or 'because I said so.' An Organizer who can't see the why may push back or dig in. A short reason and a clear plan usually settle it.",
    needs: "\"Your careful thinking is a gift. Help me figure this out.\"",
    wiredLike: "Blaise Pascal was taught at home by his father. Before he was twenty, he built a calculating machine to help with his father's tax work.",
  },
  designer: {
    isThis: "{name} sees it before they say it. They draw in the margins, build what they imagine, and remember exactly where you left the keys. They'd rather see a map than hear directions. Rearranging their room is a hobby, and their Lego builds stopped following the box a long time ago.",
    asking: "\"Can I show you instead of tell you?\"",
    hardDay: "Page after page of words with nothing to look at. A Designer stuck in plain text may drift off or doodle through the whole lesson. A picture, a diagram, or a pencil in hand often brings them right back.",
    needs: "\"I love the way you see things. Draw it for me.\"",
    wiredLike: "Andrew Wyeth was schooled at home because of poor health, and his father was his only art teacher. He became one of America's best-known painters.",
  },
  maker: {
    isThis: "{name} learns by doing. They've taken apart something you wanted to keep, and a lesson that could have been an experiment feels like forever. Their hands are always busy: cooking, building, fixing, climbing. Show them once and they want to try it themselves.",
    asking: "\"Can I try it myself?\"",
    hardDay: "Too much sitting and listening. A Maker held still too long gets wiggly, then frustrated, and it can look like not paying attention. Usually they need to move or hold something, not try harder.",
    needs: "\"Your hands are a gift from God. Show me what you made.\"",
    wiredLike: "Tim Tebow was homeschooled, and a 1996 Florida law let him play football for a local high school. He won the Heisman Trophy in 2007.",
  },
  psalmist: {
    isThis: "{name} hums while they work, drums on the table, and knows every word after one listen. They hear the bird you missed. Set something to a tune and they'll remember it for years. Music changes their whole mood, and often yours.",
    asking: "\"Can you hear it too?\"",
    hardDay: "Noise, chaos, or a day with no music in it. A Psalmist feels things deeply, and a jangled room can jangle them. Quiet, or the right song, often brings them back to steady.",
    needs: "\"Your song blesses this house. Sing it again.\"",
    wiredLike: "Wolfgang Amadeus Mozart's only teacher was his father. He was writing music while he was still a small boy.",
  },
  connector: {
    isThis: "{name} notices who's sad, who's left out, and who's new. They make a friend in the checkout line. Learning is better with someone beside them, and they'll happily teach a younger sibling what they just learned. At co-op, they know everyone's name by the second week.",
    asking: "\"Are we in this together?\"",
    hardDay: "Too much time alone, or tension in the house. A Connector feels other people's moods, and when the people around them are off, so are they. Time together, even ten minutes, often fills them back up.",
    needs: "\"You make people feel loved. I see how you care.\"",
    wiredLike: "Fred Rogers' grandfather told him he had made the day special just by being himself. As Mister Rogers, he spent his life telling children the same thing.",
  },
  ponderer: {
    isThis: "{name} thinks first and talks later. At dinner, out of nowhere, comes a deep question they've clearly been chewing on for days. They need a quiet corner and time before they answer. They know their own mind, and once they've thought it through, they mean it.",
    asking: "\"Can I have a minute to think?\"",
    hardDay: "Rushed answers, a loud house, and no time alone. A Ponderer pushed to answer right now may shut down or say 'I don't know.' Give them space and they usually come back with more than you asked for.",
    needs: "\"Take your time. I want to know what you really think.\"",
    wiredLike: "C.S. Lewis was tutored at home until he was nine and spent his boyhood surrounded by books. He grew up to write The Chronicles of Narnia.",
  },
  cultivator: {
    isThis: "{name} brings the outdoors in: rocks in pockets, bugs in jars, a leaf they need you to name. They notice the first robin and the weather turning before you do. Pets, gardens and creek days are where they come alive. Ask what's growing in the yard and they'll know.",
    asking: "\"Can we go outside?\"",
    hardDay: "Too many days indoors. A Cultivator kept inside can get restless and cranky. A walk, a window, or something alive to care for usually resets the whole day.",
    needs: "\"You notice the world God made. Show me what you found.\"",
    wiredLike: "George Washington Carver was born into slavery. As a boy he was called the Plant Doctor for nursing sick plants back to health, and he grew up to be a scientist who helped farmers renew worn-out soil.",
  },
  seeker: {
    isThis: "{name} asks the questions that stop you in the kitchen. Where is heaven? Why did God make mosquitoes? Was that character right? They want the why behind everything, especially the big things. One Bible story can lead to an hour of questions, and you love it, even when you don't have the answer.",
    asking: "\"What's true, and why does it matter?\"",
    hardDay: "Being told 'that's just how it is.' A Seeker whose questions get brushed off may stop asking, or keep pushing harder. 'Great question, let's look together' goes a long way.",
    needs: "\"Your questions are welcome here. God welcomes them too.\"",
    wiredLike: "John Wesley's mother, Susanna, spent an evening alone with each of her children every week. He grew up to preach across England and start the Methodist movement.",
  },
};

// ── DRAFT screen words (not on a review page yet: shown word for word on her go tap) ──
export const V2_RESULTS_DRAFT = {
  wheelHeading: "{name}'s wiring wheel",
  shareHeading: "Share {name}'s wiring",
  shareLine: "A picture with {name}'s nickname and wiring, nothing else. It saves to your device; we send it nowhere.",
  shareButton: "Save the picture",
  copyLink: "Copy the quiz link",
  copied: "Link copied",
  cardFooter: WIRED_IS_PUBLIC ? "edeninstitute.health/wired" : "edeninstitute.health/wired/pilot",
} as const;

/**
 * The link a parent shares with the card (eden-link-tagging hard gate; the approved tester-link pattern,
 * Wired_Quiz_Pilot_Pieces.md section 3, while testers are recruited). utm_source "results_share" is NEW (not in the
 * source list): on the go tap. Once the quiz is open to everyone (WIRED_IS_PUBLIC) the card and the link are /wired.
 */
export const SHARE_LINK = WIRED_IS_PUBLIC
  ? "https://edeninstitute.health/wired?utm_source=results_share&utm_medium=referral&utm_campaign=learner_quiz&utm_content=share_card"
  : "https://edeninstitute.health/wired/pilot?utm_source=results_share&utm_medium=referral&utm_campaign=learner_quiz_pilot&utm_content=share_card";

// ── [Nickname]'s turn (grades 3-5, spec item 6) ──
/** APPROVED 12/9 19:12 CT (review page 2, privacy card): the line under the child's-turn button. */
export const KID_PRIVACY_LINE = "You read the choices aloud and tap what {name} picks, on your own device. We save only those taps with your family's results, the same way we save yours.";
/** The spec's own words (Wired_Quiz_v2_Redesign.md items 6 + 7); on her go tap with the other screen words. */
export const KID_TURN = {
  button: "Want to hear what {name} says?",
  youSee: "What you see",
  kidSays: "What {name} says",
} as const;
/** DRAFT screen words (on her go tap). */
export const KID_TURN_DRAFT = {
  intro: "Read each one aloud to {name}, then tap what {name} picks.",
  couldNotSave: "We could not save {name}'s picks. Please check your connection and try again.",
} as const;
