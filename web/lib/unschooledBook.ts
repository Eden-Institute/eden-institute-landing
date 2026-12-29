// Unschooled by Design, Camila's second book: the coming-soon page (/unschooled-by-design) and its free
// Introduction sign-up (2026-11-28, founder taps: "Free Introduction", cover on the page).
//
// COPY. Nothing here is new wording unless marked. The headline, the three paragraphs and the four "In this book
// you'll" lines are the back cover Camila approved 2026-11-21 (review page v31). Title and subtitle are the title
// page she approved 2026-11-23. The author line is her approved About the Author. Chapter titles are the
// manuscript's own headings. The nine wirings with their Bible example and household name are the Part 2 chapters
// (examples approved 2026-11-19). The "teaser" is the Introduction's opening, word for word.
//
// The book is NOT on sale: no price, no buy button, no date beyond "2027" (on sale by 2027-05-01, maybe sooner;
// founder 2026-11-20). Editions: a 6x9 paperback printed by Lulu and a PDF, sold only on this site (decided 11/18).
//
// The sign-up opens the shared WaitlistModal (WaitlistController) with source `unschooled_intro`; resend-waitlist
// sends the Introduction email (buildUnschooledIntroEmail), whose button opens /unschooled-by-design/introduction.
// The same source is the launch-day list: everyone who asked for the Introduction gets the launch email.

export const UBD = {
  title: "Unschooled by Design",
  subtitle: "How to Build an Education Around the Child God Gave You",
  author: "Camila Johnson, M.Ed.",
  coming: "Coming in 2027",
  editions: "Paperback and PDF, sold only here",
  path: "/unschooled-by-design",
  introPath: "/unschooled-by-design/introduction",
  cover: "/books/unschooled-by-design-cover.webp",
} as const;

export const UBD_SOURCE = "unschooled_intro";

/** Back cover, approved 2026-11-21. */
export const UBD_HEADLINE = "Your child was not made to fit a curriculum.";
export const UBD_BACK_COVER = [
  "Most of us were schooled the same way: same grade, same pace, same test. Then we brought that model home without even noticing.",
  "Unschooled by Design flips the order. Instead of starting with a scope and sequence, you start with the child God put in your home.",
  "I spent twelve years teaching in a system that was never built around the child. Now I homeschool, and I still plan backwards, the way teachers are trained to. The difference is that the finish line isn't a test anymore. It's the child God designed.",
];
export const UBD_YOULL = [
  "meet the nine ways God wires a child, from the Storyteller to the Seeker, each with a Bible example and a household name",
  "learn four simple steps to plan from your child, not from a test or a curriculum",
  "find out which kids most curricula forget, and how to fill the gap at home",
  "keep what unschoolers get right, and add a plan",
];
export const UBD_CLOSER =
  "It's grounded in Scripture and honest about the research. And it asks a question I can't stop asking: how many more Mozarts would we have?";

/** The Introduction's four steps, word for word (bold lead only). */
export const UBD_STEPS = [
  ["Start with who your child is.", "Learn how this particular child is wired: the strongest wirings, and the quieter ones still growing."],
  ["Pick the goal for this child.", "Decide who this child is being formed to become, in character, in competence and in calling."],
  ["Decide how you'll know.", "Before you start, choose what you would accept as evidence of growth, so the pacing guide is not the one keeping score."],
  ["Then choose the lessons and the curriculum.", "Only now do you choose the materials, methods, pace and order. Curriculum becomes a tool you pick up for a purpose, not a master you serve."],
] as const;

/** Part 2: [wiring, Bible example, household name], Chapters 5 to 13. */
export const UBD_WIRINGS = [
  ["The Storyteller", "Luke", "Louisa May Alcott"],
  ["The Organizer", "Joseph", "Blaise Pascal"],
  ["The Designer", "Noah", "Andrew Wyeth"],
  ["The Maker", "Bezalel", "Tim Tebow"],
  ["The Psalmist", "David", "Mozart"],
  ["The Connector", "Barnabas", "Fred Rogers"],
  ["The Ponderer", "Mary", "C.S. Lewis"],
  ["The Cultivator", "Adam and Solomon", "George Washington Carver"],
  ["The Seeker", "Samuel", "John Wesley"],
] as const;

