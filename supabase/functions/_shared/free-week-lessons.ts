// supabase/functions/_shared/free-week-lessons.ts
//
// Free-week daily lesson emails (founder-approved 2026-11-19 22:47 CT).
//
// A free-week sign-up gets one short email a day on Days 2 to 6, each handing that
// day's Week 1 lesson with ONE button to the band's Week 1 page:
//   Day 2 = Lesson 1, Day 3 = Lesson 2, ... Day 6 = Lesson 5.
// Day 1 is the next-morning note (magnet position 1, _shared/next-morning.ts).
//
// Queue positions (public.magnet_email_queue.sequence_position): 11-15 = Lessons 1-5.
// Why 11-15 and not the free-looking numbers:
//   - 1, 2 and 8 are live (next-morning note, Day 7 check-in, Day 10 Starter note).
//   - 3-7 are the DORMANT Week 3-7 builders. MAGNET_CHAIN_NEXT {3:4,4:5,5:6,6:7} in
//     nurture-emails would chain the old Week 4-7 tail off any of them, and positions
//     3-7 are deduped as band-agnostic. Reusing them would wake that machinery.
//   - 9 and 10 would sit between the live 8 and the lessons and invite the next
//     builder to "fill the gap"; 11-15 reads as its own block (10 + lesson number).
//   - The table has no CHECK constraint on sequence_position (migration
//     20260603040000_magnet_email_queue.sql), so no migration is needed. 13-17 mean
//     something else only in public.launch_email_queue, a different table.
//
// Send time: lesson k goes at 8:00 AM Central on the k-th Central calendar day after
// the next-morning note's day (centralWallTimeToUtc, so daylight saving is exact).
// Both-band families: the second band's copy of each lesson goes 2 days after the
// first band's, the same send-time rule positions 1, 2 and 8 get (nurture-emails).
// Families who already own the band still get these: they are free lessons, not a
// sale, so the Day 10 owner skip (position 8) does not apply.
//
// Look: the plain note shell of the next-morning note (buildFreeWeekNextMorningEmail in
// nurture-emails): Arial body, signed "Camila", same footer and {{UNSUB_URL}}, plus one
// forest-and-gold button. The button URL is hand-tagged, so tagEmailHtml leaves it as
// written. Copy is verbatim from the founder's approval; no em dashes.

import { centralParts, centralWallTimeToUtc, NEXT_MORNING_HOUR_CENTRAL, nextMorningSendAt } from './next-morning.ts';

export type FreeWeekBand = 'sprouts' | 'seedlings';
export type LessonNumber = 1 | 2 | 3 | 4 | 5;

export const FREE_WEEK_LESSON_NUMBERS: readonly LessonNumber[] = [1, 2, 3, 4, 5];
export const FREE_WEEK_LESSON_POSITION_OFFSET = 10;
/** magnet_email_queue positions 11-15 = Lessons 1-5. */
export const FREE_WEEK_LESSON_POSITIONS: readonly number[] = FREE_WEEK_LESSON_NUMBERS.map((k) => k + FREE_WEEK_LESSON_POSITION_OFFSET);

/**
 * Band-specific free-week steps a both-band family gets once per band, with the second
 * band's copy held to BAND_SPACING_MS after the first band's sent_at (nurture-emails,
 * at send time): the next-morning note (1), Day 7 check-in (2), Day 10 Starter note (8),
 * the five lessons (11-15) and, since 2026-12-16, the Day 30 "start week" note (16).
 */
export const FREE_WEEK_BAND_SPACED_POSITIONS: ReadonlySet<number> = new Set<number>([1, 2, 8, ...FREE_WEEK_LESSON_POSITIONS, 16]);
export const BAND_SPACING_MS = 2 * 24 * 60 * 60 * 1000;

/**
 * PostgREST `order` for the magnet drain (nurture-emails drainMagnetQueue). A both-band
 * family's two copies of a lesson share one scheduled_for, and the spacing rule sends
 * whichever copy the drain reads FIRST and holds the other 2 days. With only
 * `scheduled_for.asc`, Postgres may return those ties in either order, and a flip between
 * two days sends the second band's lessons out of order (e.g. Lesson 3 before Lesson 1, or
 * two lessons on one morning). A fixed tie-break makes the same band go first every day.
 * `band.desc` = Sprouts first, which matches the order the drain has used so far (rows are
 * created Sprouts first), so switching to it mid-week changes nothing for families already
 * part-way through. Area 6 audit, 2026-11-20.
 */
export const MAGNET_DRAIN_ORDER = 'scheduled_for.asc,band.desc,id.asc';

export function lessonPosition(k: LessonNumber): number {
  return k + FREE_WEEK_LESSON_POSITION_OFFSET;
}

/** The lesson number (1-5) a queue position carries, or null if it is not a lesson. */
export function lessonNumberForPosition(pos: number): LessonNumber | null {
  const k = pos - FREE_WEEK_LESSON_POSITION_OFFSET;
  return (FREE_WEEK_LESSON_NUMBERS as readonly number[]).includes(k) ? (k as LessonNumber) : null;
}

export function isFreeWeekLessonPosition(pos: number): boolean {
  return lessonNumberForPosition(pos) !== null;
}

/** Engagement email_key (Resend tag; dashboard label in EmailEngagementTab). */
export function freeWeekLessonEmailKey(band: FreeWeekBand, k: LessonNumber): string {
  return `magnet_lesson_${k}_${band}`;
}

/** The one button's URL, as a raw URL (an href writes each & as &amp;). */
export function freeWeekLessonUrl(band: FreeWeekBand, k: LessonNumber): string {
  return `https://edeninstitute.health/freebies/${band}-week-1?utm_source=email&utm_medium=nurture&utm_campaign=free_week_1&utm_content=lesson_${k}`;
}

