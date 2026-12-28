// The weekly herb activity email (2026-12-23). Words, links, its own unsubscribe list, and the wiring that keeps a
// herb sign-up off every other list.
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

Deno.env.set('SUPABASE_URL', 'https://example.supabase.co');
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'test-service-key');

import { applyUnsub, EMAIL_LISTS, isEmailList, verifyUnsubToken } from './email-unsubscribe.ts';
import { NATURE_STUDY_GROUP_URL } from './free-week-lessons.ts';
import {
  HERB_BOX, HERB_FUNNEL, HERB_GROUP_URL, HERB_SIGNUP_OPENS_AT, HERB_WEEKS, HERB_WELCOME, herbFilePath, herbPageUrl, herbSubject,
} from './herb-activity.ts';
import { audienceTopicProblem, HERB_AUDIENCE, isListAudience, isListTopic, listForAudience, TOPIC_IDS } from './list-send-plan.ts';
import { isBroadcastAudience } from './broadcast-stage-plan.ts';
import { senderForList, EDEN_SENDER } from './podcast-shows.ts';
import { buildHerbActivityWeekEmail, buildHerbActivityWelcomeEmail } from './welcome-email-templates.ts';
import { checkBroadcastHtml } from './broadcast-stage-plan.ts';
import { fillName, leftoverProblem, useOwnUnsubscribe } from './list-send-plan.ts';
import { tagEmailHtml } from './email-utm.ts';
import { welcomeTags } from './welcome-tags.ts';

Deno.test("the welcome carries Camila's approved words, the group link and nothing else to click", () => {
  const { subject, html } = buildHerbActivityWelcomeEmail('Hannah');
  assertEquals(subject, "You're in: your herb activity comes Monday");
  assert(html.includes('Hi Hannah,'));
  assert(html.includes('Thank you for signing up. Every Monday morning I will send you one herb activity. It is two pages to print: a plant from your kitchen cupboard, a Scripture to read together, one simple activity and a notebook page for your child.'));
  assert(html.includes(`Want to see what other families make? <a href="${NATURE_STUDY_GROUP_URL}"`));
  assert(html.includes('>Join the free nature study group.</a>'));
  assert(html.includes('>In Him,</p>') && html.includes('>Camila</p>'));
  assert(html.includes('{{UNSUB_URL}}') && html.includes('Rooted in Faith Ventures LLC'));
  assert(!/—|&mdash;/.test(html) && !/—/.test(subject));
  // No offer and no file in the welcome: the first activity comes in Monday's email.
  assert(!html.includes('.pdf') && !html.includes('/starter') && !html.includes('/freebies'));
});

Deno.test('the group link is the one the rest of the site uses', () => {
  assertEquals(HERB_GROUP_URL, NATURE_STUDY_GROUP_URL);
});

Deno.test('twelve weeks, each on a Monday a week apart, each with a page that is safe to link from an email', () => {
  assertEquals(HERB_WEEKS.length, 12);
  HERB_WEEKS.forEach((w, i) => {
    assertEquals(w.week, i + 1);
    const day = new Date(`${w.monday}T12:00:00Z`);
    assertEquals(day.getUTCDay(), 1, w.monday);
    if (i) assertEquals(Date.parse(`${w.monday}T12:00:00Z`) - Date.parse(`${HERB_WEEKS[i - 1].monday}T12:00:00Z`), 7 * 86_400_000);
    assertEquals(herbSubject(w), `This week's herb activity: ${w.plant}`);
    assert(w.opening.includes(w.plant.toUpperCase()) && w.pages.startsWith('It is two pages to print.') && w.need.startsWith('All you need is'));
    assert(w.pages.endsWith("Page 2 is your child's notebook page."));
    // public.broadcast_audience counts a click on a link holding these as "used the free week".
    for (const bad of ['freebies', '.pdf', 'week-1']) assert(!herbPageUrl(w).includes(bad), herbPageUrl(w));
    for (const bad of ['freebies', 'week-1']) assert(!herbFilePath(w).includes(bad));
    for (const s of [w.opening, w.pages, w.need]) assert(!/—/.test(s) && !/comments/.test(s));
  });
  assertEquals(HERB_WEEKS[0].monday, '2027-01-04');
  assertEquals(new Set(HERB_WEEKS.map((w) => w.slug)).size, 12);
});

Deno.test('the box opens Mon 12/28 at 8 AM Central, a week before the first email', () => {
  assertEquals(HERB_SIGNUP_OPENS_AT, '2026-12-28T14:00:00Z'); // 8:00 AM CST
  assertEquals(Date.parse('2027-01-04T14:00:00Z') - Date.parse(HERB_SIGNUP_OPENS_AT), 7 * 86_400_000);
  assertEquals(HERB_BOX.done, "You're in. Your first herb activity arrives Monday morning.");
});

