/**
 * /homeschool/<grade>: one page per grade, K through 5. Added 2026-09-25.
 *
 * WHY. Families search by grade ("christian kindergarten science curriculum",
 * "3rd grade homeschool nature study"), and Pinterest's own expansion chips for
 * "christian homeschool curriculum" are "free" and then grade levels. Until now no
 * page on the site answered a grade-level search; /homeschool answers "Eden's Table".
 *
 * COPY RULES (read before editing):
 *  - Every product fact here is already on a live page (/homeschool, /starter,
 *    /starter/seedlings, /freebies, /books, /online-year/sprouts, /online-year/seedlings).
 *    Nothing new is claimed. If a line is not on one of those pages, it does not go here.
 *    (Online Year lines added 2026-12-06, SEO review page 8Nh8kHiWZGNjQmxVWE6A4k item 1.)
 *  - Where a family starts is the founder decision of 2026-09-24, the same rule
 *    BandChooser.astro shows: K-2 Sprouts; 3-5 new to herbs Sprouts; 3-5 who know
 *    the basics Seedlings; children in both, Sprouts together first.
 *  - No em dashes. No health claims. No kit, preorder or credit wording.
 *  - Read-aloud stories are NOT weekly (Sprouts: seven readings across the year).
 *    Never write "a story every week".
 *  - Prices: $249 set + $12 flat shipping, $39 Starter, $39.99 extra notebook.
 *    Change BandChooser.astro and the product pages first, then here.
 */

export type Band = "sprouts" | "seedlings";

export interface GradeFaq {
  q: string;
  a: string;
}

export interface GradePage {
  slug: string;
  /** Short name for breadcrumbs and link lists, e.g. "Kindergarten", "3rd grade". */
  short: string;
  /** In-sentence name, e.g. "kindergarten", "third grade". */
  inSentence: string;
  /** Band this grade belongs to. */
  band: Band;
  title: string;
  description: string;
  h1: string;
  /** First paragraph: answers the search in two sentences. */
  answer: string;
  faq: GradeFaq[];
}

const SPROUTS_OLDER_FAQ: GradeFaq = {
  q: "Should a grades 3-5 child start with Sprouts or Seedlings?",
  a: "If herbs are new to your family, start with Sprouts. Sprouts and Seedlings teach different plants, 36 each, so skipping Sprouts leaves out 36 of the 72 your child would otherwise finish with, and no later year goes back for them. If your child already knows the basics, go straight to Seedlings. Children in both bands learn Sprouts together first, then Seedlings the next year.",
};

const BABYISH_FAQ: GradeFaq = {
  q: "Will an older child find Sprouts babyish?",
  a: "The reading level is K-2. The plant work is not. An older child simply goes further within the same week: longer notebook entries, the botanical drawing done properly, and the harder questions in the Teacher's Guide. They also move faster, so a year of Sprouts often takes an older child considerably less than a year.",
};

const NO_HERBALISM_FAQ: GradeFaq = {
  q: "Do I need to know herbalism to teach it?",
  a: "No. Open the Teacher's Guide on Monday morning and the week is already built. The read-aloud is scripted, the discussion questions are written, the memory verse is chosen, and the kitchen lab tells you exactly which supplies to set on the counter.",
};

const HERBS_FAQ: GradeFaq = {
  q: "Are the herbs included?",
  a: "No. Each week uses a small amount of a common dried herb from your pantry, your garden, or the herb list we keep for families at edeninstitute.health/homeschool/herbs.",
};

// 2026-11-03 (founder interview): Camila's own answers to three questions families search,
// also on /books. Grade science names each page's grade; grades 3-5 add the Seedlings line.
const LEARNING_NEEDS_FAQ: GradeFaq = {
  q: "Will it work for a child with ADHD or dyslexia, or one who is behind?",
  a: "Absolutely. Every week is built around a real plant your child can see, smell and touch, and that hands-on learning gives every child something to hold on to, especially a child who struggles. You read the lesson aloud from the Teacher's Guide, so a child who finds reading hard still does the whole week by drawing, smelling and handling the plant. The core lesson can be short, the extras are optional, and each lesson is written at two depths, so you set the pace for the child in front of you.",
};

