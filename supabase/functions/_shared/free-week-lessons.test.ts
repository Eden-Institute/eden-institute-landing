// Tests for _shared/free-week-lessons.ts (free-week daily Lessons 1-5, founder-approved
// 2026-11-19): copy, button URL, send times across both daylight-saving changes, the
// both-band spacing set, and the nurture-emails / resend-waitlist wiring.
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import {
  BAND_SPACING_MS,
  buildFreeWeekLessonEmail,
  buildFreeWeekLessonForPosition,
  FREE_WEEK_BAND_SPACED_POSITIONS,
  FREE_WEEK_LESSON_COPY,
  FREE_WEEK_LESSON_NUMBERS,
  FREE_WEEK_LESSON_POSITIONS,
  freeWeekLessonEmailKey,
  freeWeekLessonGreeting,
  freeWeekLessonSchedule,
  freeWeekLessonSendAt,
  freeWeekLessonUrl,
  type FreeWeekBand,
  isFreeWeekLessonPosition,
  lessonNumberForPosition,
  type LessonNumber,
  MAGNET_DRAIN_ORDER,
  freeWeekLessonPsUrl,
  esaWindowOpen,
  buildFreeWeekOpenWeek1Email,
  buildFreeWeekPlanEmail,
  freeWeekOpenWeek1EmailKey,
  finishFridayLabel,
  freeWeekLessonPs,
  freeWeekLesson5Next,
  NATURE_STUDY_GROUP_OPEN,
  freeWeekNextMorningPs,
  nextStartMonday,
  onlineYearUntilLabel,
  starterHolidayCodeSentence,
  buildFreeWeekStartWeekEmail,
  FREE_WEEK_START_WEEK_POSITION,
  FRESHSTART_2027,
  freeWeekStartWeekEmailKey,
  freeWeekStartWeekSendAt,
  freshStart2027WindowOpen,
  FREE_WEEK_AFFILIATE_URL,
} from './free-week-lessons.ts';
import { centralParts, centralWallTimeToUtc, nextMorningSendAt } from './next-morning.ts';

const BANDS: FreeWeekBand[] = ['sprouts', 'seedlings'];
const iso = (ms: number) => new Date(ms).toISOString();
const DAY = 24 * 60 * 60 * 1000;

const EXPECTED: Record<FreeWeekBand, Record<LessonNumber, string>> = {
  sprouts: {
    1: 'Lesson 1: meet the Eden family',
    2: 'Lesson 2: a lavender detective day',
    3: 'Lesson 3: your first Kitchen Lab',
    4: 'Lesson 4: lavender in ancient Rome',
    5: 'Lesson 5: you are alive!',
  },
  seedlings: {
    1: 'Lesson 1: Psalm 100 and the first clue',
    2: 'Lesson 2: a close look at elder',
    3: 'Lesson 3: elderberry syrup in the Kitchen Lab',
    4: 'Lesson 4: a whole book about one shrub',
    5: 'Lesson 5: the living soil',
  },
};

Deno.test('positions 11-15 carry Lessons 1-5 and never touch the dormant 3-7 chain', () => {
  assertEquals([...FREE_WEEK_LESSON_POSITIONS], [11, 12, 13, 14, 15]);
  for (const k of FREE_WEEK_LESSON_NUMBERS) assertEquals(lessonNumberForPosition(10 + k), k);
  for (const pos of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 16, 17, 21]) {
    assertEquals(isFreeWeekLessonPosition(pos), false, `position ${pos}`);
    assertEquals(buildFreeWeekLessonForPosition(pos, 'Camila', 'sprouts'), null);
  }
});

Deno.test('every subject, button and URL per band and lesson', () => {
  for (const band of BANDS) {
    for (const k of FREE_WEEK_LESSON_NUMBERS) {
      const { subject, html } = buildFreeWeekLessonEmail('Camila', band, k);
      assertEquals(subject, EXPECTED[band][k]);
      const url = `https://edeninstitute.health/freebies/${band}-week-1?utm_source=email&utm_medium=nurture&utm_campaign=free_week_1&utm_content=lesson_${k}`;
      assertEquals(freeWeekLessonUrl(band, k), url);
      // Exactly one button link, then (since 2026-12-06) the one P.S. link after the signature, then the footer
      // unsubscribe link.
      const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, '&'));
      const ps = freeWeekLessonPs(band, k, Date.now());
      const next = k === 5 ? [freeWeekLesson5Next(band, Date.now()).href] : [];
      assertEquals(hrefs, [url, ...next, ...(ps ? [ps.href] : []), FREE_WEEK_AFFILIATE_URL, '{{UNSUB_URL}}']);
      assertStringIncludes(html, `>Open Lesson ${k}</a>`);
      assertEquals(FREE_WEEK_LESSON_COPY[band][k].button, `Open Lesson ${k}`);
      assertStringIncludes(html, '<p style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#222222;margin:0 0 14px 0;">Hi Camila,</p>');
      // Order: greeting, paragraphs, button, then the signature.
      const iGreet = html.indexOf('Hi Camila,');
      const iLastPara = html.indexOf(FREE_WEEK_LESSON_COPY[band][k].paragraphs.at(-1)!.slice(0, 30));
      const iButton = html.indexOf(`>Open Lesson ${k}</a>`);
      const iSign = html.indexOf('>Camila</p>');
      assert(iGreet < iLastPara && iLastPara < iButton && iButton < iSign, `${band} ${k} order`);
      assertStringIncludes(html, '303 Holly Cir, Unit 3262, Clarksville, TN 37043');
      assertEquals(freeWeekLessonEmailKey(band, k), `magnet_lesson_${k}_${band}`);
      const viaPos = buildFreeWeekLessonForPosition(10 + k, 'Camila', band);
      assert(viaPos);
      assertEquals(viaPos.subject, subject);
      assertEquals(viaPos.html, html);
      assertEquals(viaPos.emailKey, `magnet_lesson_${k}_${band}`);
    }
  }
});

