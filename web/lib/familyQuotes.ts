// web/lib/familyQuotes.ts: the parent and tester quotes Eden may show on its pages.
// Moved here from web/pages/freebies.astro on 2026-11-27 so the buy pages (/starter,
// /starter/seedlings, /books) can show the same permissioned words (landing-page deep dive;
// founder "Yes to all" in chat). ONE list, so a permission change happens in one place.

// Word for word; a cut is marked with an ellipsis. PERMISSION ON FILE for each,
// as of 2026-10-14 (the Testers tab of the Outreach Bible is the record for T-01/T-02):
//   Kati       written, 2026-07-12, website testimonial (T-01). Her own message says
//              "in to"; /homeschool prints "into". Nested quotes are single here.
//   Amanda     written, 2026-07-06, her whole review on the website (T-02). The cut
//              drops her list of "table cards" and "recipes": the card decks left
//              the free week on 2026-09-12, so this page must not promise them.
//   Brooke     founder's word, 2026-09-15 (no written copy on file).
//   Kendria    founder's word, 2026-09-15 (no written copy on file). The cut drops
//              "can't wait until it launches!", which reads stale now.
//   Coralee    founder's word, 2026-10-14 (no written copy on file).
//   Lynn       written, 2026-11-30: "I'd be happy for you to use this as a testimonial!"
//              and "use either my first name or my full name ... include The Roaming
//              Mama" (Testers T-04). She received the six-week sample free, so the
//              line under her quote says so. The cut joins her first and second
//              paragraphs; her full words are in the Testers tab.
// Never add a quote here without a permission line above it.
export interface FamilyQuote {
  quote: string;
  who: string;
}

/**
 * One short line for a page's first screen, cut word for word from the longer quote above it in
 * FAMILY_QUOTES (src/test/firstScreens.test.ts holds that). Same person, same label, same permission.
 * Whole sentences only, so no ellipsis is needed: never trim inside a sentence here.
 * A page that shows one of these leaves that person out of its quote grid, so nobody is quoted twice.
 */
export const HERO_LINES = {
  lynn: "My biggest takeaway, though, was realizing I didn’t have to know everything to teach my children.",
  amanda: "The balance of faith and herb/gardening is perfect, it is a complete lesson and well thought out.",
} as const;

export const FAMILY_QUOTES: FamilyQuote[] = [
  {
    quote: "I just wanted you to see how in to it they are! No complaining and actually asking to do their ‘learning’!!",
    who: "Kati, former nurse and paramedic, whose children did Week 1 in June",
  },
  {
    quote: "We absolutely loved our experience with Eden’s Table! My kiddos enjoyed it … My biggest takeaway, though, was realizing I didn’t have to know everything to teach my children. I didn’t need all the answers; I could learn right alongside them.",
    who: "Lynn Benson, The Roaming Mama, mom of three, who used the free six-week sample",
  },
  {
    quote: "I am a mother who has been homeschooling kids for over 18 years. … The balance of faith and herb/gardening is perfect, it is a complete lesson and well thought out.",
    who: "Amanda, homeschooling 18 years, who reviewed the lessons",
  },
  {
    quote: "Ahhhhhh I just spent the last few hours poring over the free sample you sent us. This curriculum is absolutely fantastic. I cannot wait to buy this in the fall. This will be our kids favourite curriculum to explore.",
    who: "Coralee, who read the free sample cover to cover",
  },
  {
    quote: "This is a beautiful curriculum to start. I've just begun reading our teaching guide.",
    who: "Brooke, Clarksville, TN",
  },
  {
    quote: "…this curriculum truly puts it into bite-size chunks of information while still incorporating incredible vocabulary, concepts, and quality stories.",
    who: "Kendria Scriver, curriculum writer",
  },
];