const BIBLE_BASED_FAQ: GradeFaq = {
  q: "What makes a science curriculum Bible-based?",
  a: "Most science curriculums point to the wonder of nature and credit it to happenstance, even accident. A science curriculum taught from a biblical worldview starts with the Creator and shows how creation declares the glory of God. God reveals Himself in two ways: through His Word and through His creation. People often think science and faith can't go together, but I think science is more connected to faith than any other subject. It's an opportunity to show children the wonderful God who created everything.",
};

const gradeScienceFaq = (child: string, seedlings: boolean): GradeFaq => ({
  q: `What science should a ${child} learn?`,
  a: "In the elementary years, the most important thing is to nurture your child's sense of wonder and curiosity so they become a lifelong learner. I'm a big believer in using science and social studies to that end, exploring the topics that fascinate them, wherever that may lead. Eden's Table is one place to start: one real plant a week, with botany, plant identification and careful observation, and room to keep going wherever your child's questions lead." + (seedlings ? " In Seedlings, children also write a hypothesis and then test it." : ""),
});

export const GRADE_PAGES: readonly GradePage[] = [
  {
    slug: "kindergarten",
    short: "Kindergarten",
    inSentence: "kindergarten",
    band: "sprouts",
    title: "Online Christian Kindergarten Homeschool Science",
    description:
      "Bible-based kindergarten homeschool science, one plant a week for 36 weeks. Read it online ($149 a year), get the printed books, or try 9 weeks for $39. Week 1 free.",
    h1: "A Christian kindergarten curriculum, online or printed, one plant a week",
    answer:
      "For kindergarten, Eden's Table starts with Sprouts, the K-2 year: 36 plants learned by sight, smell and touch, with kitchen labs, memory songs and Scripture throughout. It is written for readers and pre-readers together, so a child who is not reading yet sits at the same table as an older sibling.",
    faq: [
      // 2026-12-06, SEO review page 8Nh8kHiWZGNjQmxVWE6A4k item 1 ("Use all of it"); facts from /online-year/sprouts.
      {
        q: "Is there an online version for kindergarten?",
        a: "Yes. The Online Year puts all 36 weeks of Sprouts (K-2) online for $149 a year (each sibling $29 a year): 12 months, no shipping, no automatic renewal. It's read online, doesn't download, and can't be shared. Week 1 is free to try first.",
      },
      {
        q: "Does my kindergartner need to read?",
        a: "No. Sprouts is written for readers and pre-readers together. The read-aloud is scripted in the Teacher's Guide, and in the Student Notebook your child draws the plant she just held and records its color, smell, taste and texture.",
      },
      {
        q: "Is it too much for a five year old?",
        a: "Every lesson is written at two depths, so a younger and an older child work the same week at one table, and the enrichment work is deliberately marked optional: complete it if you have time.",
      },
      {
        q: "What subjects does it cover?",
        a: "A single week on a single plant carries Bible, science, language arts, math, art, history, geography, Latin, health, and character, and the Week at a Glance page tells you which day carries which.",
      },
      NO_HERBALISM_FAQ,
      HERBS_FAQ,
      gradeScienceFaq("kindergartner", false),
      BIBLE_BASED_FAQ,
      LEARNING_NEEDS_FAQ,
    ],
  },
  {
    slug: "first-grade",
    short: "1st grade",
    inSentence: "first grade",
    band: "sprouts",
    title: "Online Christian 1st Grade Homeschool Science",
    description:
      "Bible-based first grade homeschool science, one plant a week for 36 weeks. Read it online ($149 a year), get the printed books, or try 9 weeks for $39. Week 1 free.",
    h1: "A Christian first grade curriculum, online or printed, one plant a week",
    answer:
      "For first grade, Eden's Table starts with Sprouts, the K-2 year: one plant a week for 36 weeks, taught through a kitchen lab, memory work, Scripture and a family of read-aloud stories. Every lesson is written at two depths, so a first grader and a younger sibling learn the same plant at one table.",
    faq: [
      // 2026-12-06, SEO review page 8Nh8kHiWZGNjQmxVWE6A4k item 1 ("Use all of it"); facts from /online-year/sprouts.
      {
        q: "Is there an online version for first grade?",
        a: "Yes. The Online Year puts all 36 weeks of Sprouts (K-2) online for $149 a year (each sibling $29 a year): 12 months, no shipping, no automatic renewal. It's read online, doesn't download, and can't be shared. Week 1 is free to try first.",
      },
      {
        q: "Can my first grader and a younger sibling do it together?",
        a: "Yes. Sprouts covers kindergarten through second grade and every lesson is written at two depths, so you teach one week, once, to both children. Teaching more than one child? Add extra Student Notebooks at checkout, $39.99 each.",
      },
      {
        q: "What does my first grader actually do?",
        a: "The Student Notebook is the book your child fills in. She draws the plant she just held, records what it smelled like, and answers questions in her own handwriting, including some that have no answer key.",
      },
      {
        q: "What subjects does it cover?",
        a: "A single week on a single plant carries Bible, science, language arts, math, art, history, geography, Latin, health, and character, and the Week at a Glance page tells you which day carries which.",
      },
      NO_HERBALISM_FAQ,
      HERBS_FAQ,
      gradeScienceFaq("first grader", false),
      BIBLE_BASED_FAQ,
      LEARNING_NEEDS_FAQ,
    ],
  },
  {
    slug: "second-grade",
    short: "2nd grade",
    inSentence: "second grade",
    band: "sprouts",
    title: "Online Christian 2nd Grade Homeschool Science",
    description:
      "Bible-based second grade homeschool science, one plant a week for 36 weeks. Read it online ($149 a year), get the printed books, or try 9 weeks for $39. Week 1 free.",
    h1: "A Christian second grade curriculum, online or printed, one plant a week",
    answer:
      "For second grade, Eden's Table uses Sprouts, the K-2 year: 36 plants in 36 weeks, each one taught through Scripture, a kitchen lab and a write-in notebook. A second grader is the oldest in the Sprouts band, so she goes further within each week and moves on to Seedlings, a different 36 plants, in third grade.",
    faq: [
      // 2026-12-06, SEO review page 8Nh8kHiWZGNjQmxVWE6A4k item 1 ("Use all of it"); facts from /online-year/sprouts.
      {
        q: "Is there an online version for second grade?",
        a: "Yes. The Online Year puts all 36 weeks of Sprouts (K-2) online for $149 a year (each sibling $29 a year): 12 months, no shipping, no automatic renewal. It's read online, doesn't download, and can't be shared. Week 1 is free to try first.",
      },
      {
        q: "Will my second grader be bored?",
        a: "Every lesson is written at two depths. An older child in Sprouts goes further within the same week: longer notebook entries, the botanical drawing done properly, and the harder questions in the Teacher's Guide.",
      },
      {
        q: "What comes after second grade?",
        a: "Seedlings, for grades 3 to 5. It teaches a different 36 plants from Sprouts, with body systems, herb profiles, and a hypothesis your child writes and then tests, so a family who does both finishes with 72.",
      },
      {
        q: "Does it help with record keeping?",
        a: "Yes. The Student Notebook is dated, sequential and in your child's own hand, showing observation, narration, scripture copywork and real measurement across thirty-six weeks.",
      },
      NO_HERBALISM_FAQ,
      HERBS_FAQ,
      gradeScienceFaq("second grader", false),
      BIBLE_BASED_FAQ,
      LEARNING_NEEDS_FAQ,
    ],
  },
  {
    slug: "third-grade",
    short: "3rd grade",
    inSentence: "third grade",
    band: "seedlings",
    title: "Online Christian 3rd Grade Homeschool Science",
    description:
      "Bible-based third grade homeschool science, one plant a week for 36 weeks. Read it online ($149 a year), get the printed books, or try 9 weeks for $39. Week 1 free.",
    h1: "A Christian third grade curriculum, online or printed, one plant a week",
    answer:
      "For third grade, Eden's Table has two ways in. If your child already knows the plant basics, Seedlings, the grades 3-5 year, teaches body systems, herb profiles and a hypothesis tracked across a week; if herbs are new to your family, most start with Sprouts, because its 36 plants are the ones Seedlings builds on.",
    faq: [
      // 2026-12-06, SEO review page 8Nh8kHiWZGNjQmxVWE6A4k item 1 ("Use all of it"); facts from /online-year/seedlings.
      {
        q: "Is there an online version for third grade?",
        a: "Yes. The Online Year puts all 36 weeks of Seedlings (3-5) online for $149 a year (each sibling $29 a year): 12 months, no shipping, no automatic renewal. It's read online, doesn't download, and can't be shared. Week 1 is free to try first.",
      },
      SPROUTS_OLDER_FAQ,
      {
        q: "What does Seedlings add for a third grader?",
        a: "Color, smell, taste and texture at K-2 become measurements, ratios, and a hypothesis at 3-5. Seedlings brings body systems, herb profiles, a hypothesis tracked across a week, and dinner-table questions with real reasoning in them.",
      },
      BABYISH_FAQ,
      NO_HERBALISM_FAQ,
      HERBS_FAQ,
      gradeScienceFaq("third grader", true),
      BIBLE_BASED_FAQ,
      LEARNING_NEEDS_FAQ,
    ],
  },
  {
    slug: "fourth-grade",
    short: "4th grade",
    inSentence: "fourth grade",
    band: "seedlings",
    title: "Online Christian 4th Grade Homeschool Science",
    description:
      "Bible-based fourth grade homeschool science, one plant a week for 36 weeks. Read it online ($149 a year), get the printed books, or try 9 weeks for $39. Week 1 free.",
    h1: "A Christian fourth grade curriculum, online or printed, one plant a week",
    answer:
      "For fourth grade, Eden's Table uses Seedlings, the grades 3-5 year: a different 36 plants, with body systems, herb profiles, a hypothesis your child writes and then tests, and Scripture throughout. If herbs are new to your family, most families still start with Sprouts, because Seedlings builds on its 36 plants.",
    faq: [
      // 2026-12-06, SEO review page 8Nh8kHiWZGNjQmxVWE6A4k item 1 ("Use all of it"); facts from /online-year/seedlings.
      {
        q: "Is there an online version for fourth grade?",
        a: "Yes. The Online Year puts all 36 weeks of Seedlings (3-5) online for $149 a year (each sibling $29 a year): 12 months, no shipping, no automatic renewal. It's read online, doesn't download, and can't be shared. Week 1 is free to try first.",
      },
      SPROUTS_OLDER_FAQ,
      BABYISH_FAQ,
      {
        q: "Can I teach a fourth grader and a younger child together?",
        a: "Yes. Teach Sprouts to everyone together first, then Seedlings the next year. You teach one week, once, to everybody, and the older child simply goes further within it.",
      },
      NO_HERBALISM_FAQ,
      HERBS_FAQ,
      gradeScienceFaq("fourth grader", true),
      BIBLE_BASED_FAQ,
      LEARNING_NEEDS_FAQ,
    ],
  },
  {
    slug: "fifth-grade",
    short: "5th grade",
    inSentence: "fifth grade",
    band: "seedlings",
    title: "Online Christian 5th Grade Homeschool Science",
    description:
      "Bible-based fifth grade homeschool science, one plant a week for 36 weeks. Read it online ($149 a year), get the printed books, or try 9 weeks for $39. Week 1 free.",
    h1: "A Christian fifth grade curriculum, online or printed, one plant a week",
    answer:
      "For fifth grade, Eden's Table uses Seedlings, the grades 3-5 year: 36 plants, one a week, with body systems, herb profiles and dinner-table questions with real reasoning in them, all anchored in Scripture. Cultivators, for grades 6 to 8, is planned for late 2027 and comes back to the same plants at a deeper level.",
    faq: [
      // 2026-12-06, SEO review page 8Nh8kHiWZGNjQmxVWE6A4k item 1 ("Use all of it"); facts from /online-year/seedlings.
      {
        q: "Is there an online version for fifth grade?",
        a: "Yes. The Online Year puts all 36 weeks of Seedlings (3-5) online for $149 a year (each sibling $29 a year): 12 months, no shipping, no automatic renewal. It's read online, doesn't download, and can't be shared. Week 1 is free to try first.",
      },
      SPROUTS_OLDER_FAQ,
      {
        q: "What comes after fifth grade?",
        a: "Cultivators, for grades 6 to 8, planned for late 2027. It is the second pass at the 72 plants from Sprouts and Seedlings, this time through body patterns and terrain. Practitioners, for grades 9 to 12, is planned for 2028.",
      },
      BABYISH_FAQ,
      NO_HERBALISM_FAQ,
      HERBS_FAQ,
      gradeScienceFaq("fifth grader", true),
      BIBLE_BASED_FAQ,
      LEARNING_NEEDS_FAQ,
    ],
  },
];

export const gradePath = (g: GradePage) => `/homeschool/${g.slug}`;