Deno.test('its own unsubscribe list: signed, verified, named, and carried to the page', async () => {
  assert(isEmailList('herb_activity'));
  assertEquals(EMAIL_LISTS.herb_activity, 'the weekly herb activity emails');
  const out = await applyUnsub('<a href="{{UNSUB_URL}}">Unsubscribe</a>', 'Mom@Example.com', 'herb_activity');
  assert(out.html.includes('list=herb_activity'), out.html);
  const token = decodeURIComponent(out.headers['List-Unsubscribe'].match(/token=([^>]+)>/)![1]);
  assertEquals(await verifyUnsubToken(token), { email: 'mom@example.com', list: 'herb_activity' });
  // A Friday email's link is unchanged, and its token names the Friday list.
  const fri = await applyUnsub('<a href="{{UNSUB_URL}}">x</a>', 'mom@example.com', 'homeschool');
  assert(!fri.html.includes('list='));
  assertEquals(senderForList('herb_activity'), EDEN_SENDER);
});

Deno.test('list-send: the herb audience and topic only go together, and each email signs its own list', () => {
  assert(isListAudience(HERB_AUDIENCE) && isListTopic('herb_activity'));
  assertEquals(TOPIC_IDS.herb_activity, 'herb_activity');
  assertEquals(audienceTopicProblem('herb_activity', 'herb_activity'), null);
  assertEquals(audienceTopicProblem('everyone', 'fridays'), null);
  assert(audienceTopicProblem('everyone', 'herb_activity'));
  assert(audienceTopicProblem('herb_activity', 'fridays'));
  assertEquals(listForAudience('herb_activity'), 'herb_activity');
  for (const a of ['everyone', 'weekly', 'freshstart_2027', 'anything']) assertEquals(listForAudience(a), 'homeschool');
  // broadcast-stage must never accept it: it is not a Broadcast audience.
  assert(!isBroadcastAudience(HERB_AUDIENCE));
  assert(isListAudience('everyone') && !isListAudience('advent_2026') && !isListAudience('herb'));
});

Deno.test('the wiring: list-send signs the email\'s own list, and a herb sign-up is kept off Resend and the Friday list', async () => {
  const send = await Deno.readTextFile(new URL('../list-send/index.ts', import.meta.url));
  assert(send.includes('p.email, listForAudience(s.audience));'));
  assert(!send.includes("p.email, 'homeschool')"));
  assert(send.includes('audienceTopicProblem(body.audience, body.topic)'));
  const signup = await Deno.readTextFile(new URL('../resend-waitlist/index.ts', import.meta.url));
  assert(signup.includes("if (!resendContactId && entry_funnel !== 'herb_activity') {"));
  assert(signup.includes("entry_funnel === 'herb_activity' ? 'herb_activity' : 'homeschool'"));
  assert(signup.includes("welcomeKey = 'herb_activity';"));
  // A herb sign-up that could not be saved is an error, never "You're in"; a returning family whose sign-up record
  // was lost reaches the founder.
  assert(/if \(entry_funnel === 'herb_activity'\) \{\s+return json\(503,/.test(signup));
  assert(signup.includes("if (entry_funnel === 'herb_activity' && newSignup === false && !signupEventSaved) {"));
  assertEquals(HERB_FUNNEL, 'herb_activity');
  // public.broadcast_audience builds every Friday audience from these two funnels only.
  const sql = await Deno.readTextFile(new URL('../../migrations/20261224062100_list_send_herb_activity.sql', import.meta.url));
  assert(sql.includes("w.entry_funnel::text = 'herb_activity'") && sql.includes("email_send_blocked(h.email, 'herb_activity', h.last_signup)"));
  assert(!/create or replace function public\.broadcast_audience/.test(sql));
  const stage = await Deno.readTextFile(new URL('./broadcast-stage-plan.ts', import.meta.url));
  assert(!stage.includes('herb_activity'));
});

Deno.test('the welcome is tagged like every other welcome', () => {
  assertEquals(welcomeTags('herb_activity'), [{ name: 'campaign', value: 'herb_activity' }, { name: 'email_key', value: 'herb_activity' }]);
});

Deno.test("each Monday's email: her approved lines, one button to the week's page, and a body list-send accepts", async () => {
  for (const w of HERB_WEEKS) {
    const { subject, html } = buildHerbActivityWeekEmail(w);
    assertEquals(subject, `This week's herb activity: ${w.plant}`);
    for (const line of [w.opening, w.pages, w.need]) assert(html.includes(`>${line}</p>`), line);
    assert(html.includes(`href="${herbPageUrl(w)}"`) && html.includes(">Open this week's activity</a>"));
    assert(html.includes(`<a href="${HERB_GROUP_URL}"`) && html.includes('>In Him,</p>'));
    assert(!html.includes('.pdf') && !html.includes('/freebies') && !html.includes('comments'));
    assertEquals(checkBroadcastHtml(html), null);
    // What list-send does to it: tag the link, fill the name, swap the unsubscribe placeholder, sign the herb list.
    const tagged = tagEmailHtml(html, { medium: 'newsletter', content: `wk${w.week}`, campaign: 'weekly_herb' });
    assert(tagged.includes(`${herbPageUrl(w)}?utm_source=email&amp;utm_medium=newsletter`) || tagged.includes(`${herbPageUrl(w)}?utm_source=email&utm_medium=newsletter`), tagged.match(/herb-activity[^"]*/)?.[0]);
    const out = await applyUnsub(useOwnUnsubscribe(fillName(tagged, 'Hannah', true)), 'mom@example.com', 'herb_activity');
    assertEquals(leftoverProblem(subject, out.html), null);
    assert(out.html.includes('list=herb_activity'));
  }
});