/** Lesson k's send time: 8 AM Central, k Central days after the next-morning note's day. */
export function freeWeekLessonSendAt(nextMorningMs: number, k: LessonNumber): number {
  const { y, m, d } = centralParts(nextMorningMs);
  return centralWallTimeToUtc(y, m, d + k, NEXT_MORNING_HOUR_CENTRAL);
}

/**
 * Day 30 "start week" note (Lane 1, 2026-12-16, founder "Build it + test-send"): magnet_email_queue position 16.
 * Why: in the 30 days to 12/16 the free-week emails carried 569 Starter asks on Days 2 to 10 for 1 click and 0 sales,
 * while 6 of the 7 purchases free-week families ever made came 36 to 118 days after sign-up, at a natural start. One
 * note at about Day 30 meets them there. 16 is the next free number after the lesson block (11-15); 3-7 stay dormant.
 * Never sent to an owner or a buyer, nor to the Nov/Dec 2026 families around the Jan 3 fresh-start email
 * (nurture-emails, at send time).
 */
export const FREE_WEEK_START_WEEK_POSITION = 16;

/**
 * The January fresh-start Broadcast (Resend 13665343, scheduled 2027-01-04T01:30:00Z = Sun Jan 3, 7:30 PM CT; audience
 * 'freshstart_2027' in public.broadcast_audience, migration 20261206183300) goes to the Nov + Dec 2026 free-week families.
 * Its cohort is the same as there: a magnet_email_queue row created from Nov 1 to Dec 31 2026, Central. While a Day 30
 * note would land within 7 days either side of that email, a cohort family gets the Jan 3 email instead (nurture-emails).
 */
export const FRESHSTART_2027 = {
  cohortFromIso: '2026-11-01T05:00:00Z', // 2026-11-01 00:00 CDT
  cohortToIso: '2027-01-01T06:00:00Z', // 2027-01-01 00:00 CST (exclusive)
  windowFromMs: Date.parse('2026-12-28T01:30:00Z'),
  windowToMs: Date.parse('2027-01-11T01:30:00Z'), // exclusive
} as const;

/** True while a Day 30 note sent at `nowMs` would land within 7 days either side of the Jan 3 fresh-start email. */
export function freshStart2027WindowOpen(nowMs: number): boolean {
  return nowMs >= FRESHSTART_2027.windowFromMs && nowMs < FRESHSTART_2027.windowToMs;
}

/** Day 30's send time: 8 AM Central on the Central day 29 days after the next-morning note's day (Day 1). */
export function freeWeekStartWeekSendAt(nextMorningMs: number): number {
  const { y, m, d } = centralParts(nextMorningMs);
  return centralWallTimeToUtc(y, m, d + 29, NEXT_MORNING_HOUR_CENTRAL);
}

/** Positions and send times of all five lessons for a sign-up at `signupMs`. */
export function freeWeekLessonSchedule(signupMs: number): { sequence_position: number; at: number }[] {
  const nextMorning = nextMorningSendAt(signupMs);
  return FREE_WEEK_LESSON_NUMBERS.map((k) => ({ sequence_position: lessonPosition(k), at: freeWeekLessonSendAt(nextMorning, k) }));
}