Deno.test('copy spot checks render verbatim', () => {
  const s1 = buildFreeWeekLessonEmail('Camila', 'sprouts', 1).html;
  assertStringIncludes(s1, 'Your kids meet Vovó and PopPop on their Tennessee homestead, plus Levi, Ruthie, Manny, Evie, Gracie and Bear the dog.');
  assertStringIncludes(s1, 'My favorite is "Which of the Eden family would you most like to meet?"');
  assertStringIncludes(s1, 'Our verse this week is Psalm 139:14. Say it together three times.');
  const d3 = buildFreeWeekLessonEmail('Camila', 'seedlings', 3).html;
  assertStringIncludes(d3, 'stir in a cup of honey once it\'s warm (not hot), and jar it with today\'s date on the label.');
  assertStringIncludes(d3, 'including no honey for babies under one.');
  const d2 = buildFreeWeekLessonEmail('Camila', 'seedlings', 2).html;
  assertStringIncludes(d2, 'One rule we repeat every time: we never taste raw berries. Page 3 walks you through it.');
  assertEquals(FREE_WEEK_LESSON_COPY.sprouts[1].paragraphs.length, 3);
  assertEquals(FREE_WEEK_LESSON_COPY.seedlings[3].paragraphs.length, 3);
  assertEquals(FREE_WEEK_LESSON_COPY.sprouts[5].paragraphs.length, 2);
});

// 2026-12-06 (Lane 1): every lesson ends with ONE next-step P.S.; dates come from the send time.
const at = (y: number, m: number, d: number, h = 8) => centralWallTimeToUtc(y, m, d, h);

Deno.test('next start Monday: the Monday after the send day; Dec 20 to Jan 2 moves to January', () => {
  assertEquals(nextStartMonday(at(2026, 12, 6)).label, 'Monday, December 7');
  assertEquals(nextStartMonday(at(2026, 12, 7)).label, 'Monday, December 14');
  const xmas = nextStartMonday(at(2026, 12, 14));
  assertEquals([xmas.label, xmas.afterChristmas], ['Monday, January 4', true]);
  assertEquals(nextStartMonday(at(2026, 12, 24)).label, 'Monday, January 4');
  const jan = nextStartMonday(at(2026, 12, 29));
  assertEquals([jan.label, jan.afterChristmas], ['Monday, January 4', false]);
  assertEquals(nextStartMonday(at(2027, 1, 3)).label, 'Monday, January 4');
  assertEquals(nextStartMonday(at(2027, 3, 12)).label, 'Monday, March 15');
  // Late evening Central is still that Central day (UTC is already tomorrow).
  assertEquals(nextStartMonday(at(2026, 12, 13, 22)).label, 'Monday, December 14');
});

Deno.test('Online Year month, ESA window and holiday codes follow the send time', () => {
  assertEquals(onlineYearUntilLabel(at(2026, 12, 8)), 'December 2027');
  assertEquals(onlineYearUntilLabel(at(2027, 2, 1)), 'February 2028');
  assert(esaWindowOpen(at(2026, 12, 8)) && esaWindowOpen(at(2027, 4, 30)));
  assert(!esaWindowOpen(at(2027, 5, 1)) && !esaWindowOpen(at(2027, 11, 30)));
  assertStringIncludes(starterHolidayCodeSentence(at(2026, 12, 15, 23)), 'EDEN15');
  assertStringIncludes(starterHolidayCodeSentence(at(2026, 12, 16, 0)), 'EDENGIFT10');
  assertStringIncludes(starterHolidayCodeSentence(at(2026, 12, 31, 23)), 'EDENGIFT10');
  assertEquals(starterHolidayCodeSentence(at(2027, 1, 1, 0)), '');
});

Deno.test('finish Friday: real dates after New Year, none through Christmas week', () => {
  assertEquals(finishFridayLabel({ y: 2027, m: 1, d: 4 }, 8), 'Friday, February 26');
  assertEquals(finishFridayLabel({ y: 2027, m: 1, d: 4 }, 9), 'Friday, March 5');
  assertEquals(finishFridayLabel({ y: 2026, m: 12, d: 14 }, 8), null);
  assertEquals(finishFridayLabel({ y: 2027, m: 11, d: 1 }, 9), null);
  assertEquals(finishFridayLabel({ y: 2027, m: 6, d: 7 }, 9), 'Friday, August 6');
});

