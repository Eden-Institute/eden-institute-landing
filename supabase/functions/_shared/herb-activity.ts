// supabase/functions/_shared/herb-activity.ts
//
// The weekly herb activity (growth plan step 2 for the Biblically Rooted Nature Study group; Camila's go 2026-12-23).
// One kitchen-cupboard plant each Monday at 8 AM Central, the same plant the group gets that week. This file is the
// single list of the twelve weeks and of the approved words, read by:
//   - resend-waitlist (the "You're in" welcome),
//   - the sign-up box and the weekly pages (web/components/HerbActivitySignup.astro, web/pages/herb-activity/),
//   - the script that renders each Monday's email for list-send.
// No imports on purpose: the web build and Deno both read it.
//
// WORDS (Camila, Lane 2 tap 2026-12-23 16:22, "Use as written"): the box, the welcome and the Monday subject below.
// Each week's `opening`, `pages` and `need` lines are that Monday's group post, word for word (approved by her in the
// NS lane the same day; the post's last line, "tell us in the comments", is left out of the email on purpose).
// No em dashes anywhere.

export const HERB_FUNNEL = 'herb_activity';
/** waitlist_signups.source for the box, wherever it sits. */
export const HERB_SOURCE = 'herb_activity_signup';

/** The box stays hidden until this minute (her tap "Turn on Mon 12/28"): Mon 2026-12-28 8:00 AM Central. Before it,
 *  "Your first herb activity arrives Monday morning" would not be true: week 1 goes out Mon 2027-01-04. */
export const HERB_SIGNUP_OPENS_AT = '2026-12-28T14:00:00Z';

export const HERB_BOX = {
  headline: 'Get the herb activity by email every week',
  line: 'One kitchen-cupboard plant each Monday: a Scripture to read together, one simple hands-on activity and a notebook page for your child. Free.',
  button: 'Send it to me',
  done: "You're in. Your first herb activity arrives Monday morning.",
} as const;

export const HERB_WELCOME = {
  subject: "You're in: your herb activity comes Monday",
  thanks: 'Thank you for signing up. Every Monday morning I will send you one herb activity. It is two pages to print: a plant from your kitchen cupboard, a Scripture to read together, one simple activity and a notebook page for your child.',
  groupLead: 'Want to see what other families make?',
  groupLink: 'Join the free nature study group.',
  closing: 'In Him,',
  name: 'Camila',
} as const;

/** The group's NUMBER link (same as NATURE_STUDY_GROUP_URL in free-week-lessons.ts and src/lib/navLinks.ts; a test keeps them equal). */
export const HERB_GROUP_URL = 'https://www.facebook.com/groups/1829109941797061';

export const HERB_OPEN_BUTTON = "Open this week's activity";
export const HERB_PAGE_BASE = 'https://edeninstitute.health/herb-activity';

export interface HerbWeek {
  week: number;
  plant: string;
  slug: string;
  /** The Monday it goes out (Central date). */
  monday: string;
  opening: string;
  pages: string;
  need: string;
}

