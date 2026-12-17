// Run with: deno test supabase/functions/_shared/podcast-email-templates.test.ts
//
// Pins the founder-approved podcast welcome (2026-09-17) and its legal footer, so a
// later restyle cannot quietly change a sentence or drop the address or unsubscribe.

import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { buildPodcastWelcomeEmail } from './podcast-email-templates.ts';

Deno.test('podcast welcome keeps its subject, approved copy and legal footer', () => {
  const { subject, html } = buildPodcastWelcomeEmail('Sarah');
  assertEquals(subject, "You're on the list for Tales & Table Talk");
  for (const needle of [
    'Hi Sarah,',
    "Thank you for joining the Tales and Table Talk list. I'm so glad you're here.",
    'Tales and Table Talk is a read-aloud podcast for moms and their littles, with a new episode every other week. Every episode is a story, and every episode ends at the table, with my girls and me talking about what we just heard.',
    "We launch in January on the Ultimate Homeschool Podcast Network. You'll be the first to hear when the first episode goes live, along with the printable questions that go with it.",
    'Until then, go read them something, and then talk about it.',
    'Camila',
  ]) {
    assertStringIncludes(html, needle);
  }
  assertStringIncludes(html, 'Rooted in Faith Ventures LLC &middot; 303 Holly Cir, Unit 3262, Clarksville, TN 37043');
  // Founder 2026-09-18: the signup form moved to the Eden site, so the reason line
  // names the list rather than a domain.
  assertStringIncludes(html, "You're receiving this because you joined the Tales &amp; Table Talk list.");
  assert(!html.includes('talesandtabletalk.com'), 'footer no longer names the old signup domain');
  assertStringIncludes(html, '<a href="{{UNSUB_URL}}"');
  assertEquals(html.split('{{UNSUB_URL}}').length - 1, 1, 'exactly one unsubscribe placeholder');
  assert(!html.includes('—'), 'no em dashes');
  // Founder 2026-11-30: TTT is every other week (26 Eden stories), never "weekly".
  assert(!/weekly/i.test(html), 'no weekly cadence in the welcome');
  assert(!html.includes('Eden Institute'), 'podcast email carries no Eden branding');
});

// ── Broadcasts (podcast-announce) ──

import { buildPodcastBroadcastEmail, type PodcastCampaign, validatePodcastCampaign } from './podcast-email-templates.ts';
import { assertThrows } from 'https://deno.land/std@0.224.0/assert/mod.ts';

const good: PodcastCampaign = {
  key: 'podcast_test_campaign_2027_01',
  subject: 'Episode one is here',
  preheader: 'Press play tonight',
  paragraphs: ['First paragraph & a <b>tag</b>.', 'Second paragraph.'],
  button: { label: 'Listen now', url: 'https://example.com/episode-1' },
  approvedBy: 'Test fixture',
};

Deno.test('a valid campaign renders with greeting, escaped body, button, sign-off and legal footer', () => {
  assertEquals(validatePodcastCampaign(good), []);
  const { subject, html } = buildPodcastBroadcastEmail('Ruth', good);
  assertEquals(subject, 'Episode one is here');
  assertStringIncludes(html, 'Hi Ruth,');
  assertStringIncludes(html, 'First paragraph &amp; a &lt;b&gt;tag&lt;/b&gt;.');
  assert(!html.includes('<b>tag</b>'), 'campaign text is escaped, never raw HTML');
  assertStringIncludes(html, 'href="https://example.com/episode-1"');
  assertStringIncludes(html, 'Press play tonight');
  assertStringIncludes(html, 'Rooted in Faith Ventures LLC &middot; 303 Holly Cir, Unit 3262, Clarksville, TN 37043');
  assertEquals(html.split('{{UNSUB_URL}}').length - 1, 1, 'exactly one unsubscribe placeholder');
  assert(!html.includes('—'), 'no em dashes');
});

Deno.test('a blank or hostile first name is safe', () => {
  assertStringIncludes(buildPodcastBroadcastEmail('   ', good).html, 'Hi there,');
  const { html } = buildPodcastBroadcastEmail('<script>x</script>', good);
  assert(!html.includes('<script>'), 'first name is escaped');
});

Deno.test('the validator blocks every rule break, and an invalid campaign cannot render', () => {
  const bad: PodcastCampaign = {
    key: 'Episode1',
    subject: ' ',
    preheader: '',
    paragraphs: ['Uses an em dash — here'],
    button: { label: 'Go', url: 'http://insecure.example.com' },
    approvedBy: '',
  };
  const errors = validatePodcastCampaign(bad).join(' | ');
  for (const needle of ['key must look like', 'subject is empty', 'preheader is empty', 'approvedBy is empty', 'em dash', 'https']) {
    assertStringIncludes(errors, needle);
  }
  assertThrows(() => buildPodcastBroadcastEmail('Ruth', bad), Error, 'invalid podcast campaign');
});

// 2026-12-10: the Crunchy Christian Podcast welcome DRAFT (not wired until Camila approves the inbox proof) and the
// per-show masthead / list line; the Tales & Table Talk welcome keeps its own.
Deno.test("CCP welcome draft: its own masthead and list line, the trailer link, no em dash; TTT keeps its own", async () => {
  const { buildCcpWelcomeEmail, buildPodcastWelcomeEmail, CCP_TRAILER_URL } = await import("./podcast-email-templates.ts");
  const ccp = buildCcpWelcomeEmail("Sarah");
  if (!ccp.html.includes("Crunchy Christian Podcast</p>")) throw new Error("CCP masthead");
  if (!ccp.html.includes("you joined the Crunchy Christian Podcast list.")) throw new Error("CCP list line");
  if (ccp.html.includes("Tales &amp; Table Talk")) throw new Error("CCP email names TTT");
  if (!ccp.html.includes(CCP_TRAILER_URL)) throw new Error("trailer link");
  if (ccp.html.includes("—") || ccp.subject.includes("—")) throw new Error("em dash");
  if (!ccp.html.includes("{{UNSUB_URL}}")) throw new Error("unsubscribe");
  const ttt = buildPodcastWelcomeEmail("Sarah");
  if (!ttt.html.includes("you joined the Tales &amp; Table Talk list.")) throw new Error("TTT list line");
  if (!ttt.html.includes("https://www.youtube.com/@TheCrunchyTable")) throw new Error("YouTube in footer");
});

Deno.test('a campaign wears its show: ccp gets the Crunchy Christian masthead and list line, ttt by default', () => {
  const ccp = buildPodcastBroadcastEmail('Ruth', { ...good, show: 'ccp' }).html;
  assertStringIncludes(ccp, 'Crunchy Christian Podcast');
  assertStringIncludes(ccp, 'joined the Crunchy Christian Podcast list');
  assert(!ccp.includes('Tales &amp; Table Talk'), 'no Tales & Table Talk masthead on a CCP campaign');
  const ttt = buildPodcastBroadcastEmail('Ruth', good).html;
  assertStringIncludes(ttt, 'joined the Tales &amp; Table Talk list');
  // deno-lint-ignore no-explicit-any
  assertEquals(validatePodcastCampaign({ ...good, show: 'nope' as any }), ['show must be ttt or ccp']);
});
