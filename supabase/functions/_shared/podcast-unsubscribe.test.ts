// deno test --no-lock --allow-env --allow-read supabase/functions/_shared/podcast-unsubscribe.test.ts
//
// 2026-12-15 (Camila via L1: "Yes, have L2 fix the unsubscribe page"). The rules these pin:
//   - one list per podcast show, so leaving one show keeps the other;
//   - links already sent on 'podcast' still verify and still mean BOTH shows;
//   - a show's email is stopped by an opt-out of 'podcast' OR that show's own list;
//   - the /unsubscribe page is told which list, so it can name the show;
//   - the senders sign the show's own list (welcome emails, podcast-announce).

import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { checkUnsubToken, EMAIL_LISTS, isEmailList, PODCAST_SHOW_LIST, podcastOptOutLists, signUnsubToken } from './email-unsubscribe.ts';
import { confirmPageUrl, resultPageUrl } from './unsubscribe-request.ts';

Deno.env.set('SUPABASE_URL', 'https://example.supabase.co');
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'service-key-podcast-test');
Deno.env.delete('UNSUB_SIGNING_SECRET');

Deno.test('each show has its own list, with its own name', () => {
  assertEquals(PODCAST_SHOW_LIST, { ttt: 'podcast_ttt', ccp: 'podcast_ccp' });
  assert(isEmailList('podcast_ttt') && isEmailList('podcast_ccp'));
  assertEquals(EMAIL_LISTS.podcast_ttt, 'the Tales and Table Talk emails');
  assertEquals(EMAIL_LISTS.podcast_ccp, 'the Crunchy Christian Podcast emails');
  // The old list removes both shows, and its name says so (never "Tales and Table Talk" alone).
  assertEquals(EMAIL_LISTS.podcast, 'the Tales and Table Talk and Crunchy Christian Podcast emails');
});

Deno.test("a show's email is stopped by the old both-shows list or its own, never by the other show's", () => {
  assertEquals(podcastOptOutLists('ccp'), ['podcast', 'podcast_ccp']);
  assertEquals(podcastOptOutLists('ttt'), ['podcast', 'podcast_ttt']);
  assert(!podcastOptOutLists('ttt').includes('podcast_ccp'));
});

Deno.test('a per-show link signs, verifies, and old podcast links still verify', async () => {
  const ccp = await checkUnsubToken(await signUnsubToken('Mom@Example.com', 'podcast_ccp'));
  assertEquals(ccp, { ok: true, email: 'mom@example.com', list: 'podcast_ccp' });
  const old = await checkUnsubToken(await signUnsubToken('mom@example.com', 'podcast'));
  assertEquals(old, { ok: true, email: 'mom@example.com', list: 'podcast' });
});

Deno.test('the page is told which list (confirm and done), and nothing changes without one', () => {
  assert(confirmPageUrl('abc.def', 'podcast_ccp').endsWith('?token=abc.def&list=podcast_ccp'));
  assert(resultPageUrl('done', 'podcast_ttt').endsWith('?status=done&list=podcast_ttt'));
  assert(confirmPageUrl('abc.def').endsWith('?token=abc.def'));
  assert(resultPageUrl('invalid').endsWith('?status=invalid'));
});

Deno.test('the senders sign the show list, not the old both-shows list', async () => {
  const welcome = await Deno.readTextFile(new URL('../resend-waitlist/index.ts', import.meta.url));
  assert(welcome.includes("welcomeKey === 'podcast_ccp' ? PODCAST_SHOW_LIST.ccp : PODCAST_SHOW_LIST.ttt"));
  assert(!welcome.includes("entry_funnel === 'podcast' ? 'podcast' : 'homeschool'"));
  const announce = await Deno.readTextFile(new URL('../podcast-announce/index.ts', import.meta.url));
  assert(announce.includes('applyUnsub(content.html, to, PODCAST_SHOW_LIST[show])'));
  assert(announce.includes(".in('list', optOutLists)"));
  assert(!announce.includes(".eq('list', 'podcast')"));
  const unsub = await Deno.readTextFile(new URL('../unsubscribe/index.ts', import.meta.url));
  assert(unsub.includes('confirmPageUrl(route.token, parsed.list)'));
  assert(unsub.includes("resultPageUrl(ok ? 'done' : 'error', parsed.list)"));
});

// ── Round 2 (independent review of #949): behaviour, not source text ──
import { applyUnsub } from './email-unsubscribe.ts';
import { CCP_SENDER, EDEN_SENDER, senderForList, TTT_SENDER } from './podcast-shows.ts';

Deno.test('the email FOOTER link carries a podcast list to the page; other lists keep today\'s link', async () => {
  const ccp = await applyUnsub('<a href="{{UNSUB_URL}}">Unsubscribe</a>', 'mom@example.com', 'podcast_ccp');
  assert(/\/unsubscribe\?token=[^"&]+&amp;list=podcast_ccp"|\/unsubscribe\?token=[^"&]+&list=podcast_ccp"/.test(ccp.html), ccp.html);
  const ttt = await applyUnsub('<a href="{{UNSUB_URL}}">x</a>', 'mom@example.com', 'podcast_ttt');
  assert(ttt.html.includes('list=podcast_ttt'));
  const home = await applyUnsub('<a href="{{UNSUB_URL}}">x</a>', 'mom@example.com', 'homeschool');
  assert(!home.html.includes('list='), home.html);
  // The inbox one-click header stays the plain function link (the function reads the list from the token).
  assert(!ccp.headers['List-Unsubscribe'].includes('list='));
});

Deno.test('each list sends from the right name', () => {
  assertEquals(senderForList('podcast_ttt'), TTT_SENDER);
  assertEquals(senderForList('podcast'), TTT_SENDER);
  assertEquals(senderForList('podcast_ccp'), CCP_SENDER);
  assertEquals(senderForList('homeschool'), EDEN_SENDER);
  assertEquals(senderForList('podcast_ttt', CCP_SENDER), CCP_SENDER);
});