export const HERB_WEEKS: readonly HerbWeek[] = [
  {
    week: 1, plant: 'Peppermint', slug: 'peppermint', monday: '2027-01-04',
    opening: 'Happy Monday, friends! Our first weekly herb activity is here: PEPPERMINT. 🌿',
    pages: "It is two pages to print. Page 1 is for you: meet the plant, find mint in your Bible (Matthew 23:23), and one simple activity, watching a mint sprig grow roots in a glass of water. Page 2 is your child's notebook page.",
    need: 'All you need is a few sprigs of fresh mint from the grocery store, or a peppermint tea bag.',
  },
  {
    week: 2, plant: 'Rosemary', slug: 'rosemary', monday: '2027-01-11',
    opening: "Happy Monday, friends! This week's herb activity is ROSEMARY. 🌿",
    pages: "It is two pages to print. Page 1 is for you: meet the plant, read Deuteronomy 8:3 together, and one simple activity, the kitchen leaf lineup. Your child lines up a rosemary leaf beside other leaves from your kitchen, measures them, and sorts them into stiff and soft. Page 2 is your child's notebook page.",
    need: 'All you need is a fresh rosemary sprig from the grocery store, or the dried rosemary in your spice jar.',
  },
  {
    week: 3, plant: 'Cinnamon', slug: 'cinnamon', monday: '2027-01-18',
    opening: "Happy Monday, friends! This week's herb activity is CINNAMON. 🌿",
    pages: "It is two pages to print. Page 1 is for you: meet the plant, find cinnamon in your Bible (Exodus 30:23), and one simple activity, meet two barks. Your child looks closely at a cinnamon stick, then makes a crayon rubbing of a tree outside and compares the two. Page 2 is your child's notebook page.",
    need: 'All you need is a cinnamon stick from the spice aisle, a crayon and a tree.',
  },
  {
    week: 4, plant: 'Thyme', slug: 'thyme', monday: '2027-01-25',
    opening: "Happy Monday, friends! This week's herb activity is THYME. 🌿",
    pages: "It is two pages to print. Page 1 is for you: meet the plant, read Genesis 2:3 together, and one simple activity, how many thyme leaves make an inch? Your child sorts dried thyme, sets a leaf beside a grain of rice, and lines the leaves up along a ruler to count. Page 2 is your child's notebook page.",
    need: 'All you need is dried thyme from the spice cupboard, a ruler and one grain of rice.',
  },
  {
    week: 5, plant: 'Garlic', slug: 'garlic', monday: '2027-02-01',
    opening: "Happy Monday, friends! This week's herb activity is GARLIC. 🌿",
    pages: "It is two pages to print. Page 1 is for you: meet the plant, find garlic in your Bible (Numbers 11:5), and one simple activity, garlic and onion side by side. Your child compares the two by size, weight, roots, crackly skin and smell. Page 2 is your child's notebook page.",
    need: 'All you need is one whole garlic bulb, one onion and a bright window.',
  },
  {
    week: 6, plant: 'Chamomile', slug: 'chamomile', monday: '2027-02-08',
    opening: "Happy Monday, friends! This week's herb activity is CHAMOMILE. 🌿",
    pages: "It is two pages to print. Page 1 is for you: meet the plant, read Genesis 1:29 together, and one simple activity, what is inside a chamomile tea bag? Your child tears one open dry, sorts the bits by color, and compares it with another tea. Page 2 is your child's notebook page.",
    need: 'All you need is one chamomile tea bag, one tea bag of any other kind and a white plate.',
  },
  {
    week: 7, plant: 'Oregano', slug: 'oregano', monday: '2027-02-15',
    opening: "Happy Monday, friends! This week's herb activity is OREGANO. 🌿",
    pages: "It is two pages to print. Page 1 is for you: meet the plant, read Ecclesiastes 4:12 together, and one simple activity, the closed-eyes smell game. Your child learns the smell of three dried herbs, then guesses the oregano with eyes closed. Page 2 is your child's notebook page.",
    need: 'All you need is dried oregano, two other dried herbs from the spice cupboard and three small cups.',
  },
  {
    week: 8, plant: 'Fennel', slug: 'fennel', monday: '2027-02-22',
    opening: "Happy Monday, friends! This week's herb activity is FENNEL. 🌿",
    pages: "It is two pages to print. Page 1 is for you: meet the plant, read Proverbs 20:12 together, and one simple activity, seed detective. Your child looks closely at fennel seed beside other seeds from the cupboard, then picks the fennel back out of a mixed pile. Page 2 is your child's notebook page.",
    need: 'All you need is fennel seed from the spice aisle, two other seeds or grains and a white plate.',
  },
  {
    week: 9, plant: 'Lavender', slug: 'lavender', monday: '2027-03-01',
    opening: "Happy Monday, friends! This week's herb activity is LAVENDER. 🌿",
    pages: "It is two pages to print. Page 1 is for you: meet the plant, read Psalm 139:14 together, and one simple activity, sort and count a spoonful of lavender. Your child sorts it into piles, lines up ten buds along a ruler, and draws one bud up close. Page 2 is your child's notebook page.",
    need: 'All you need is a spoonful of dried culinary lavender, or one lavender tea bag, a white plate and a ruler.',
  },
  {
    week: 10, plant: 'Turmeric', slug: 'turmeric', monday: '2027-03-08',
    opening: "Happy Monday, friends! This week's herb activity is TURMERIC. 🌿",
    pages: "It is two pages to print. Page 1 is for you: meet the plant, read Colossians 3:23 together, and one simple activity, which spice leaves the brightest line? Your child draws a wet line with turmeric and two other spices, lets them dry, and compares. Page 2 is your child's notebook page.",
    need: 'All you need is ground turmeric, two other spices, white paper and cotton swabs. Turmeric stains, so grab an old shirt and cover the table.',
  },
  {
    week: 11, plant: 'Hibiscus', slug: 'hibiscus', monday: '2027-03-15',
    opening: "Happy Monday, friends! This week's herb activity is HIBISCUS. 🌿",
    pages: "It is two pages to print. Page 1 is for you: meet the plant, read Revelation 22:2 together, and one simple activity, make ruby marks with a hibiscus tea bag. Your child compares hibiscus tea with plain tea, adds three drops of cool water to each, and sees what mark each one leaves. Page 2 is your child's notebook page.",
    need: 'All you need is a hibiscus tea bag (many red berry teas list hibiscus first on the box), one plain black tea bag and white paper. Hibiscus stains, so wear an apron.',
  },
  {
    week: 12, plant: 'Dandelion', slug: 'dandelion', monday: '2027-03-22',
    opening: "Happy Monday, friends! This week's herb activity is DANDELION. 🌿",
    pages: "It is two pages to print. Page 1 is for you: meet the plant, read Proverbs 4:26 together, and one simple activity, a lion's tooth leaf hunt. Your child picks five leaves, lines them up by length, counts the teeth, and makes a crayon leaf rubbing. Page 2 is your child's notebook page.",
    need: 'All you need is a dandelion from a yard that nobody has sprayed, a ruler and a crayon.',
  },
];

export const herbSubject = (w: HerbWeek) => `This week's herb activity: ${w.plant}`;
/** The page the Monday email's button opens. Never a raw file: a mail app's little browser shows a blank screen. */
export const herbPageUrl = (w: HerbWeek) => `${HERB_PAGE_BASE}/${w.slug}`;
/** Where the two-page file is served from. The path holds no "freebies" and no "week-1": clicks on those count as
 *  "used the free week" in public.broadcast_audience. */
export const herbFilePath = (w: HerbWeek) => `/herb-activity/files/${w.slug}-herb-activity.pdf`;
export const herbSaveAs = (w: HerbWeek) => `Herb Activity - ${w.plant}.pdf`;
