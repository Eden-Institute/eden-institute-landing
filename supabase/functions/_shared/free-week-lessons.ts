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
 * at send time): the next-morning note (1), Day 7 check-in (2), Day 10 Starter note (8)
 * and the five lessons (11-15).
 */
export const FREE_WEEK_BAND_SPACED_POSITIONS: ReadonlySet<number> = new Set<number>([1, 2, 8, ...FREE_WEEK_LESSON_POSITIONS]);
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
// nurture-emails leaves the P.S. off for a family who already owns that band (Starter, printed set or Online
// Year): the lesson still goes, the offer does not.
export type FreeWeekPsKind = 'starter' | 'online_year' | 'esa';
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

const BAND_NAME: Record<FreeWeekBand, string> = { sprouts: 'Sprouts', seedlings: 'Seedlings' };
const WEEK1_PLANT: Record<FreeWeekBand, string> = { sprouts: 'lavender', seedlings: 'elderberry' };
const WEEK2_PLANT: Record<FreeWeekBand, string> = { sprouts: 'chamomile', seedlings: 'tulsi' };
const STARTER_LINK_TEXT: Record<FreeWeekBand, string> = {
  sprouts: 'edeninstitute.health/starter',
  seedlings: 'edeninstitute.health/starter/seedlings',
};

function mondayPhrase(nowMs: number): string {
  const mon = nextStartMonday(nowMs);
  return mon.afterChristmas ? `after Christmas, ${mon.label}` : mon.label;
}

// Lesson 5's wording: "ready for Monday, December 14", or over Christmas "ready to start after Christmas, on Monday,
// January 4" (the reviewer caught "ready for after Christmas, Monday, ...").
function readyPhrase(nowMs: number): string {
  const mon = nextStartMonday(nowMs);
  return mon.afterChristmas ? `ready to start after Christmas, on ${mon.label}` : `ready for ${mon.label}`;
}

function withCode(nowMs: number): string {
  const s = starterHolidayCodeSentence(nowMs);
  return s ? `. ${s}` : '';
}

function esaClause(nowMs: number): string {
  return esaWindowOpen(nowMs) ? ' Many states open applications for next school year between now and April.' : '';
}

/** The ESA P.S. of the next-morning note (Day 1, magnet position 1). */
export function freeWeekNextMorningPs(_band: FreeWeekBand, nowMs: number): FreeWeekPs {
  const window = esaWindowOpen(nowMs) ? ', and many states take applications for next school year between now and April' : '';
  return {
    kind: 'esa',
    before: `P.S. Does your state give you ESA or scholarship money for school? Eden's Table is an approved or registered vendor in several state programs${window}. Your state's page shows how to order: `,
    linkText: 'edeninstitute.health/esa',
    href: freeWeekEsaUrl('nextmorning_ps'),
    after: '',
  };
}

/** The one P.S. of lesson k at `nowMs`. Every lesson has one. */
export function freeWeekLessonPs(band: FreeWeekBand, k: LessonNumber, nowMs: number): FreeWeekPs {
  const name = BAND_NAME[band];
  switch (k) {
    case 1:
      return {
        kind: 'online_year',
        before: `P.S. Want the whole year, not just this week? The Online Year opens all 36 weeks of ${name} on your phone, tablet or computer for 12 months, $149 for your first child and $29 for each brother or sister. Start it this week and it runs until ${onlineYearUntilLabel(nowMs)}: `,
        linkText: `edeninstitute.health/online-year/${band}`,
        href: freeWeekOnlineYearUrl(band, 'lesson_1_ps'),
        after: '',
      };
    case 2:
      return {
        kind: 'starter',
        before: `P.S. If ${WEEK1_PLANT[band]} week is a hit, Weeks 1 through 9 are a $39 download, and ${WEEK2_PLANT[band]} could be on your table ${mondayPhrase(nowMs)}: `,
        linkText: STARTER_LINK_TEXT[band],
        href: freeWeekLessonPsUrl(band, 2),
        after: withCode(nowMs),
      };
    case 3:
      return {
        kind: 'online_year',
        before: `P.S. Teaching more than one? In the Online Year, each brother or sister in ${name} is $29 a year and gets their own Notebook pages with their name on every page, plus their own portfolio for your year-end records. Your first child's year is $149, and a year started this week runs until ${onlineYearUntilLabel(nowMs)}: `,
        linkText: `edeninstitute.health/online-year/${band}`,
        href: freeWeekOnlineYearUrl(band, 'lesson_3_ps'),
        after: '',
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
      return {
        kind: 'starter',
        before: `P.S. If your kids are asking what's next, Weeks 1 through 9 are $39 as an instant download, and ${WEEK2_PLANT[band]} is ${readyPhrase(nowMs)}: `,
        linkText: STARTER_LINK_TEXT[band],
        href: freeWeekLessonPsUrl(band, 5),
        after: withCode(nowMs),
      };
  }
}

/** One P.S. paragraph's inner HTML (text escaped, one link). */
export function freeWeekPsHtml(ps: FreeWeekPs, linkColor = BRAND.forest): string {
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
  const button = `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 20px 0;">
<tr><td align="center" style="background-color:${BRAND.forest};border-radius:8px;">
<a href="${href}" target="_blank" style="display:inline-block;background-color:${BRAND.forest};color:${BRAND.gold};font-family:Georgia,serif;font-size:16px;font-weight:bold;text-decoration:none;text-align:center;padding:14px 40px;border-radius:8px;line-height:24px;mso-line-height-rule:exactly;">${escapeText(copy.button)}</a>
</td></tr>
</table>`;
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