// ── One next step per free-week email (Lane 1, 2026-12-06, ROI review) ──────────────────────
// 30 days to 12/6: the 5 lesson emails drew 0 buy clicks and the free-week emails named the Online Year 0 times,
// while 100 November Facebook families opened them well. Each email keeps its lesson word for word and ends
// with ONE P.S. pointing to ONE thing: the $39 Starter, the Online Year, or paying with ESA money (founder
// review page QCHDmDjsyVXp69pmNt3hAj). Every date in a P.S. is worked out from the moment it is built (the send
// time), never a made-up deadline:
//   - Starter: the next Monday after the send day, or after Christmas the first Monday of January;
//   - Online Year: the month 12 months on, since a license runs 12 months from the day it is bought;
//   - ESA: "between now and April" only from December to April, when state application windows are open
//     (TX Dec 8-Mar 4, TN Jan 12-29, AL Jan 4-Mar 31, NC Feb 1, FL renewals Feb 1-Apr 30); no state is named,
//     so a P.S. never claims an approval that is not on /esa;
//   - holiday code: a sentence only while a live Stripe code is real (EDEN15 to Dec 15, EDENGIFT10 to Dec 31).
// 2026-12-12 (Lane 1, spring plan item 10, "fix free week to paid first"; Camila's yes 12/12 after 12 inbox proofs): in the 30 days to 12/12, 143 new
// families -> 113 opened an email -> 50 opened Week 1 -> 1 clicked to the Starter -> 0 bought, while the P.S. lines
// pointed at three different products. Now ONE paid path, the $39 Starter, and each reason comes from the curriculum
// itself (Week 2's story, its supply list, the syrup jar that opens in Week 2): Day 1 = pick a start day, L1 and L3 =
// Starter, L2 = the Facebook group once it is open, L4 = ESA (the only P.S. anyone clicked), L5 = the Starter is the
// button. The Online Year P.S. lines came out; the Starter page still sells it.
// nurture-emails leaves the P.S. off for a family who already owns that band (Starter, printed set or Online
// Year): the lesson still goes, the offer does not.
export type FreeWeekPsKind = 'starter' | 'esa' | 'start_day' | 'group';
export type FreeWeekPs = { kind: FreeWeekPsKind; before: string; linkText: string; href: string; after: string };

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Day of the week (0 = Sunday) of a Central calendar date. */
function weekdayOf(y: number, m: number, d: number): number {
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** "Monday, December 14" for a Central calendar date. */
export function centralDateLabel(y: number, m: number, d: number): string {
  const t = new Date(Date.UTC(y, m - 1, d));
  return `${WEEKDAY_NAMES[t.getUTCDay()]}, ${MONTHS[t.getUTCMonth()]} ${t.getUTCDate()}`;
}

/**
 * The Monday a family could start next: the first Monday AFTER the Central day `nowMs` falls on. A Monday that
 * lands Dec 20 to Jan 2 (Christmas and New Year) moves to the first Monday on or after Jan 3, and `afterChristmas`
 * says so, so the copy reads "after Christmas, Monday, January 4".
 */
export function nextStartMonday(nowMs: number): { y: number; m: number; d: number; label: string; afterChristmas: boolean } {
  const { y, m, d } = centralParts(nowMs);
  const add = ((8 - weekdayOf(y, m, d)) % 7) || 7;
  let t = new Date(Date.UTC(y, m - 1, d + add));
  let afterChristmas = false;
  const tm = t.getUTCMonth() + 1, td = t.getUTCDate();
  if ((tm === 12 && td >= 20) || (tm === 1 && td <= 2)) {
    const ny = tm === 12 ? t.getUTCFullYear() + 1 : t.getUTCFullYear();
    let jd = 3;
    while (weekdayOf(ny, 1, jd) !== 1) jd++;
    t = new Date(Date.UTC(ny, 0, jd));
    afterChristmas = true;
  }
  const ry = t.getUTCFullYear(), rm = t.getUTCMonth() + 1, rd = t.getUTCDate();
  return { y: ry, m: rm, d: rd, label: centralDateLabel(ry, rm, rd), afterChristmas };
}

/**
 * "Friday, February 26": the Friday that ends `weeks` school weeks begun on the Monday `mon`, or null when that stretch
 * runs through Christmas week (Dec 20 to Jan 2), because most families stop and the date would not be true.
 */
export function finishFridayLabel(mon: { y: number; m: number; d: number }, weeks: number): string | null {
  const start = Date.UTC(mon.y, mon.m - 1, mon.d);
  const end = start + ((weeks - 1) * 7 + 4) * 86400000;
  const brk = Date.UTC(mon.m === 1 && mon.d <= 2 ? mon.y - 1 : mon.y, 11, 20);
  if (start <= brk + 13 * 86400000 && end >= brk) return null;
  const t = new Date(end);
  return centralDateLabel(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** "December 2027": the Central month a 12-month Online Year bought at `nowMs` runs until. */
export function onlineYearUntilLabel(nowMs: number): string {
  const { y, m } = centralParts(nowMs);
  return `${MONTHS[m - 1]} ${y + 1}`;
}

/** True from December through April (Central), when the state ESA application windows are open. */
export function esaWindowOpen(nowMs: number): boolean {
  const { m } = centralParts(nowMs);
  return m === 12 || m <= 4;
}

/** Live Stripe promotion codes the Starter P.S. may name, each with its last moment (Central, from Stripe expires_at). */
export const STARTER_HOLIDAY_CODES: readonly { code: string; endsAtMs: number; sentence: string }[] = [
  // EDEN15 promo_1UguPy2NWfYbCZT8mZzQcc30: 15% off everything, expires_at 1797400799 = Tue 2026-12-15 23:59:59 CT.
  { code: 'EDEN15', endsAtMs: 1797400799 * 1000, sentence: 'Through Tuesday, December 15, code EDEN15 takes 15% off at checkout.' },
  // EDENGIFT10 promo_1UYp8w2NWfYbCZT84vVcu8As: 10% off either Starter, expires_at 1798783199 = 2026-12-31 23:59:59 CT.
  { code: 'EDENGIFT10', endsAtMs: 1798783199 * 1000, sentence: 'Through December 31, code EDENGIFT10 takes 10% off at checkout.' },
];

/** The holiday-code sentence for a Starter P.S. at `nowMs`, or '' when no code is live (the first live one wins). */
export function starterHolidayCodeSentence(nowMs: number): string {
  const live = STARTER_HOLIDAY_CODES.find((c) => nowMs <= c.endsAtMs);
  return live ? live.sentence : '';
}

const SITE = 'https://edeninstitute.health';

/**
 * A Starter link with the live holiday code in it (2026-12-14): StarterBuyBox sends ?promo= to create-checkout, which
 * pre-applies it, so a family never has to copy the code by hand. No live code, no change to the link.
 */
export function withStarterPromo(url: string, nowMs: number): string {
  const live = STARTER_HOLIDAY_CODES.find((c) => nowMs <= c.endsAtMs);
  return live ? `${url}&promo=${live.code}` : url;
}

/** A Starter P.S. link: that band's Starter page, hand-tagged so tagEmailHtml leaves it as written. */
export function freeWeekLessonPsUrl(band: FreeWeekBand, k: LessonNumber = 5): string {
  const path = band === 'sprouts' ? '/starter' : '/starter/seedlings';
  return `${SITE}${path}?utm_source=email&utm_medium=nurture&utm_campaign=free_week_1&utm_content=lesson_${k}_ps`;
}

/** An Online Year P.S. link: that band's Online Year page, utm_campaign=online_year (approved copy, Nov 23). */
export function freeWeekOnlineYearUrl(band: FreeWeekBand, content: string): string {
  return `${SITE}/online-year/${band}?utm_source=email&utm_medium=nurture&utm_campaign=online_year&utm_content=${content}`;
}

/** An ESA P.S. link: the /esa page with every state. */
export function freeWeekEsaUrl(content: string): string {
  return `${SITE}/esa?utm_source=email&utm_medium=nurture&utm_campaign=free_week_1&utm_content=${content}`;
}

/**
 * Camila's own Facebook group (founder 2026-12-11: every free-week family is invited). FALSE until she has approved the
 * group's description and it is relaunched; while false Lesson 2 carries no P.S. at all. The numeric link survives a rename.
 */
export const NATURE_STUDY_GROUP_OPEN = true;
export const NATURE_STUDY_GROUP_URL = 'https://www.facebook.com/groups/1829109941797061';

/**
 * The affiliate apply page (/affiliates, live 2026-12-17, L2 #958; linked from the free-week emails on AFF's
 * 2026-12-17 brief after Camila's yes to the page). One small footer line above the "why you're getting this"
 * line in every free-week email this file builds (Lessons 1-5, the Day 10 plan, the Day 30 start-week note).
 * Tagged by hand like every free-week link.
 */
export const FREE_WEEK_AFFILIATE_URL =
  'https://edeninstitute.health/affiliates?utm_source=email&utm_medium=nurture&utm_campaign=free_week_1&utm_content=affiliate_footer';
export const FREE_WEEK_AFFILIATE_FOOTER =
  `Do you share homeschool ideas online? <a href="${FREE_WEEK_AFFILIATE_URL.replace(/&/g, '&amp;')}" style="color:#888888;text-decoration:underline;">Become an Eden&rsquo;s Table affiliate</a>.`;

const BAND_NAME: Record<FreeWeekBand, string> = { sprouts: 'Sprouts', seedlings: 'Seedlings' };
const WEEK1_PLANT: Record<FreeWeekBand, string> = { sprouts: 'lavender', seedlings: 'elderberry' };
const WEEK2_PLANT: Record<FreeWeekBand, string> = { sprouts: 'chamomile', seedlings: 'tulsi' };
const STARTER_LINK_TEXT: Record<FreeWeekBand, string> = {
  sprouts: 'edeninstitute.health/starter',
  seedlings: 'edeninstitute.health/starter/seedlings',
};

function withCode(nowMs: number): string {
  const c = starterHolidayCodeSentence(nowMs);
  return c ? `. ${c}` : '';
}

function esaClause(nowMs: number): string {
  return esaWindowOpen(nowMs) ? ' Many states open applications for next school year between now and April.' : '';
}

/** The P.S. of the next-morning note (Day 1, position 1): no link, just a start day. Two days on, so a Sunday note never says "tomorrow". */
export function freeWeekNextMorningPs(_band: FreeWeekBand, nowMs: number): FreeWeekPs {
  const mon = nextStartMonday(nowMs + 2 * 86400000);
  return {
    kind: 'start_day',
    before: mon.afterChristmas
      ? `P.S. Lesson 1 comes to your inbox tomorrow morning, then one a day for five days. Saving it for after Christmas? Keep those five emails and open the first one on ${mon.label}.`
      : `P.S. Lesson 1 comes to your inbox tomorrow morning, then one a day for five days. Need to start later? Keep those five emails and open the first one on ${mon.label}.`,
    linkText: '',
    href: '',
    after: '',
  };
}

/** The one P.S. of lesson k at `nowMs`, or null: Lesson 5 carries the Starter as its button instead, Lesson 2 waits for the group. */
export function freeWeekLessonPs(band: FreeWeekBand, k: LessonNumber, nowMs: number, groupOpen = NATURE_STUDY_GROUP_OPEN): FreeWeekPs | null {
  switch (k) {
    case 1:
      return {
        kind: 'starter',
        before: band === 'sprouts'
          ? "P.S. In Week 2's story, Gracie pricks her finger in the garden, and the little cut starts to close before anyone can help. How did her body know what to do? That's the question you'll talk about together. Weeks 1 to 9 are a $39 download: "
          : "P.S. You already have the story for Week 2! It's Be Still, the bonus read-aloud in your download, where Manny comes home from a long summer with a hard question. The lessons that go with it are in Weeks 1 to 9, a $39 download: ",
        linkText: STARTER_LINK_TEXT[band],
        href: withStarterPromo(freeWeekLessonPsUrl(band, 1), nowMs),
        after: withCode(nowMs),
      };
    case 2:
      return groupOpen
        ? {
          kind: 'group',
          before: "P.S. I'd love to see that drawing! Come share it in my Facebook group, Biblically Rooted Nature Study. It's free, and it's for moms who want their kids to know the plants God made: ",
          linkText: 'join us here',
          href: NATURE_STUDY_GROUP_URL,
          after: '',
        }
        : null;
    case 3:
      return {
        kind: 'starter',
        before: band === 'sprouts'
          ? "P.S. Keep the mug and the honey out! Week 2's Kitchen Lab is chamomile tea, and dried chamomile flowers are the only new thing on the list. Weeks 1 to 9 are a $39 download: "
          : "P.S. Your jar opens in Week 2, and it keeps about two weeks in the fridge, so have Week 2 printed before then. Weeks 1 to 9 are a $39 download: ",
        linkText: STARTER_LINK_TEXT[band],
        href: withStarterPromo(freeWeekLessonPsUrl(band, 3), nowMs),
        after: withCode(nowMs),
      };
    case 4:
      return {
        kind: 'esa',
        before: "P.S. Some families pay for Eden's Table with ESA or scholarship money. If that's you, your state's page walks you through ordering, step by step: ",
        linkText: 'edeninstitute.health/esa',
        href: freeWeekEsaUrl('lesson_4_ps'),
        after: `.${esaClause(nowMs)}`,
      };
    case 5:
      return null;
  }
}

const STARTER_BOOKS: Record<FreeWeekBand, string> = {
  sprouts: 'the Teacher\'s Guide with every word you say written out, the Student Notebook, and the four read-aloud stories that fall in those weeks',
  seedlings: 'the Teacher\'s Guide with every daily lesson written out, the Student Notebook, and the read-aloud storybook for those weeks',
};

/** Lesson 5's Week 2 paragraphs and the Starter button, for a family who does not own the band. */
export function freeWeekLesson5Next(band: FreeWeekBand, nowMs: number): { paragraphs: string[]; button: string; href: string } {
  const mon = nextStartMonday(nowMs);
  const done = finishFridayLabel(mon, 8);
  const plant = WEEK2_PLANT[band];
  const code = starterHolidayCodeSentence(nowMs);
  return {
    paragraphs: [
      `That's Week 1! Your ${plant} week can be on the table ${mon.afterChristmas ? `after Christmas, on ${mon.label}` : `on ${mon.label}`}.${done ? ` Go one plant a week from there and you'll finish Week 9 on ${done}.` : ''}`,
      // The Week 1 syrup keeps about two weeks in the fridge (Seedlings guide, Week 1 Wednesday), so it cannot wait for January.
      // From Dec 26 the line goes: Christmas is past, and a jar made that week still keeps until the January start.
      ...(band === 'seedlings' && mon.afterChristmas && centralParts(nowMs).d < 26 ? ['Made the elderberry syrup? Open it over Christmas, because it keeps about two weeks in the fridge.'] : []),
      `Weeks 1 through 9 are $39 to download and print at home. You get ${STARTER_BOOKS[band]}.${code ? ` ${code}` : ''}`,
    ],
    button: 'Get Weeks 1 to 9 for $39',
    href: withStarterPromo(freeWeekLessonPsUrl(band, 5).replace('lesson_5_ps', 'lesson_5_starter'), nowMs),
  };
}

/** One P.S. paragraph's inner HTML (text escaped, one link). */
export function freeWeekPsHtml(ps: FreeWeekPs, linkColor = BRAND.forest): string {
  if (!ps.href) return escapeText(ps.before);
  return `${escapeText(ps.before)}<a href="${ps.href.replace(/&/g, '&amp;')}" target="_blank" style="color:${linkColor};text-decoration:underline;">${escapeText(ps.linkText)}</a>${escapeText(ps.after)}`;
}

type LessonCopy = { subject: string; button: string; paragraphs: string[] };

// Verbatim from the founder's approval (2026-11-19). The greeting is added at render.
export const FREE_WEEK_LESSON_COPY: Record<FreeWeekBand, Record<LessonNumber, LessonCopy>> = {
  sprouts: {
    1: {
      subject: 'Lesson 1: meet the Eden family',
      button: 'Open Lesson 1',
      paragraphs: [
        'Today is the easy one. Curl up together and read Meet the Family out loud. Your kids meet Vovó and PopPop on their Tennessee homestead, plus Levi, Ruthie, Manny, Evie, Gracie and Bear the dog.',
        'Then pass around a little dried lavender and just smell it. That\'s the whole lesson. Page 2 of the guide has three questions for after. My favorite is "Which of the Eden family would you most like to meet?"',
        'Our verse this week is Psalm 139:14. Say it together three times.',
      ],
    },
    2: {
      subject: 'Lesson 2: a lavender detective day',
      button: 'Open Lesson 2',
      paragraphs: [
        'Today your kids get to be scientists. Hand them a few dried lavender buds and let them roll one between their fingers, look close at the purple flowers and gray-green leaves, and tell you what each sense notices.',
        'Then they draw a lavender spike in the notebook and label the flowers and the stem. Ask them, "What does your nose notice first?" Page 3 of the guide walks you through it.',
      ],
    },
    3: {
      subject: 'Lesson 3: your first Kitchen Lab',
      button: 'Open Lesson 3',
      paragraphs: [
        'Today you make lavender tea together. One teaspoon of dried buds in a mug, eight ounces of hot water, cover it and count five minutes together. Strain it, add honey if you like, and let it cool before anyone sips. You pour, they measure.',
        'Then spoon a few buds onto a little cloth square and tie it into a sachet. Your kids write down the color, smell and taste in the notebook. Page 4 has the whole recipe and the safety notes.',
      ],
    },
    4: {
      subject: 'Lesson 4: lavender in ancient Rome',
      button: 'Open Lesson 4',
      paragraphs: [
        'Did you know the Romans tucked lavender into their baths and their laundry? Its name is said to come from the Latin word lavare, to wash.',
        'Today your kids find Italy and the Mediterranean on a map, then draw three tall lavender stems with Roman arches behind them and call it Lavender in Rome. Page 5 has the story to read them first.',
      ],
    },
    5: {
      subject: 'Lesson 5: you are alive!',
      button: 'Open Lesson 5',
      paragraphs: [
        'Last lesson of the week. Head outside, or to a windowsill plant, and find three living things. A leaf, a bug, a worm. Have your kids tell each one out loud, "You are alive!"',
        'Then sit down together, talk through the week with the review questions on page 6, and say Psalm 139:14 one more time. Next up in the curriculum is chamomile.',
      ],
    },
  },
  seedlings: {
    1: {
      subject: 'Lesson 1: Psalm 100 and the first clue',
      button: 'Open Lesson 1',
      paragraphs: [
        'Seedlings starts in the Word. Open your Bible to Psalm 100 and read all five verses out loud together. Then meet elderberry, the first of thirty-six clues to how God designed us.',
        'Page 2 of the guide has three questions to talk through, and your kids write their answers in the garden journal. If you have a little one tagging along, let them paint elderberry purple.',
        'Our memory verse this week is Psalm 100:3.',
      ],
    },
    2: {
      subject: 'Lesson 2: a close look at elder',
      button: 'Open Lesson 2',
      paragraphs: [
        'Today is a discovery day. Your kids look closely at elder: the flat, lacy cream flower clusters and the dark berries that stain everything purple. Then they draw both in the notebook, color the berries and label them.',
        'No fresh elder? Look closely at the dried berries from Lesson 3\'s supply list.',
        'One rule we repeat every time: we never taste raw berries. Page 3 walks you through it.',
      ],
    },
    3: {
      subject: 'Lesson 3: elderberry syrup in the Kitchen Lab',
      button: 'Open Lesson 3',
      paragraphs: [
        'This is the one they\'ll remember. With you at the stove: one cup of dried elderberries and four cups of water. Bring it to a boil, then let it simmer about 45 minutes until it cooks down by half.',
        'Strain it, pressing out every drop, stir in a cup of honey once it\'s warm (not hot), and jar it with today\'s date on the label. It rests in the fridge and opens in Week 2.',
        'Page 4 has the full recipe and the safety notes, including no honey for babies under one.',
      ],
    },
    4: {
      subject: 'Lesson 4: a whole book about one shrub',
      button: 'Open Lesson 4',
      paragraphs: [
        'Back in the 1600s, a doctor wrote an entire book about the elder. A whole book about one shrub!',
        'Today your kids find Europe and the British Isles on a map, then draw a big decorated capital E filled with elder leaves, flowers and berries, with "A remedy from every hedge" lettered underneath. Page 5 has the story.',
      ],
    },
    5: {
      subject: 'Lesson 5: the living soil',
      button: 'Open Lesson 5',
      paragraphs: [
        'Last lesson of the week, and old clothes help. Spread a scoop of garden soil on white paper and count every living thing you find. Then water a bare patch and a mulched patch and see which one holds the water.',
        'Talk through the week with the review on page 6 and say Psalm 100:3 together. Next up in the curriculum is tulsi.',
      ],
    },
  },
};

const BRAND = { forest: '#2C3E2D', gold: '#C5A44E' };

const escapeText = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * "Hi Camila," or "Hi there," when there is no real first name. Same first-name
 * handling as the next-morning note: trimmed, HTML-escaped, and the queue's 'Friend'
 * fallback (resend-waitlist) counts as no name.
 */
export function freeWeekLessonGreeting(rawFirstName: string | null): string {
  const name = String(rawFirstName ?? '').trim()
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  return name && name.toLowerCase() !== 'friend' ? `Hi ${name},` : 'Hi there,';
}

export function buildFreeWeekLessonEmail(
  rawFirstName: string | null,
  band: FreeWeekBand,
  k: LessonNumber,
  opts: { nowMs?: number; showPs?: boolean } = {},
): { subject: string; html: string } {
  const nowMs = opts.nowMs ?? Date.now();
  const ps = opts.showPs === false ? null : freeWeekLessonPs(band, k, nowMs);
  const copy = FREE_WEEK_LESSON_COPY[band][k];
  const para = (t: string) =>
    `<p style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#222222;margin:0 0 14px 0;">${t}</p>`;
  const small = (t: string) =>
    `<p style="font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:1.5;color:#888888;margin:0 0 4px 0;">${t}</p>`;
  const href = freeWeekLessonUrl(band, k).replace(/&/g, '&amp;');
  const gold = (to: string, label: string) => `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 20px 0;">
<tr><td align="center" style="background-color:${BRAND.forest};border-radius:8px;">
<a href="${to.replace(/&/g, '&amp;')}" target="_blank" style="display:inline-block;background-color:${BRAND.forest};color:${BRAND.gold};font-family:Georgia,serif;font-size:16px;font-weight:bold;text-decoration:none;text-align:center;padding:14px 40px;border-radius:8px;line-height:24px;mso-line-height-rule:exactly;">${escapeText(label)}</a>
</td></tr>
</table>`;
  // Lesson 5 ends the free week, so for a family who does not own the band the lesson is a text link and the one button
  // is the Starter. Everyone else keeps the lesson button.
  const next = k === 5 && opts.showPs !== false ? freeWeekLesson5Next(band, nowMs) : null;
  const button = next
    ? `${para(`<a href="${href}" target="_blank" style="color:${BRAND.forest};text-decoration:underline;">${escapeText(copy.button)}</a>`)}
${next.paragraphs.map((t) => para(escapeText(t))).join('\n')}
${gold(next.href, next.button)}`
    : gold(freeWeekLessonUrl(band, k), copy.button);
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:16px;background-color:#ffffff;">
<div style="max-width:560px;">
${para(freeWeekLessonGreeting(rawFirstName))}
${copy.paragraphs.map((p) => para(escapeText(p))).join('\n')}
${button}
${para('Camila')}
${ps ? para(freeWeekPsHtml(ps)) : ''}
<div style="border-top:1px solid #eeeeee;margin:28px 0 12px 0;"></div>
${small(FREE_WEEK_AFFILIATE_FOOTER)}
${small('You&rsquo;re receiving this because you requested a free week of Eden&rsquo;s Table from The Eden Institute.')}
${small('Rooted in Faith Ventures LLC &middot; 303 Holly Cir, Unit 3262, Clarksville, TN 37043')}
${small('<a href="{{UNSUB_URL}}" style="color:#888888;text-decoration:underline;">Unsubscribe</a>')}
</div>
</body></html>`;
  return { subject: copy.subject, html };
}

/**
 * The dispatcher's view of a magnet queue position: the built lesson email and its
 * email_key for positions 11-15, or null for any other position (nurture-emails then
 * falls through to its other branches and, for an unknown position, marks it failed).
 */
export function buildFreeWeekLessonForPosition(
  pos: number,
  rawFirstName: string | null,
  band: FreeWeekBand,
  opts: { nowMs?: number; showPs?: boolean } = {},
): { subject: string; html: string; emailKey: string } | null {
  const k = lessonNumberForPosition(pos);
  if (k === null) return null;
  return { ...buildFreeWeekLessonEmail(rawFirstName, band, k, opts), emailKey: freeWeekLessonEmailKey(band, k) };
}

const NINE_PLANTS: Record<FreeWeekBand, string> = {
  sprouts: 'lavender, chamomile, lemon balm, peppermint, calendula, plantain, fennel, slippery elm and marshmallow root',
  seedlings: 'elderberry, tulsi, ginger, astragalus, echinacea, reishi, goldenrod, sage and willow bark',
};

/**
 * Day 10 (position 8), 2026-12-12: one plan with a real start Monday and a real finish Friday, worked out at send
 * time, and one button. It starts at Week 1 so it is right for a family who has not opened the free week yet, and gives
 * the earlier finish to a family who has. Replaces both arms of the 12/5 A/B. Never sent to an owner.
 */
export function buildFreeWeekPlanEmail(rawFirstName: string | null, band: FreeWeekBand, nowMs: number): { subject: string; html: string } {
  const mon = nextStartMonday(nowMs);
  const all9 = finishFridayLabel(mon, 9);
  const last8 = finishFridayLabel(mon, 8);
  const code = starterHolidayCodeSentence(nowMs);
  const name = BAND_NAME[band];
  const url = withStarterPromo(`${SITE}${band === 'sprouts' ? '/starter' : '/starter/seedlings'}?utm_source=email&utm_medium=nurture&utm_campaign=free_week_1&utm_content=day_10_plan`, nowMs);
  const para = (t: string) =>
    `<p style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#222222;margin:0 0 14px 0;">${t}</p>`;
  const small = (t: string) =>
    `<p style="font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:1.5;color:#888888;margin:0 0 4px 0;">${t}</p>`;
  const start = `Start ${mon.afterChristmas ? `after Christmas, on ${mon.label}` : `on ${mon.label}`}, and do one plant a week: ${NINE_PLANTS[band]}.${all9 ? ` You'll finish on ${all9}.` : ''}`;
  const did = last8
    ? `Already did ${WEEK1_PLANT[band]} week? Start with ${WEEK2_PLANT[band]} and you'll finish on ${last8}.`
    : `Already did ${WEEK1_PLANT[band]} week? Start with ${WEEK2_PLANT[band]}.`;
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:16px;background-color:#ffffff;">
<div style="display:none;max-height:0;overflow:hidden;">Nine weeks of nature study, one plant at a time.</div>
<div style="max-width:560px;">
${para(freeWeekLessonGreeting(rawFirstName))}
${para("Here's an easy plan for your next nine weeks of nature study.")}
${para(escapeText(start))}
${para(escapeText(did))}
${para(escapeText(`Everything for those nine weeks of ${name} is a $39 download you print at home: ${STARTER_BOOKS[band]}.${code ? ` ${code}` : ''}`))}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 20px 0;">
<tr><td align="center" style="background-color:${BRAND.forest};border-radius:8px;">
<a href="${url.replace(/&/g, '&amp;')}" target="_blank" style="display:inline-block;background-color:${BRAND.forest};color:${BRAND.gold};font-family:Georgia,serif;font-size:16px;font-weight:bold;text-decoration:none;text-align:center;padding:14px 40px;border-radius:8px;line-height:24px;mso-line-height-rule:exactly;">Get Weeks 1 to 9 for $39</a>
</td></tr>
</table>
${para('A mom of three who used the lessons with her kids wrote me this:')}
<p style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#222222;margin:0 0 4px 0;padding-left:12px;border-left:3px solid #DCE3D5;font-style:italic;">&ldquo;&hellip;My biggest takeaway, though, was realizing I didn&rsquo;t have to know everything to teach my children. I didn&rsquo;t need all the answers; I could learn right alongside them.&rdquo;</p>
<p style="font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:#555555;margin:0 0 14px 0;padding-left:12px;">Lynn Benson, The Roaming Mama, who used the free six-week sample</p>
${para(`And if you go on to the printed ${name} year later, the $39 you paid comes off it, so the set is $210 instead of $249.`)}
${para("Not ready? That's okay. Your free week is yours to keep, and I'll keep sending you a plant idea every Friday.")}
${para('Camila')}
<div style="border-top:1px solid #eeeeee;margin:28px 0 12px 0;"></div>
${small(FREE_WEEK_AFFILIATE_FOOTER)}
${small('You&rsquo;re receiving this because you requested a free week of Eden&rsquo;s Table from The Eden Institute.')}
${small('Rooted in Faith Ventures LLC &middot; 303 Holly Cir, Unit 3262, Clarksville, TN 37043')}
${small('<a href="{{UNSUB_URL}}" style="color:#888888;text-decoration:underline;">Unsubscribe</a>')}
</div>
</body></html>`;
  return { subject: 'Pick your Monday', html };
}

/** Engagement email_key of the Day 10 note for a family with no Week 1 click (dashboard label in EmailEngagementTab). */
export function freeWeekOpenWeek1EmailKey(band: FreeWeekBand): string {
  return `magnet_day10_week1_${band}`;
}

const WEEK1_PAGES: Record<FreeWeekBand, string> = {
  sprouts: "a read-aloud called Meet the Family, the Teacher's Guide and the notebook pages",
  seedlings: "the Teacher's Guide, the notebook pages and a bonus read-aloud called Be Still",
};

/**
 * Day 10 (position 8) for a family who never clicked through to Week 1 from an email, 2026-12-28 (Lane 1, founder tap
 * "Build it, send proof"). In the 60 days before, 213 families got the Day 10 Starter note and 128 of them (60%) had never
 * clicked to Week 1, so it was asking them to buy week 2 of something they had not opened. One button, to Week 1; the
 * Starter stays as one line, because a family can open Week 1 straight from the website, which no email click shows.
 * For the same reason the note never says "you haven't opened it".
 */
export function buildFreeWeekOpenWeek1Email(rawFirstName: string | null, band: FreeWeekBand, nowMs: number): { subject: string; html: string } {
  const name = BAND_NAME[band];
  const week1 = `${SITE}/freebies/${band}-week-1?utm_source=email&utm_medium=nurture&utm_campaign=free_week_1&utm_content=day_10_week1`;
  const starter = withStarterPromo(`${SITE}${band === 'sprouts' ? '/starter' : '/starter/seedlings'}?utm_source=email&utm_medium=nurture&utm_campaign=free_week_1&utm_content=day_10_week1_ps`, nowMs);
  const para = (t: string) =>
    `<p style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#222222;margin:0 0 14px 0;">${t}</p>`;
  const small = (t: string) =>
    `<p style="font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:1.5;color:#888888;margin:0 0 4px 0;">${t}</p>`;
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:16px;background-color:#ffffff;">
<div style="display:none;max-height:0;overflow:hidden;">Everything for your first week is on one page.</div>
<div style="max-width:560px;">
${para(freeWeekLessonGreeting(rawFirstName))}
${para(escapeText(`If your free week of ${name} is still sitting in your inbox, that's okay. Here's the link again so you don't have to dig for it.`))}
${para(escapeText(`Week 1 is ${WEEK1_PLANT[band]}. It's all on one page: ${WEEK1_PAGES[band]}. Open it on your phone or print it at home.`))}
${para(escapeText("You don't have to plan the whole week. Pick a day and just do Monday's page. Every word you need is written out for you."))}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 20px 0;">
<tr><td align="center" style="background-color:${BRAND.forest};border-radius:8px;">
<a href="${week1.replace(/&/g, '&amp;')}" target="_blank" style="display:inline-block;background-color:${BRAND.forest};color:${BRAND.gold};font-family:Georgia,serif;font-size:16px;font-weight:bold;text-decoration:none;text-align:center;padding:14px 40px;border-radius:8px;line-height:24px;mso-line-height-rule:exactly;">Open Week 1</a>
</td></tr>
</table>
${para('If something is getting in the way, hit reply and tell me. I read every one.')}
${para('Camila')}
${para(`P.S. Already did ${WEEK1_PLANT[band]} week? Next is ${WEEK2_PLANT[band]}. <a href="${starter.replace(/&/g, '&amp;')}" target="_blank" style="color:${BRAND.forest};text-decoration:underline;">Weeks 1 to 9 are a $39 download</a>.`)}
<div style="border-top:1px solid #eeeeee;margin:28px 0 12px 0;"></div>
${small(FREE_WEEK_AFFILIATE_FOOTER)}
${small('You&rsquo;re receiving this because you requested a free week of Eden&rsquo;s Table from The Eden Institute.')}
${small('Rooted in Faith Ventures LLC &middot; 303 Holly Cir, Unit 3262, Clarksville, TN 37043')}
${small('<a href="{{UNSUB_URL}}" style="color:#888888;text-decoration:underline;">Unsubscribe</a>')}
</div>
</body></html>`;
  return { subject: "Here's your free week again", html };
}

/** Engagement email_key of the Day 30 note (Resend tag; dashboard label in EmailEngagementTab). */
export function freeWeekStartWeekEmailKey(band: FreeWeekBand): string {
  return `magnet_startweek_${band}`;
}

/**
 * Day 30 (position 16), 2026-12-16: "Is this your starting week?" The same start Monday, finish Friday and $39 button
 * as the Day 10 plan (buildFreeWeekPlanEmail), worked out at send time, for the family who saved the free week for a
 * fresh start. Never sent to an owner or a buyer (nurture-emails).
 */
export function buildFreeWeekStartWeekEmail(rawFirstName: string | null, band: FreeWeekBand, nowMs: number): { subject: string; html: string } {
  const mon = nextStartMonday(nowMs);
  const all9 = finishFridayLabel(mon, 9);
  const last8 = finishFridayLabel(mon, 8);
  const code = starterHolidayCodeSentence(nowMs);
  const name = BAND_NAME[band];
  const url = withStarterPromo(`${SITE}${band === 'sprouts' ? '/starter' : '/starter/seedlings'}?utm_source=email&utm_medium=nurture&utm_campaign=free_week_1&utm_content=day_30_start`, nowMs);
  const para = (t: string) =>
    `<p style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#222222;margin:0 0 14px 0;">${t}</p>`;
  const small = (t: string) =>
    `<p style="font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:1.5;color:#888888;margin:0 0 4px 0;">${t}</p>`;
  const start = `Start ${mon.afterChristmas ? `after Christmas, on ${mon.label}` : `on ${mon.label}`}, and do one plant a week: ${NINE_PLANTS[band]}.${all9 ? ` You'll finish on ${all9}.` : ''}`;
  const did = last8
    ? `Already did ${WEEK1_PLANT[band]} week? Start with ${WEEK2_PLANT[band]} and you'll finish on ${last8}.`
    : `Already did ${WEEK1_PLANT[band]} week? Start with ${WEEK2_PLANT[band]}.`;
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:16px;background-color:#ffffff;">
<div style="display:none;max-height:0;overflow:hidden;">Week 2 is ready when you are.</div>
<div style="max-width:560px;">
${para(freeWeekLessonGreeting(rawFirstName))}
${para(escapeText(`It's been about a month since you picked up your free week of ${name}. Lots of families save it for a fresh start, so I wanted to check in.`))}
${para(escapeText(start))}
${para(escapeText(did))}
${para(escapeText(`Weeks 1 to 9 are a $39 download you print at home: ${STARTER_BOOKS[band]}.${code ? ` ${code}` : ''}`))}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 20px 0;">
<tr><td align="center" style="background-color:${BRAND.forest};border-radius:8px;">
<a href="${url.replace(/&/g, '&amp;')}" target="_blank" style="display:inline-block;background-color:${BRAND.forest};color:${BRAND.gold};font-family:Georgia,serif;font-size:16px;font-weight:bold;text-decoration:none;text-align:center;padding:14px 40px;border-radius:8px;line-height:24px;mso-line-height-rule:exactly;">Get Weeks 1 to 9 for $39</a>
</td></tr>
</table>
${para(escapeText("Not sure yet? Hit reply and tell me how old your kids are, and I'll tell you honestly whether it's a fit."))}
${para('Camila')}
<div style="border-top:1px solid #eeeeee;margin:28px 0 12px 0;"></div>
${small(FREE_WEEK_AFFILIATE_FOOTER)}
${small('You&rsquo;re receiving this because you requested a free week of Eden&rsquo;s Table from The Eden Institute.')}
${small('Rooted in Faith Ventures LLC &middot; 303 Holly Cir, Unit 3262, Clarksville, TN 37043')}
${small('<a href="{{UNSUB_URL}}" style="color:#888888;text-decoration:underline;">Unsubscribe</a>')}
</div>
</body></html>`;
  return { subject: 'Is this your starting week?', html };
}