Deno.test('2026-12-12: one paid path, the Starter; ESA in Lesson 4; group in Lesson 2 only when open', () => {
  const t0 = at(2026, 12, 16);
  for (const band of BANDS) {
    const kinds = FREE_WEEK_LESSON_NUMBERS.map((k) => freeWeekLessonPs(band, k, t0)?.kind ?? null);
    assertEquals(kinds, ['starter', NATURE_STUDY_GROUP_OPEN ? 'group' : null, 'starter', 'esa', null]);
    assertEquals(freeWeekLessonPs(band, 2, t0, true)?.kind, 'group');
    assertEquals(freeWeekLessonPs(band, 2, t0, false), null);
    for (const k of FREE_WEEK_LESSON_NUMBERS) {
      const html = buildFreeWeekLessonEmail('Camila', band, k, { nowMs: t0 }).html;
      assert(!html.includes('online-year'), `${band} ${k}: no Online Year ask`);
      const ps = freeWeekLessonPs(band, k, t0);
      assertEquals(html.split('P.S. ').length - 1, ps ? 1 : 0, `${band} ${k}: P.S. count`);
      const off = buildFreeWeekLessonEmail('Camila', band, k, { nowMs: t0, showPs: false }).html;
      assert(!off.includes('P.S.') && !off.includes('/starter') && !off.includes('$39'), `${band} ${k}: no offer for an owner`);
      assertStringIncludes(off, `>Open Lesson ${k}</a>`);
    }
    // Lesson 5: one button, the Starter, with the date and the live code.
    const l5 = buildFreeWeekLessonEmail('Camila', band, 5, { nowMs: t0 }).html;
    assertEquals(l5.match(/border-radius:8px;">\n<a /g)?.length, 1);
    assertStringIncludes(l5, '>Get Weeks 1 to 9 for $39</a>');
    assertStringIncludes(l5, 'after Christmas, on Monday, January 4. Go one plant a week from there and you\'ll finish Week 9 on Friday, February 26.');
    assertStringIncludes(l5, 'code EDENGIFT10 takes 10% off');
    assertEquals(l5.includes('Made the elderberry syrup?'), band === 'seedlings', 'syrup cannot wait for January');
    const l5jan = buildFreeWeekLessonEmail('Camila', band, 5, { nowMs: at(2027, 1, 12) }).html;
    assertStringIncludes(l5jan, 'on Monday, January 18. Go one plant a week');
    assert(!l5jan.includes('syrup?'));
    assert(!/EDEN(15|GIFT10)/.test(l5jan), 'no code after Dec 31');
  }
  assertStringIncludes(freeWeekLessonPsUrl('seedlings', 3), '/starter/seedlings?utm_source=email&utm_medium=nurture&utm_campaign=free_week_1&utm_content=lesson_3_ps');
  assertStringIncludes(freeWeekLessonPs('sprouts', 4, at(2026, 12, 7))!.after, 'between now and April');
  assert(!freeWeekLessonPs('sprouts', 4, at(2027, 5, 10))!.after.includes('April'));
});

Deno.test('2026-12-14: a live holiday code rides in every Starter link, and leaves when it ends', () => {
  for (const band of BANDS) {
    const starterLinks = (t: number) => [
      ...FREE_WEEK_LESSON_NUMBERS.map((k) => buildFreeWeekLessonEmail('Camila', band, k, { nowMs: t }).html),
      buildFreeWeekPlanEmail('Camila', band, t).html,
    ].flatMap((h) => [...h.matchAll(/href="([^"]*\/starter[^"]*)"/g)].map((m) => m[1]));
    for (const [t, code] of [[at(2026, 12, 15, 23), 'EDEN15'], [at(2026, 12, 16, 8), 'EDENGIFT10'], [at(2026, 12, 31, 23), 'EDENGIFT10']] as const) {
      const links = starterLinks(t);
      assertEquals(links.length, 4, 'Lessons 1, 3, 5 and Day 10');
      for (const l of links) assert(l.endsWith(`&amp;promo=${code}`) && l.includes('utm_campaign=free_week_1'), l);
    }
    for (const l of starterLinks(at(2027, 1, 1, 8))) assert(!l.includes('promo='), l);
  }
});

Deno.test('2026-12-14: the Day 7 test is over, every family gets version A', () => {
  const drain = Deno.readTextFileSync(new URL('../nurture-emails/index.ts', import.meta.url));
  const pos2 = drain.slice(drain.indexOf('} else if (pos === 2) {'), drain.indexOf('} else if (pos === 8) {'));
  assertStringIncludes(pos2, 'built = buildFreeWeekCheckinEmail(row.first_name, band);');
  assertStringIncludes(pos2, 'emailKey = `magnet_checkin_${band}`;');
  assert(!pos2.includes('buildFreeWeekCheckinEmailV2(') && !pos2.includes('magnet_checkin_v2_'), 'no B arm left');
  assert(!drain.includes('day7Variant('), 'the split is gone');
});

Deno.test('Seedlings Lesson 5: the syrup line runs to Christmas Day, then stops', () => {
  const line = 'Open it over Christmas';
  const on = (m: number, d: number) => buildFreeWeekLessonEmail('Camila', 'seedlings', 5, { nowMs: at(2026, m, d) }).html.includes(line);
  assertEquals([on(12, 13), on(12, 14), on(12, 25), on(12, 26), on(12, 27), on(12, 28)], [false, true, true, false, false, false]);
});

Deno.test('next-morning P.S.: a start day, no link, never tomorrow', () => {
  const sun = freeWeekNextMorningPs('sprouts', at(2027, 1, 10));
  assertEquals([sun.kind, sun.href], ['start_day', '']);
  assertStringIncludes(sun.before, 'open the first one on Monday, January 18.');
  assertStringIncludes(freeWeekNextMorningPs('sprouts', at(2026, 12, 16)).before, 'after Christmas? Keep those five emails and open the first one on Monday, January 4.');
});

Deno.test('Day 10 plan: start Monday, both finish Fridays, one button, no dash', () => {
  for (const band of BANDS) {
    const { subject, html } = buildFreeWeekPlanEmail('Friend', band, at(2026, 12, 16));
    assertEquals(subject, 'Pick your Monday');
    assertStringIncludes(html, 'Hi there,');
    assertStringIncludes(html, "You'll finish on Friday, March 5.");
    assertStringIncludes(html, "you'll finish on Friday, February 26.");
    assertEquals([...html.matchAll(/href="([^"]*)"/g)].length, 3); // button, affiliate footer line, unsubscribe
    assert(!/—|&mdash;|–/.test(html));
    const nov = buildFreeWeekPlanEmail('Camila', band, at(2027, 11, 3)).html;
    assert(!nov.includes('finish on'), 'no finish date through Christmas');
  }
});

Deno.test('Day 10 without a Week 1 click: the button opens Week 1, the Starter is one P.S. line', () => {
  for (const band of BANDS) {
    const { subject, html } = buildFreeWeekOpenWeek1Email('Friend', band, at(2027, 1, 20));
    assertEquals(subject, "Here's your free week again");
    assertStringIncludes(html, 'Hi there,');
    const links = [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
    assertEquals(links.length, 4); // button, P.S., affiliate footer line, unsubscribe
    assertStringIncludes(links[0], `/freebies/${band}-week-1?`);
    assertStringIncludes(links[0], 'utm_content=day_10_week1');
    assertStringIncludes(links[1], band === 'sprouts' ? '/starter?' : '/starter/seedlings?');
    assert(!links[1].includes('promo='), 'no code after Dec 31');
    assert(!/—|&mdash;|–|undefined|\$\{/.test(html));
    assert(!/haven.t opened|didn.t open/i.test(html), 'never claims she did not open it');
  }
  assertEquals(freeWeekOpenWeek1EmailKey('sprouts'), 'magnet_day10_week1_sprouts');
  const drain = Deno.readTextFileSync(new URL('../nurture-emails/index.ts', import.meta.url));
  const pos8 = drain.slice(drain.indexOf('} else if (pos === 8) {'), drain.indexOf('} else if (pos === FREE_WEEK_START_WEEK_POSITION) {'));
  assert(pos8.indexOf('ownsBandOrOnlineYear(') < pos8.indexOf('clickedWeek1('), 'owners are skipped first');
  assertStringIncludes(pos8, 'return true;');
});

Deno.test('no em dash (U+2014) anywhere, in any band, lesson or fallback greeting', () => {
  for (const band of BANDS) {
    for (const k of FREE_WEEK_LESSON_NUMBERS) {
      for (const name of ['Camila', null, 'Friend']) {
        const { subject, html } = buildFreeWeekLessonEmail(name, band, k);
        assert(!subject.includes('—'), `${band} ${k} subject`);
        assert(!html.includes('—') && !html.includes('&mdash;'), `${band} ${k} html`);
      }
    }
  }
});

Deno.test('first name: same handling as the next-morning note, comma greeting', () => {
  assertEquals(freeWeekLessonGreeting('Camila'), 'Hi Camila,');
  assertEquals(freeWeekLessonGreeting('  Ana  '), 'Hi Ana,');
  assertEquals(freeWeekLessonGreeting(null), 'Hi there,');
  assertEquals(freeWeekLessonGreeting(''), 'Hi there,');
  assertEquals(freeWeekLessonGreeting('Friend'), 'Hi there,');
  assertEquals(freeWeekLessonGreeting('friend'), 'Hi there,');
  assertEquals(freeWeekLessonGreeting('A&B <x>'), 'Hi A&amp;B &lt;x&gt;,');
});

Deno.test('lesson k sends at 8 AM Central, k Central days after the next-morning note', () => {
  // Evening sign-up Tue Nov 24 2026, 7 PM CST: note Wed Nov 25, lessons Thu Nov 26 to Mon Nov 30.
  const signup = Date.parse('2026-11-25T01:00:00Z');
  const sched = freeWeekLessonSchedule(signup);
  assertEquals(iso(nextMorningSendAt(signup)), '2026-11-25T14:00:00.000Z');
  assertEquals(sched.map((r) => r.sequence_position), [11, 12, 13, 14, 15]);
  assertEquals(sched.map((r) => iso(r.at)), [
    '2026-11-26T14:00:00.000Z',
    '2026-11-27T14:00:00.000Z',
    '2026-11-28T14:00:00.000Z',
    '2026-11-29T14:00:00.000Z',
    '2026-11-30T14:00:00.000Z',
  ]);
});

Deno.test('send times stay at 8 AM Central across the spring change (Mar 14 2027)', () => {
  // Wed Mar 10 2027, 8 PM CST: note Thu Mar 11 (CST). Lesson 3 lands on Sun Mar 14, the
  // day clocks spring forward, so 8 AM Central becomes 13:00Z from there on.
  const sched = freeWeekLessonSchedule(Date.parse('2027-03-11T02:00:00Z'));
  assertEquals(sched.map((r) => iso(r.at)), [
    '2027-03-12T14:00:00.000Z',
    '2027-03-13T14:00:00.000Z',
    '2027-03-14T13:00:00.000Z',
    '2027-03-15T13:00:00.000Z',
    '2027-03-16T13:00:00.000Z',
  ]);
  for (const r of sched) {
    const p = centralParts(r.at);
    assertEquals([p.h, p.min], [8, 0]);
  }
});

Deno.test('send times stay at 8 AM Central across the fall change (Nov 7 2027)', () => {
  // Wed Nov 3 2027, 8 PM CDT: note Thu Nov 4 (CDT). Lesson 3 lands on Sun Nov 7, the
  // day clocks fall back, so 8 AM Central becomes 14:00Z from there on.
  const sched = freeWeekLessonSchedule(Date.parse('2027-11-04T01:00:00Z'));
  assertEquals(sched.map((r) => iso(r.at)), [
    '2027-11-05T13:00:00.000Z',
    '2027-11-06T13:00:00.000Z',
    '2027-11-07T14:00:00.000Z',
    '2027-11-08T14:00:00.000Z',
    '2027-11-09T14:00:00.000Z',
  ]);
  for (const r of sched) {
    const p = centralParts(r.at);
    assertEquals([p.h, p.min], [8, 0]);
  }
});

Deno.test('freeWeekLessonSendAt from a next-morning time rolls over the month end', () => {
  assertEquals(iso(freeWeekLessonSendAt(Date.parse('2026-12-29T14:00:00Z'), 5)), '2027-01-03T14:00:00.000Z');
});

Deno.test('both-band spacing: 1, 2, 8, every lesson and Day 30 are spaced; dormant 3-7 are not', () => {
  for (const pos of [1, 2, 8, 11, 12, 13, 14, 15, 16]) assert(FREE_WEEK_BAND_SPACED_POSITIONS.has(pos), `position ${pos}`);
  for (const pos of [3, 4, 5, 6, 7, 9, 10, 17]) assert(!FREE_WEEK_BAND_SPACED_POSITIONS.has(pos), `position ${pos}`);
  assertEquals(BAND_SPACING_MS, 2 * DAY);

  // Simulate the send-time rule (nurture-emails drainMagnetQueue) for a family who took
  // Sprouts and Seedlings in the same minute: each Seedlings lesson waits until 2 days
  // after the Sprouts copy went, so they never land on the same morning.
  const sched = freeWeekLessonSchedule(Date.parse('2026-11-25T01:00:00Z'));
  for (const { sequence_position, at } of sched) {
    assert(FREE_WEEK_BAND_SPACED_POSITIONS.has(sequence_position));
    const sproutsSentAt = at; // first band goes on time
    const seedlingsDue = at; // same scheduled_for
    const recentSibling = seedlingsDue - sproutsSentAt < BAND_SPACING_MS;
    const seedlingsAt = recentSibling ? sproutsSentAt + BAND_SPACING_MS : seedlingsDue;
    assertEquals(seedlingsAt - sproutsSentAt, 2 * DAY);
    assertEquals(centralParts(seedlingsAt).h, 8);
  }
});

// A model of drainMagnetQueue for one both-band family's ten lesson rows: a run every 15
// minutes reads the due rows in `order`, and the spacing rule (other band's copy of this
// position sent in the last 2 days -> hold this row until 2 days after it) runs per row.
type SimRow = { band: FreeWeekBand; pos: number; sched: number; sent: number | null };
function simulateLessonDrain(order: (a: SimRow, b: SimRow) => number): SimRow[] {
  const signup = Date.parse('2026-11-20T09:27:00Z'); // 3:27 AM Central, both bands at once
  const rows: SimRow[] = BANDS.flatMap((band) =>
    freeWeekLessonSchedule(signup).map(({ sequence_position, at }) => ({ band, pos: sequence_position, sched: at, sent: null })),
  );
  const start = Math.min(...rows.map((r) => r.sched));
  for (let now = start; now < start + 12 * DAY; now += 15 * 60 * 1000) {
    let tick = now;
    const due = rows.filter((r) => r.sent === null && r.sched <= now).sort(order);
    for (const r of due) {
      const sibling = rows.find((o) => o.band !== r.band && o.pos === r.pos && o.sent !== null && o.sent >= now - BAND_SPACING_MS);
      if (sibling) {
        r.sched = sibling.sent! + BAND_SPACING_MS;
        continue;
      }
      r.sent = ++tick;
    }
  }
  return rows;
}
function centralDay(ms: number): string {
  const { y, m, d } = centralParts(ms);
  return `${y}-${m}-${d}`;
}
function lessonsInOrderOnePerDay(rows: SimRow[], band: FreeWeekBand): boolean {
  const mine = rows.filter((r) => r.band === band && r.sent !== null).sort((a, b) => a.sent! - b.sent!);
  const inOrder = mine.map((r) => r.pos).join(',') === FREE_WEEK_LESSON_POSITIONS.join(',');
  const days = new Set(mine.map((r) => centralDay(r.sent!)));
  return mine.length === 5 && inOrder && days.size === 5;
}

Deno.test('magnet drain order: a fixed band tie-break keeps both bands\' lessons in order, one a day', () => {
  // The order nurture-emails sends to PostgREST, as a comparator.
  assertEquals(MAGNET_DRAIN_ORDER, 'scheduled_for.asc,band.desc,id.asc');
  const fixed = (a: SimRow, b: SimRow) => a.sched - b.sched || (a.band < b.band ? 1 : a.band > b.band ? -1 : 0);
  const rows = simulateLessonDrain(fixed);
  for (const band of BANDS) assert(lessonsInOrderOnePerDay(rows, band), `${band}: Lessons 1-5 in order, one per Central day`);
  // Sprouts goes on Days 2-6; Seedlings starts 2 days later and never shares a morning with its own band.
  const sprouts = rows.filter((r) => r.band === 'sprouts');
  for (const r of sprouts) assertEquals(r.sent! - r.sched < 15 * 60 * 1000, true);

  // Why the tie-break matters: if the tie order flips between days (Postgres does not
  // promise an order for equal scheduled_for), the held band's lessons arrive out of order.
  const flipping = (a: SimRow, b: SimRow) =>
    a.sched - b.sched || ((a.pos % 2 === 0) === (a.band < b.band) ? -1 : 1);
  const bad = simulateLessonDrain(flipping);
  assert(!BANDS.every((band) => lessonsInOrderOnePerDay(bad, band)), 'a flipping tie order breaks the lesson order');
});

Deno.test('nurture-emails reads the magnet queue with MAGNET_DRAIN_ORDER', async () => {
  const src = (await Deno.readTextFile(new URL('../nurture-emails/index.ts', import.meta.url))).replace(/\r\n/g, '\n');
  const start = src.indexOf('async function drainMagnetQueue(');
  const end = src.indexOf('\n}\n', start);
  const drain = src.slice(start, end);
  assertStringIncludes(drain, '&order=${MAGNET_DRAIN_ORDER}&limit=${QUEUE_BATCH}');
  assert(!drain.includes('order=scheduled_for.asc&'), 'no bare scheduled_for order left in the magnet drain');
});

Deno.test('nurture-emails dispatches 11-15 before the unknown-position branch and spaces them', async () => {
  const src = (await Deno.readTextFile(new URL('../nurture-emails/index.ts', import.meta.url))).replace(/\r\n/g, '\n');
  assertStringIncludes(src, "from '../_shared/free-week-lessons.ts'");
  assertStringIncludes(src, 'const BAND_SPACED_POSITIONS = FREE_WEEK_BAND_SPACED_POSITIONS;');
  const start = src.indexOf('async function drainMagnetQueue(');
  const end = src.indexOf('\n}\n', start);
  const drain = src.slice(start, end);
  const iLesson = drain.indexOf('buildFreeWeekLessonForPosition(pos, row.first_name, band,');
  const iUnknown = drain.indexOf('Unknown sequence_position');
  assert(iLesson > 0, 'lesson dispatch present in drainMagnetQueue');
  assert(iUnknown > iLesson, 'lesson dispatch comes before the unknown-position failure');
  // Lessons go to owners too: the owner skip stays inside the position-8 branch only. Since 2026-12-06 the
  // P.S. (not the email) is left off for owners. Since 2026-12-12 both use ownsBandOrOnlineYear, and a Complete Kit counts.
  assertEquals(drain.match(/ownsBand\(/g), null);
  assertEquals(drain.match(/ownsBandOrOnlineYear\(/g)?.length, 3); // P.S. rule, Day 10 skip, Day 30 skip (2026-12-16)
  assert(drain.indexOf('} else if (pos === 8) {') < drain.lastIndexOf('ownsBandOrOnlineYear('), 'Day 10 skips Online Year families');
  assertStringIncludes(src, "sprouts: ['sprouts_starter_unit', 'sprouts_print_set', 'both_bands_print_set', 'sprouts_kit'],");
  assertStringIncludes(drain, 'buildFreeWeekLessonForPosition(pos, row.first_name, band, { nowMs: Date.now(), showPs })');
  // The dormant chain is untouched.
  assertStringIncludes(src, 'const MAGNET_CHAIN_NEXT: Record<number, number> = { 3: 4, 4: 5, 5: 6, 6: 7 };');
});

Deno.test('resend-waitlist enqueues positions 1, 11-15, 2 and 8 for a free-week sign-up', async () => {
  const src = (await Deno.readTextFile(new URL('../resend-waitlist/index.ts', import.meta.url))).replace(/\r\n/g, '\n');
  assertStringIncludes(src, "from '../_shared/free-week-lessons.ts'");
  assertStringIncludes(src, 'sequence_position: lessonPosition(k)');
  assertStringIncludes(src, 'scheduled_for: new Date(freeWeekLessonSendAt(nextMorningMs, k)).toISOString()');
  assertStringIncludes(src, '...lessonRows,');
  const block = src.slice(src.indexOf('const lessonRows = '), src.indexOf('magnet_email_queue?on_conflict='));
  assert(block.length > 0, 'magnet enqueue block found');
  for (const pos of [1, 2, 8]) assertStringIncludes(block, `sequence_position: ${pos}, scheduled_for:`);
  // 2026-12-16: Day 30 at 8 AM Central on Day 30.
  assertStringIncludes(block, 'sequence_position: FREE_WEEK_START_WEEK_POSITION, scheduled_for: new Date(freeWeekStartWeekSendAt(nextMorningMs)).toISOString()');
  assertStringIncludes(src, 'day-10 note + day-30 note enqueued');
  // No magnet row at the dormant 3-7.
  for (const pos of [3, 4, 5, 6, 7]) assert(!block.includes(`sequence_position: ${pos},`), `position ${pos}`);
});

// ── 2026-12-16: Day 30 "start week" note (position 16) ────────────────────────────────────────

Deno.test('Day 30: position 16, 8 AM Central 29 Central days after the next-morning note', () => {
  assertEquals(FREE_WEEK_START_WEEK_POSITION, 16);
  assertEquals(freeWeekStartWeekEmailKey('sprouts'), 'magnet_startweek_sprouts');
  assertEquals(freeWeekStartWeekEmailKey('seedlings'), 'magnet_startweek_seedlings');
  // Evening sign-up Tue Nov 24 2026, 7 PM CST: note (Day 1) Wed Nov 25, Day 30 Thu Dec 24.
  const nm = nextMorningSendAt(Date.parse('2026-11-25T01:00:00Z'));
  assertEquals(iso(freeWeekStartWeekSendAt(nm)), '2026-12-24T14:00:00.000Z');
  // Month and year roll over: note Fri Dec 18 2026 -> Sat Jan 16 2027.
  assertEquals(iso(freeWeekStartWeekSendAt(Date.parse('2026-12-18T14:00:00Z'))), '2027-01-16T14:00:00.000Z');
  // Spring change (Mar 14 2027): note Mon Mar 1 at 8 AM CST (14:00Z) -> Day 30 Tue Mar 30 at 8 AM CDT (13:00Z).
  assertEquals(iso(freeWeekStartWeekSendAt(Date.parse('2027-03-01T14:00:00Z'))), '2027-03-30T13:00:00.000Z');
  // Fall change (Nov 7 2027): note Wed Oct 20 at 8 AM CDT (13:00Z) -> Day 30 Thu Nov 18 at 8 AM CST (14:00Z).
  assertEquals(iso(freeWeekStartWeekSendAt(Date.parse('2027-10-20T13:00:00Z'))), '2027-11-18T14:00:00.000Z');
  for (const signup of ['2026-11-24T20:13:00Z', '2026-11-25T06:30:00Z', '2027-02-20T18:00:00Z', '2027-10-10T03:00:00Z']) {
    const n = nextMorningSendAt(Date.parse(signup));
    const t = freeWeekStartWeekSendAt(n);
    const p = centralParts(t);
    assertEquals([p.h, p.min], [8, 0], signup);
    const days = Math.round((Date.UTC(p.y, p.m - 1, p.d) - Date.UTC(centralParts(n).y, centralParts(n).m - 1, centralParts(n).d)) / DAY);
    assertEquals(days, 29, `${signup}: Day 30 is 29 Central days after Day 1`);
  }
});

Deno.test('Day 30 email: both bands, Dec 23 (code live, after Christmas) and Jan 18 (no code)', () => {
  const plants: Record<FreeWeekBand, [string, string]> = { sprouts: ['lavender', 'chamomile'], seedlings: ['elderberry', 'tulsi'] };
  for (const band of BANDS) {
    const name = band === 'sprouts' ? 'Sprouts' : 'Seedlings';
    const path = band === 'sprouts' ? '/starter?' : '/starter/seedlings?';
    const dec = buildFreeWeekStartWeekEmail('Camila', band, at(2026, 12, 23));
    assertEquals(dec.subject, 'Is this your starting week?');
    const h = dec.html;
    assertStringIncludes(h, '>Week 2 is ready when you are.</div>');
    assertStringIncludes(h, 'Hi Camila,');
    assertStringIncludes(h, `It's been about a month since you picked up your free week of ${name}. Lots of families save it for a fresh start, so I wanted to check in.`);
    assertStringIncludes(h, 'Start after Christmas, on Monday, January 4, and do one plant a week: ');
    assertStringIncludes(h, "You'll finish on Friday, March 5.");
    assertStringIncludes(h, `Already did ${plants[band][0]} week? Start with ${plants[band][1]} and you'll finish on Friday, February 26.`);
    assertStringIncludes(h, 'Weeks 1 to 9 are a $39 download you print at home: the Teacher');
    assertStringIncludes(h, 'Through December 31, code EDENGIFT10 takes 10% off at checkout.');
    assertStringIncludes(h, '>Get Weeks 1 to 9 for $39</a>');
    assertStringIncludes(h, "Not sure yet? Hit reply and tell me how old your kids are, and I'll tell you honestly whether it's a fit.");
    assertStringIncludes(h, 'Rooted in Faith Ventures LLC &middot; 303 Holly Cir, Unit 3262, Clarksville, TN 37043');
    assertStringIncludes(h, 'href="{{UNSUB_URL}}"');
    const hrefs = [...h.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
    assertEquals(hrefs.length, 3, 'the button, the affiliate footer line and the unsubscribe link');
    assertEquals(hrefs[0], `https://edeninstitute.health${path}utm_source=email&amp;utm_medium=nurture&amp;utm_campaign=free_week_1&amp;utm_content=day_30_start&amp;promo=EDENGIFT10`);

    const jan = buildFreeWeekStartWeekEmail(null, band, at(2027, 1, 18)).html;
    assertStringIncludes(jan, 'Hi there,');
    assertStringIncludes(jan, 'Start on Monday, January 25, and do one plant a week: ');
    assert(!jan.includes('after Christmas'), 'no after-Christmas label in late January');
    assertStringIncludes(jan, "You'll finish on Friday, March 26.");
    assertStringIncludes(jan, "you'll finish on Friday, March 19.");
    assert(!/code [A-Z0-9]+ takes/.test(jan), 'no code sentence once every code has ended');
    const janHref = [...jan.matchAll(/href="([^"]*)"/g)].map((m) => m[1])[0];
    assertEquals(janHref, `https://edeninstitute.health${path}utm_source=email&amp;utm_medium=nurture&amp;utm_campaign=free_week_1&amp;utm_content=day_30_start`);

    for (const x of [dec.subject, h, jan]) {
      assert(!/[\u2013\u2014]|&mdash;|&ndash;/.test(x), `${band}: no em or en dash`);
      assert(!x.includes('${'), `${band}: nothing left unrendered`);
    }
    // Through Christmas week no finish date is given (it would not be true).
    const nov = buildFreeWeekStartWeekEmail('Camila', band, at(2027, 11, 3)).html;
    assert(!nov.includes('finish on'), 'no finish date through Christmas');
    assertStringIncludes(nov, `Already did ${plants[band][0]} week? Start with ${plants[band][1]}.`);
  }
});

Deno.test('Day 30: the fresh-start window is 7 days either side of the Jan 3 email, cohort Nov 1 to Dec 31 Central', () => {
  assertEquals(FRESHSTART_2027.cohortFromIso, '2026-11-01T05:00:00Z');
  assertEquals(FRESHSTART_2027.cohortToIso, '2027-01-01T06:00:00Z');
  const send = Date.parse('2027-01-04T01:30:00Z');
  assert(!freshStart2027WindowOpen(send - 7 * DAY - 1));
  assert(freshStart2027WindowOpen(send - 7 * DAY));
  assert(freshStart2027WindowOpen(send));
  assert(freshStart2027WindowOpen(send + 7 * DAY - 1));
  assert(!freshStart2027WindowOpen(send + 7 * DAY));
  // 8 AM Central Day 30 sends: Sun Dec 27 out, Mon Dec 28 in, Sun Jan 10 in, Mon Jan 11 out.
  assertEquals([at(2026, 12, 27), at(2026, 12, 28), at(2027, 1, 10), at(2027, 1, 11)].map(freshStart2027WindowOpen), [false, true, true, false]);
});

Deno.test('nurture-emails: Day 30 branch skips owners, buyers and the fresh-start families, before the unknown-position failure', async () => {
  const src = (await Deno.readTextFile(new URL('../nurture-emails/index.ts', import.meta.url))).replace(/\r\n/g, '\n');
  const start = src.indexOf('async function drainMagnetQueue(');
  const drain = src.slice(start, src.indexOf('\n}\n', start));
  const i16 = drain.indexOf('} else if (pos === FREE_WEEK_START_WEEK_POSITION) {');
  const iUnknown = drain.indexOf('Unknown sequence_position');
  const iSend = drain.indexOf('await sendEmail(');
  assert(i16 > 0 && i16 < iUnknown, 'Day 30 dispatch before the unknown-position failure');
  assert(i16 < iSend);
  const branch = drain.slice(i16, drain.indexOf('} else if (pos === 3) {'));
  assertStringIncludes(branch, 'if (await ownsBandOrOnlineYear(email, band)) skip = `recipient already owns ${band}`;');
  assertStringIncludes(branch, "else if (await hasPaidOrder(email)) skip = 'recipient has a paid order';");
  assertStringIncludes(branch, 'freshStart2027WindowOpen(Date.now()) && await inFreshStart2027Cohort(email)');
  assertStringIncludes(branch, 'magnet_email_queue?id=eq.${row.id}&status=eq.pending');
  assertStringIncludes(branch, "status: 'cancelled',");
  assertStringIncludes(branch, 'error_message: `skipped: ${skip}`,');
  assertStringIncludes(branch, 'built = buildFreeWeekStartWeekEmail(row.first_name, band, Date.now());');
  assertStringIncludes(branch, 'emailKey = freeWeekStartWeekEmailKey(band);');
  // Paid orders: any product, our own test orders out; read fail-closed.
  assertStringIncludes(src, '&payment_status=eq.paid&is_internal=not.is.true&select=id&limit=1');
  assertStringIncludes(src, "'paid order check',");
  assertStringIncludes(src, "'fresh-start cohort check',");
  // Not chained, not band-agnostic.
  assertStringIncludes(src, 'const MAGNET_CHAIN_NEXT: Record<number, number> = { 3: 4, 4: 5, 5: 6, 6: 7 };');
  assertStringIncludes(src, 'const MAGNET_BAND_AGNOSTIC = new Set<number>([3, 4, 5, 6, 7]);');
});

Deno.test('affiliate footer line: once in every free-week email this file builds, tagged, above the provenance line', () => {
  const href = FREE_WEEK_AFFILIATE_URL.replace(/&/g, '&amp;');
  assertStringIncludes(FREE_WEEK_AFFILIATE_URL, 'https://edeninstitute.health/affiliates?utm_source=email&utm_medium=nurture&utm_campaign=free_week_1&utm_content=affiliate_footer');
  const now = Date.UTC(2026, 11, 17, 14, 0, 0);
  const htmls: string[] = [];
  for (const band of ['sprouts', 'seedlings'] as FreeWeekBand[]) {
    for (const k of FREE_WEEK_LESSON_NUMBERS) htmls.push(buildFreeWeekLessonEmail('Camila', band, k, { nowMs: now }).html);
    htmls.push(buildFreeWeekPlanEmail('Camila', band, now).html);
    htmls.push(buildFreeWeekStartWeekEmail('Camila', band, now).html);
  }
  assertEquals(htmls.length, 14);
  for (const html of htmls) {
    assertEquals(html.split(href).length - 1, 1);
    assertStringIncludes(html, 'Become an Eden&rsquo;s Table affiliate</a>');
    assert(html.indexOf(href) < html.indexOf('You&rsquo;re receiving this because you requested a free week'));
    assert(!html.includes('\u2014') && !html.includes('&mdash;'));
  }
});