/** The manuscript's parts and chapter headings. */
export const UBD_PARTS = [
  {
    name: "Part 1 · Why School Misses the Child",
    chapters: [
      "The Mouth of the South",
      "The Goal Was the Test, Never the Child",
      "Cursive, Slope-Intercept, and Other Things We Cried Over",
      "Judge a Fish by Its Ability to Climb a Tree",
    ],
  },
  {
    name: "Part 2 · How God Wires a Child",
    chapters: ["The Storyteller", "The Organizer", "The Designer", "The Maker", "The Psalmist", "The Connector", "The Ponderer", "The Cultivator", "The Seeker"],
  },
  {
    name: "Part 3 · Unschooled by Design",
    chapters: ["Find Your Child's Wiring", "Start With the Child", "The Kids the Curriculum Forgot", "How Many More Mozarts?"],
  },
] as const;

/** The Introduction's first lines, word for word. */
export const UBD_TEASER = [
  "Picture a Tuesday in October. The curriculum is open on the kitchen table to lesson 34. The pacing guide says you should be on lesson 41.",
  "Your son is under the table. He has been there for twenty minutes, building a pulley out of string and the dog's leash, and he can explain exactly how it works. He just can't tell you what was on page 112.",
  "You look at the pacing guide. You look at your son. And a quiet voice asks the question most of us never say out loud: What is wrong with him?",
  "This book asks a better question.",
];

/** About the Author, approved 2026-11-23. */
export const UBD_AUTHOR =
  "Camila Johnson is a credentialed educator (M.Ed.) and homeschool mother with over twenty years of experience as an educator, twelve of them in the public school system. She is the creator of Eden's Table, a Bible-rooted herbalism curriculum for grades K-5, and the author of Back to Eden: A Biblical Foundation for Herbal Healing. She lives and works in Clarksville, Tennessee.";

/** The pop-up wording (NEW copy for this page, shown to Camila on the preview). */
export const UBD_INTRO_ATTRS = {
  "data-waitlist-source": UBD_SOURCE,
  "data-waitlist-title": "Read the Introduction free",
  "data-waitlist-subtitle":
    "The Introduction to Unschooled by Design comes to your inbox right away, and you'll be the first to know the day the book is ready.",
  "data-waitlist-submit-label": "Send me the Introduction",
  "data-waitlist-success-message": "Check your inbox",
  "data-waitlist-success-subtitle":
    "The Introduction is on its way now. I'll email you again the day the book is ready.",
  "data-waitlist-cta-href": "https://edeninstitute.health/unschooled-by-design/introduction",
  "data-waitlist-cta-label": "Start reading now",
  "data-waitlist-cta-blurb": "Can't wait for the email? The Introduction is right here.",
} as const;

/** FAQ (NEW copy, built only from the facts above and the Introduction's own lines). */
export const UBD_FAQ = [
  ["When does the book come out?", "In 2027. Ask for the free Introduction and you're on the list: I'll email you the day it's ready."],
  ["How can I get it?", "As a 6 x 9 paperback printed to order and mailed to you, or as a PDF. It's sold only here on edeninstitute.health, not on Amazon."],
  ["Is this a book about unschooling?", "Not the kind with no curriculum at all. It keeps what unschoolers get right, that a child's curiosity is worth following, and adds a plan."],
  ["My kids are still in school. Is it for me?", "Yes. If your child is still in a classroom while you wonder whether there is another way, this book was written for you too."],
  ["Is it a test or a learning-styles book?", "No. The wirings aren't a score, a label or a box; they describe what your child reaches for right now, and children grow. Every child still needs to read, write and do math; the wiring changes the door, not the destination."],
] as const;
